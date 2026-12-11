import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { CreateStudio } from "./CreateStudio";

export const metadata: Metadata = { title: "Create your LoveGalaxy", robots: { index: false } };

export default async function CreatePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <CreateStudio locale={locale as "en" | "uz"} />;
}
