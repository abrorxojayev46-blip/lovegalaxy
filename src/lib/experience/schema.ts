import { z } from "zod";
import { MAX_UPLOAD_BYTES, STORED_IMAGE_MAX_DIMENSION } from "@/config/limits";
import { LETTER_LIMITS } from "@/features/experience/types";
import { COLOR_MODES } from "@/features/particles/engine/types";

/** What the studio sends on Publish. The database enforces the same limits again. */
export const CreateExperienceSchema = z.object({
  locale: z.enum(["en", "uz"]),
  senderName: z.string().trim().max(LETTER_LIMITS.name),
  recipientName: z.string().trim().min(1).max(LETTER_LIMITS.name),
  title: z.string().trim().max(LETTER_LIMITS.title),
  body: z.string().max(LETTER_LIMITS.body).refine((s) => s.trim().length > 0),
  finalMessage: z.string().trim().max(LETTER_LIMITS.finalMessage),
  autoContinue: z.boolean(),
  autoContinueSeconds: z.number().int().min(LETTER_LIMITS.autoMin).max(LETTER_LIMITS.autoMax),
  colorMode: z.enum(COLOR_MODES as unknown as [string, ...string[]]),
  photo: z.object({
    width: z.number().int().min(1).max(STORED_IMAGE_MAX_DIMENSION),
    height: z.number().int().min(1).max(STORED_IMAGE_MAX_DIMENSION),
    bytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
  }),
});
export type CreateExperienceInput = z.infer<typeof CreateExperienceSchema>;

/** Public, read-only content of a published experience. */
export interface PublicExperience {
  slug: string;
  locale: "en" | "uz";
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
