import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { isParticleLabEnabled } from "@/lib/env";
import { ParticleLab } from "./ParticleLab";

export const metadata: Metadata = {
  title: "Particle Lab",
  robots: { index: false, follow: false },
};

/** Private engine test page. 404 in production unless ENABLE_PARTICLE_LAB=true. */
export default async function ParticleLabPage({ params }: { params: Promise<{ locale: string }> }) {
  if (!isParticleLabEnabled()) notFound();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <ParticleLab />;
}
