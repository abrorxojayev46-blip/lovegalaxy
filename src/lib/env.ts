import { z } from "zod";

/**
 * Public, non-secret configuration. Secrets (Supabase service-role key, token
 * pepper, Turnstile secret) are added in step 3 in a separate `server-only`
 * module so they can never be bundled into client code.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
});

export const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
});

/**
 * The particle lab is a private test page. It is always available in
 * development and hidden (404) in production unless ENABLE_PARTICLE_LAB=true.
 */
export function isParticleLabEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ENABLE_PARTICLE_LAB === "true";
}
