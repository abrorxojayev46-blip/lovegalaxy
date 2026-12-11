"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MAX_UPLOAD_MB, MIN_IMAGE_DIMENSION, STORED_IMAGE_MAX_DIMENSION } from "@/config/limits";
import { LETTER_LIMITS } from "@/features/experience/types";
import { SharedExperience, type ExperienceContent } from "@/features/experience/SharedExperience";
import { checkDimensions, validateImageFile } from "@/lib/image/validateImageFile";

interface Photo {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

/** Re-encode in the browser: ≤ 1600 px JPEG (drops EXIF/GPS, small upload, every phone supports it). */
async function preparePhoto(file: File): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  if (checkDimensions(bmp.width, bmp.height)) throw new Error("tooSmall");
  const k = Math.min(1, STORED_IMAGE_MAX_DIMENSION / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * k);
  const height = Math.round(bmp.height * k);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  c.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("decodeFailed"))), "image/jpeg", 0.9));
  return { blob, url: URL.createObjectURL(blob), width, height };
}

const field = "w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-white outline-none focus:border-[#c9b6ff]";
const label = "mb-1.5 block text-sm text-white/75";

export function CreateStudio({ locale }: { locale: "en" | "uz" }) {
  const t = useTranslations("create");
  const te = useTranslations("lab.errors");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [recipientName, setRecipient] = useState("");
  const [senderName, setSender] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [finalMessage, setFinal] = useState("");
  const [autoContinue, setAuto] = useState(false);
  const [autoContinueSeconds, setDelay] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [done, setDone] = useState<{ share: string; edit: string } | null>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  const ready = !!photo && recipientName.trim() && body.trim();
  const content: ExperienceContent | null = photo
    ? { senderName, recipientName, title, body, finalMessage, autoContinue, autoContinueSeconds, colorMode: "pastel", photoUrl: photo.url }
    : null;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const v = await validateImageFile(file);
    if (!v.ok) return setError(v.error === "tooLarge" ? te("tooLarge", { maxMb: MAX_UPLOAD_MB }) : te(v.error));
    try {
      setPhoto(await preparePhoto(file));
    } catch (e) {
      setError(e instanceof Error && e.message === "tooSmall" ? te("tooSmall", { min: MIN_IMAGE_DIMENSION }) : te("decodeFailed"));
    }
  }

  async function publish() {
    if (!ready || !photo) return setError(t("required"));
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/experiences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          locale, senderName, recipientName, title, body, finalMessage, autoContinue, autoContinueSeconds, colorMode: "pastel",
          photo: { width: photo.width, height: photo.height, bytes: photo.blob.size },
        }),
      });
      if (!res.ok) throw new Error(res.status === 429 ? "rateLimited" : "server");
      const { slug, editToken, uploadUrl } = (await res.json()) as { slug: string; editToken: string; uploadUrl: string };
      const up = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/jpeg", "x-upsert": "false" }, body: photo.blob });
      if (!up.ok) throw new Error("upload");
      const fin = await fetch(`/api/experiences/${slug}/complete`, { method: "POST", headers: { authorization: `Bearer ${editToken}` } });
      if (!fin.ok) throw new Error("server");
      const origin = window.location.origin;
      setDone({ share: `${origin}/${locale}/s/${slug}`, edit: `${origin}/${locale}/s/${slug}/edit#k=${editToken}` });
    } catch (e) {
      setError(e instanceof Error && e.message === "rateLimited" ? t("rateLimited") : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, which: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
    } catch {
      /* the link stays visible to copy by hand */
    }
  }

  if (preview && content) return <SharedExperience experience={content} onClose={() => setPreview(false)} />;

  if (done)
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 px-5 py-10">
        <h1 className="font-display text-4xl text-[#f4eeff]">{t("doneTitle")}</h1>
        <section className="rounded-2xl border border-white/15 bg-white/5 p-4">
          <p className={label}>{t("shareLabel")}</p>
          <p className="break-all font-mono text-sm text-white">{done.share}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => copy(done.share, "share")} className="min-h-11 rounded-full bg-[#e9c98a] px-5 text-sm font-medium text-[#1a1428]">
              {copied === "share" ? t("copied") : t("copy")}
            </button>
            <a href={done.share} target="_blank" rel="noopener" className="flex min-h-11 items-center rounded-full border border-white/20 px-5 text-sm text-white/85">
              {t("open")}
            </a>
          </div>
        </section>
        <section className="rounded-2xl border border-[#e9c98a]/40 bg-[#e9c98a]/5 p-4">
          <p className={label}>{t("editLabel")}</p>
          <p className="break-all font-mono text-xs text-white/70">{done.edit}</p>
          <p className="mt-2 text-xs text-white/60">{t("editNote")}</p>
          <button type="button" onClick={() => copy(done.edit, "edit")} className="mt-3 min-h-11 rounded-full border border-white/20 px-5 text-sm text-white/85">
            {copied === "edit" ? t("copied") : t("copy")}
          </button>
        </section>
      </main>
    );

  return (
    <main className="mx-auto max-w-lg px-5 py-8">
      <h1 className="font-display text-4xl text-[#f4eeff]">{t("title")}</h1>
      <div className="mt-6 flex flex-col gap-5">
        <div>
          <span className={label}>{t("photo")}</span>
          <label className="flex min-h-24 cursor-pointer items-center gap-4 rounded-2xl border border-dashed border-white/25 bg-white/5 p-3">
            {photo ? <img src={photo.url} alt="" className="h-20 w-20 rounded-xl object-cover" /> : <span className="px-2 text-white/60">{t("choosePhoto")}</span>}
            {photo && <span className="text-sm text-white/70">{t("changePhoto")}</span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
        </div>
        <label>
          <span className={label}>{t("recipient")}</span>
          <input className={field} value={recipientName} maxLength={LETTER_LIMITS.name} onChange={(e) => setRecipient(e.target.value)} />
        </label>
        <label>
          <span className={label}>{t("sender")}</span>
          <input className={field} value={senderName} maxLength={LETTER_LIMITS.name} onChange={(e) => setSender(e.target.value)} />
        </label>
        <label>
          <span className={label}>{t("letterTitle")}</span>
          <input className={field} value={title} maxLength={LETTER_LIMITS.title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span className={label}>{t("letter")}</span>
          <textarea className={`${field} min-h-48`} value={body} maxLength={LETTER_LIMITS.body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label>
          <span className={label}>{t("finalMessage")}</span>
          <input className={field} value={finalMessage} maxLength={LETTER_LIMITS.finalMessage} onChange={(e) => setFinal(e.target.value)} />
        </label>
        <label className="flex items-center gap-3 text-sm text-white/80">
          <input type="checkbox" className="h-5 w-5 accent-[#e9c98a]" checked={autoContinue} onChange={(e) => setAuto(e.target.checked)} />
          {t("autoContinue")}
        </label>
        {autoContinue && (
          <label>
            <span className={label}>{t("delay", { seconds: autoContinueSeconds })}</span>
            <input type="range" min={LETTER_LIMITS.autoMin} max={LETTER_LIMITS.autoMax} value={autoContinueSeconds} onChange={(e) => setDelay(Number(e.target.value))} className="w-full" />
          </label>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">{error}</p>}
        <div className="flex gap-3 pb-6">
          <button type="button" disabled={!ready} onClick={() => setPreview(true)} className="min-h-12 flex-1 rounded-full border border-white/25 text-white/90 disabled:opacity-40">
            {t("preview")}
          </button>
          <button type="button" disabled={!ready || busy} onClick={() => void publish()} className="min-h-12 flex-1 rounded-full bg-[#e9c98a] font-medium text-[#1a1428] disabled:opacity-40">
            {busy ? t("publishing") : t("publish")}
          </button>
        </div>
      </div>
    </main>
  );
}
