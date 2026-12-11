import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import type { PublicExperience } from "@/lib/experience/schema";
import { PHOTO_BUCKET, PUBLIC_COLUMNS, SLUG_RE, db } from "@/lib/server/supabase";
import { SharedExperience } from "@/features/experience/SharedExperience";

export const dynamic = "force-dynamic";

// Generic preview card: never the photo, the names or the letter.
export const metadata: Metadata = {
  title: "Someone sent you a LoveGalaxy ✦",
  description: "Open it somewhere quiet.",
  robots: { index: false, follow: false },
  openGraph: { title: "Someone sent you a LoveGalaxy ✦", description: "Open it somewhere quiet." },
};

async function load(slug: string): Promise<PublicExperience | null> {
  if (!SLUG_RE.test(slug)) return null;
  const { data: row, error } = await db()
    .from("experiences")
    .select(`${PUBLIC_COLUMNS}, id, photo_path`)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error || !row?.photo_path) return null;
  const signed = await db().storage.from(PHOTO_BUCKET).createSignedUrl(row.photo_path, 3600);
  if (signed.error) return null;
  // Explicit allow-list: id and photo_path stay on the server.
  return {
    slug: row.slug,
    locale: row.locale,
    senderName: row.sender_name,
    recipientName: row.recipient_name,
    title: row.title,
    body: row.body,
    finalMessage: row.final_message,
    autoContinue: row.auto_continue,
    autoContinueSeconds: row.auto_continue_seconds,
    colorMode: row.color_mode,
    photoUrl: signed.data.signedUrl,
  };
}

export default async function SharedPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const exp = await load(slug);
  if (!exp) notFound();
  return <SharedExperience experience={exp} />;
}
