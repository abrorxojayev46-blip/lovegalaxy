/** Everything the creator can write. Rendered with textContent only (never as HTML). */
export interface LetterContent {
  senderName: string;
  recipientName: string;
  title: string;
  /** Plain text; blank lines separate paragraphs. */
  body: string;
  /** Optional; empty string = no final message. */
  finalMessage: string;
  autoContinue: boolean;
  /** 10–120 s; used only when autoContinue is on. */
  autoContinueSeconds: number;
}

/** UI strings, already translated by the host. */
export interface ExperienceStrings {
  openLabel: string; // accessible name of the envelope
  tapToOpen: string;
  continue: string;
  /** e.g. (s) => `Continuing in ${s} s` */
  autoContinueIn: (seconds: number) => string;
  readAgain: string;
  watchAgain: string;
  close: string;
  /** Builds the salutation line, e.g. (name) => `My dearest ${name},` */
  salutation: (recipient: string) => string;
  /** Builds the signature line, e.g. (name) => `Forever yours, ${name}` */
  signature: (sender: string) => string;
}

/** Scenes in their fixed order (see docs/experience-spec.md). */
export type Scene =
  | "galaxy"
  | "envelopeForming"
  | "envelopeReady"
  | "opening"
  | "unfolding"
  | "reading"
  | "dissolving"
  | "forming"
  | "final";

export const SCENE_ORDER: readonly Scene[] = [
  "galaxy",
  "envelopeForming",
  "envelopeReady",
  "opening",
  "unfolding",
  "reading",
  "dissolving",
  "forming",
  "final",
];

export const LETTER_LIMITS = { name: 60, title: 120, body: 5000, finalMessage: 280, autoMin: 10, autoMax: 120 } as const;

export function clampLetter(c: LetterContent): LetterContent {
  const cut = (s: string, n: number) => (s ?? "").slice(0, n);
  return {
    senderName: cut(c.senderName, LETTER_LIMITS.name).trim(),
    recipientName: cut(c.recipientName, LETTER_LIMITS.name).trim(),
    title: cut(c.title, LETTER_LIMITS.title).trim(),
    body: cut(c.body, LETTER_LIMITS.body),
    finalMessage: cut(c.finalMessage, LETTER_LIMITS.finalMessage).trim(),
    autoContinue: !!c.autoContinue,
    autoContinueSeconds: Math.min(LETTER_LIMITS.autoMax, Math.max(LETTER_LIMITS.autoMin, Math.round(c.autoContinueSeconds || 30))),
  };
}
