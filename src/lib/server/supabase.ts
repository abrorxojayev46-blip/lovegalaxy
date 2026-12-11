import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only access to Supabase with the service-role key. Never import from client code
 * (the "server-only" import makes the build fail if that happens).
 */
let client: SupabaseClient | null = null;
export function db(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("LoveGalaxy server is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  // Accept the Project URL however it was pasted (e.g. with "/rest/v1/" or a trailing slash).
  let origin: string;
  try {
    origin = new URL(url.trim()).origin;
  } catch {
    throw new Error("SUPABASE_URL is not a valid URL.");
  }
  client ??= createClient(origin, key.trim(), { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

function pepper(): string {
  const p = process.env.EDIT_TOKEN_PEPPER;
  if (!p || p.length < 32) throw new Error("LoveGalaxy server is not configured (EDIT_TOKEN_PEPPER, 32+ characters).");
  return p;
}

/** bytea value for PostgREST. */
const hex = (b: Buffer) => `\\x${b.toString("hex")}`;

/** HMAC-SHA256 of the private edit token (the token itself is never stored). */
export const hashEditToken = (token: string) => hex(createHmac("sha256", pepper()).update(`edit:${token}`).digest());
/** Salted hash of the visitor's IP, for rate limiting only. */
export const ipKey = (ip: string) => hex(createHmac("sha256", pepper()).update(`ip:${ip}`).digest());

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** 12 random base58 characters (~70 bits), uniform via rejection sampling. */
export function newSlug(): string {
  let out = "";
  while (out.length < 12) for (const b of randomBytes(16)) if (b < 232 && out.length < 12) out += B58[b % 58];
  return out;
}
export const newEditToken = () => randomBytes(32).toString("base64url");

export const SLUG_RE = /^[1-9A-HJ-NP-Za-km-z]{12}$/;
export const PHOTO_BUCKET = "photos";

export function clientIp(headers: Headers): string {
  return headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function withinRateLimit(ip: string, bucket: string, windowSeconds: number, max: number): Promise<boolean> {
  const { data, error } = await db().rpc("rate_limit_hit", { p_key: ipKey(ip), p_bucket: bucket, p_window_seconds: windowSeconds, p_max: max });
  if (error) throw error;
  return data === true;
}

/** Columns the public experience may expose — an explicit allow-list (never tokens or paths). */
export const PUBLIC_COLUMNS =
  "slug, locale, sender_name, recipient_name, title, body, final_message, auto_continue, auto_continue_seconds, color_mode, photo_width, photo_height";
