"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { ParticleEngine } from "@/features/particles/engine/ParticleEngine";
import type { ColorMode } from "@/features/particles/engine/types";
import { ExperiencePlayer } from "./ExperiencePlayer";

export interface ExperienceContent {
  senderName: string;
  recipientName: string;
  title: string;
  body: string;
  finalMessage: string;
  autoContinue: boolean;
  autoContinueSeconds: number;
  colorMode: string;
  photoUrl: string;
}

/**
 * The read-only experience: galaxy → envelope → letter → stars → portrait → final scene.
 * Used by the public share page and by the studio's preview. It has no editing controls.
 */
export function SharedExperience({ experience: e, onClose }: { experience: ExperienceContent; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useTranslations("experience");
  const tc = useTranslations("create");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const engine = new ParticleEngine(el, { autoForm: false, disableDoubleTap: true, visual: { colorMode: e.colorMode as ColorMode } });
    const player = new ExperiencePlayer(
      el,
      engine,
      {
        senderName: e.senderName,
        recipientName: e.recipientName,
        title: e.title,
        body: e.body,
        finalMessage: e.finalMessage,
        autoContinue: e.autoContinue,
        autoContinueSeconds: e.autoContinueSeconds,
      },
      {
        openLabel: t("openLabel"),
        tapToOpen: t("tapToOpen"),
        continue: t("continue"),
        autoContinueIn: (seconds) => t("autoContinueIn", { seconds }),
        readAgain: t("readAgain"),
        watchAgain: t("watchAgain"),
        close: t("close"),
        salutation: (name) => t("salutation", { name }),
        signature: (name) => t("signature", { name }),
      },
    );
    void engine.setImage(e.photoUrl).catch(() => undefined);
    void player.play();
    return () => {
      player.dispose();
      engine.dispose();
    };
  }, [e, t]);

  return (
    <div className="fixed inset-0 z-40 bg-[#02030a]">
      <div ref={ref} className="absolute inset-0 touch-none select-none" aria-label={t("openLabel")} />
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 z-50 min-h-11 rounded-full border border-white/20 bg-black/50 px-4 text-sm text-white/85 backdrop-blur"
        >
          {tc("closePreview")}
        </button>
      )}
    </div>
  );
}
