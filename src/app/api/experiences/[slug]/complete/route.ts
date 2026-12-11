import { NextResponse } from "next/server";
import { MAX_UPLOAD_BYTES } from "@/config/limits";
import { PHOTO_BUCKET, SLUG_RE, clientIp, db, hashEditToken, withinRateLimit } from "@/lib/server/supabase";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };
const notFound = () => NextResponse.json({ error: "notFound" }, { status: 404, headers: noStore });

/** Publish step 2 (needs the private edit token): verify the uploaded photo, then publish. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const token = req.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!SLUG_RE.test(slug) || !token) return notFound();
  try {
    if (!(await withinRateLimit(clientIp(req.headers), "complete", 3600, 60)))
      return NextResponse.json({ error: "rateLimited" }, { status: 429, headers: noStore });

    const { data: row, error } = await db()
      .from("experiences")
      .select("id, status")
      .eq("slug", slug)
      .eq("edit_token_hash", hashEditToken(token))
      .maybeSingle();
    if (error) throw error;
    if (!row) return notFound(); // wrong token and unknown slug look the same
    if (row.status === "published") return NextResponse.json({ ok: true }, { headers: noStore });

    const path = `${row.id}/v1.jpg`;
    const file = await db().storage.from(PHOTO_BUCKET).download(path);
    if (file.error || !file.data) return NextResponse.json({ error: "photoMissing" }, { status: 400, headers: noStore });
    const head = new Uint8Array(await file.data.slice(0, 3).arrayBuffer());
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isJpeg || file.data.size > MAX_UPLOAD_BYTES) {
      await db().storage.from(PHOTO_BUCKET).remove([path]);
      return NextResponse.json({ error: "photoInvalid" }, { status: 400, headers: noStore });
    }

    const upd = await db()
      .from("experiences")
      .update({ status: "published", photo_path: path, photo_version: 1, published_at: new Date().toISOString() })
      .eq("id", row.id);
    if (upd.error) throw upd.error;
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error("complete experience failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "server" }, { status: 500, headers: noStore });
  }
}
