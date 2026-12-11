/// <reference lib="webworker" />
import { samplePortrait } from "./sampler";
import { sampleShape } from "./shapes";
import type { SamplerRequest } from "./types";

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<SamplerRequest>) => {
  const req = event.data;
  try {
    if (req.type === "portrait") {
      const data = samplePortrait(req.pixels, req.width, req.height, req.count, req.settings, req.seed);
      self.postMessage({ id: req.id, ok: true, data }, [
        data.target.buffer,
        data.color.buffer,
        data.tint.buffer,
        data.size.buffer,
        data.params.buffer,
      ]);
    } else {
      const data = sampleShape(req.pixels, req.width, req.height, req.count, req.seed);
      self.postMessage({ id: req.id, ok: true, data }, [
        data.uv.buffer,
        data.colors.buffer,
        data.sizes.buffer,
        data.delays.buffer,
        data.kinds.buffer,
      ]);
    }
  } catch (error) {
    self.postMessage({ id: req.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
