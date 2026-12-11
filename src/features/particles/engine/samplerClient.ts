import type { ParticleData, SamplerRequest, SamplingSettings, ShapeSample } from "./types";

type Result = ParticleData | ShapeSample;
type Pending = { resolve: (d: Result) => void; reject: (e: Error) => void };
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type RequestBody = DistributiveOmit<SamplerRequest, "id">;
type Job = { channel: string; req: RequestBody };

/**
 * Runs sampling in a Web Worker so the page never freezes. If workers are not
 * available (very old browsers, strict CSP), it falls back to the main thread.
 *
 * Requests are grouped by channel ("portrait", "envelope", "letter"): only the
 * latest request of a channel resolves; older ones of the SAME channel reject
 * with "superseded", other channels are unaffected.
 */
export class SamplerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private latest = new Map<string, number>();
  private pending = new Map<number, Pending>();
  private jobs = new Map<number, Job>();
  private workerFailed = false;
  /** Where the last successful portrait sampling ran (for diagnostics / tests). */
  lastMode: "worker" | "main" | null = null;

  /** `createWorker` lets hosts without bundler worker support (e.g. a single-file preview) supply the worker. */
  constructor(private readonly createWorker?: () => Worker) {}

  private ensureWorker(): Worker | null {
    if (this.worker || this.workerFailed) return this.worker;
    try {
      this.worker = this.createWorker
        ? this.createWorker()
        : new Worker(new URL("./sampler.worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; data?: Result; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        const job = this.jobs.get(e.data.id);
        if (!p || !job) return;
        this.pending.delete(e.data.id);
        this.jobs.delete(e.data.id);
        if (this.latest.get(job.channel) !== e.data.id) return p.reject(new Error("superseded"));
        if (e.data.ok && e.data.data) {
          if (job.req.type === "portrait") this.lastMode = "worker";
          p.resolve(e.data.data);
        } else p.reject(new Error(e.data.error ?? "Sampling failed"));
      };
      this.worker.onerror = () => {
        // Worker could not start (e.g. blocked) — fail over to the main thread
        // and re-run every request that was waiting on it.
        this.workerFailed = true;
        this.worker?.terminate();
        this.worker = null;
        const waiting = [...this.pending.entries()];
        this.pending.clear();
        for (const [id, p] of waiting) {
          const job = this.jobs.get(id);
          if (job) this.runOnMainThread(id, job).then(p.resolve, p.reject);
        }
      };
    } catch {
      this.workerFailed = true;
      this.worker = null;
    }
    return this.worker;
  }

  sample(pixels: ImageData, count: number, settings: SamplingSettings, seed: number): Promise<ParticleData> {
    return this.run("portrait", { type: "portrait", width: pixels.width, height: pixels.height, pixels: pixels.data, count, seed, settings }) as Promise<ParticleData>;
  }

  sampleShape(channel: string, pixels: ImageData, count: number, seed: number): Promise<ShapeSample> {
    return this.run(channel, { type: "shape", width: pixels.width, height: pixels.height, pixels: pixels.data, count, seed }) as Promise<ShapeSample>;
  }

  private run(channel: string, req: RequestBody): Promise<Result> {
    const id = this.nextId++;
    this.latest.set(channel, id);
    const job: Job = { channel, req };
    this.jobs.set(id, job);
    const worker = this.ensureWorker();
    if (!worker) return this.runOnMainThread(id, job);
    // Copy: the caller keeps its pixels for later re-sampling.
    const copy = new Uint8ClampedArray(req.pixels);
    return new Promise<Result>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...req, id, pixels: copy } as SamplerRequest, [copy.buffer]);
      } catch {
        this.pending.delete(id);
        this.workerFailed = true;
        this.runOnMainThread(id, job).then(resolve, reject);
      }
    });
  }

  private async runOnMainThread(id: number, job: Job): Promise<Result> {
    // Yield once so the UI can paint the "analysing" state first.
    await new Promise((r) => setTimeout(r, 16));
    const { req } = job;
    let data: Result;
    if (req.type === "portrait") {
      const { samplePortrait } = await import("./sampler");
      data = samplePortrait(req.pixels, req.width, req.height, req.count, req.settings, req.seed);
    } else {
      const { sampleShape } = await import("./shapes");
      data = sampleShape(req.pixels, req.width, req.height, req.count, req.seed);
    }
    this.jobs.delete(id);
    if (this.latest.get(job.channel) !== id) throw new Error("superseded");
    if (req.type === "portrait") this.lastMode = "main";
    return data;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error("disposed"));
    this.pending.clear();
    this.jobs.clear();
  }
}
