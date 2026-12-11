"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div role="group" aria-label={t("language")} className={`flex rounded-full border border-white/10 bg-black/30 p-0.5 text-[12px] backdrop-blur-md ${className}`}>
      {routing.locales.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          disabled={pending}
          onClick={() => startTransition(() => router.replace(pathname, { locale: l }))}
          className={`min-h-8 rounded-full px-2.5 transition-colors ${
            l === locale ? "bg-white/15 text-starlight" : "text-white/55 hover:text-white/85"
          }`}
        >
          {t(`languages.${l}`)}
        </button>
      ))}
    </div>
  );
}
