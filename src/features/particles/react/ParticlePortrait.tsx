"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { EngineOptions, EnginePhase, EngineStats, ParticleEngine } from "../engine/ParticleEngine";
import type { ImageSource } from "../engine/imageLoader";

export interface ParticlePortraitHandle {
  engine: () => ParticleEngine | null;
}

export interface ParticlePortraitProps extends Omit<EngineOptions, "onPhase" | "onStats" | "onError"> {
  image: ImageSource | null;
  className?: string;
  onPhase?: (phase: EnginePhase) => void;
  onStats?: (stats: EngineStats) => void;
  onError?: (error: Error) => void;
  onReady?: (engine: ParticleEngine) => void;
}

/**
 * Mounts the particle engine into a div. Three.js and the engine are loaded
 * lazily on the client, so pages that never show a portrait never download them.
 */
export const ParticlePortrait = forwardRef<ParticlePortraitHandle, ParticlePortraitProps>(function ParticlePortrait(
  { image, className, onPhase, onStats, onError, onReady, ...options },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ParticleEngine | null>(null);
  const callbacks = useRef({ onPhase, onStats, onError, onReady });
  callbacks.current = { onPhase, onStats, onError, onReady };
  // Options are read once at mount; later changes go through the engine API.
  const initialOptions = useRef(options);

  useImperativeHandle(ref, () => ({ engine: () => engineRef.current }), []);

  useEffect(() => {
    let cancelled = false;
    let engine: ParticleEngine | null = null;
    void import("../engine/ParticleEngine").then(({ ParticleEngine }) => {
      if (cancelled || !hostRef.current) return;
      engine = new ParticleEngine(hostRef.current, {
        ...initialOptions.current,
        onPhase: (p) => callbacks.current.onPhase?.(p),
        onStats: (s) => callbacks.current.onStats?.(s),
        onError: (e) => callbacks.current.onError?.(e),
      });
      engineRef.current = engine;
      callbacks.current.onReady?.(engine);
    });
    return () => {
      cancelled = true;
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!image) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = () => {
      const engine = engineRef.current;
      if (engine) {
        engine.setImage(image).catch(() => {
          /* reported through onError */
        });
      } else if (tries++ < 100) {
        timer = setTimeout(apply, 30);
      }
    };
    apply();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [image]);

  return <div ref={hostRef} className={className} />;
});
