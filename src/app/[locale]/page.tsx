import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { use } from "react";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { Link } from "@/i18n/navigation";
import { isParticleLabEnabled } from "@/lib/env";

/**
 * Temporary scaffold page (step 1). The real landing page is built in step 8 —
 * this page says so honestly instead of showing fake features.
 */
export default function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale as Locale);
  const t = useTranslations("home");
  const c = useTranslations("common");

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-6 px-6 text-center">
      <LanguageSwitcher />
      <h1 className="font-display text-5xl tracking-wide">{c("brand")}</h1>
      <p className="font-display text-xl text-white/75">{t("tagline")}</p>
      <Link href="/create" className="flex min-h-12 items-center rounded-full bg-gold px-7 font-medium text-[#1a1428]">
        {t("create")}
      </Link>
      {isParticleLabEnabled() && (
        <Link href="/lab/particles" className="text-sm text-gold underline underline-offset-4">
          {t("labLink")}
        </Link>
      )}
    </main>
  );
}
