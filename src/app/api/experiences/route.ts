import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { CreateExperienceSchema } from "@/lib/experience/schema";
import { PHOTO_BUCKET, clientIp, db, hashEditToken, newEditToken, newSlug, withinRateLimit } from "@/lib/server/supabase";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

/** Publish step 1: create a pending experience and a single-use photo upload URL. */
export async function POST(req: Request) {
  const parsed = CreateExperienceSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400, headers: noStore });
  const d = parsed.data;
  try {
    if (!(await withinRateLimit(clientIp(req.headers), "create", 3600, 20)))
      return NextResponse.json({ error: "rateLimited" }, { status: 429, headers: noStore });

    const id = randomUUID();
    const slug = newSlug();
    const editToken = newEditToken();
    const { error } = await db().from("experiences").insert({
      id,
      slug,
      status: "pending",
      locale: d.locale,
      sender_name: d.senderName,
      recipient_name: d.recipientName,
      title: d.title,
      body: d.body,
      final_message: d.finalMessage,
      auto_continue: d.autoContinue,
      auto_continue_seconds: d.autoContinueSeconds,
      color_mode: d.colorMode,
      photo_width: d.photo.width,
      photo_height: d.photo.height,
      edit_token_hash: hashEditToken(editToken),
    });
    if (error) throw error;

    const up = await db().storage.from(PHOTO_BUCKET).createSignedUploadUrl(`${id}/v1.jpg`);
    if (up.error) throw up.error;
    return NextResponse.json({ slug, editToken, uploadUrl: up.data.signedUrl }, { headers: noStore });
  } catch (e) {
    console.error("create experience failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "server" }, { status: 500, headers: noStore });
  }
}
