import { useEffect } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { applyAppBrandingIcons, getAppLogoUrl } from "@/lib/appLogo";

/** Keeps tab icon and PWA apple-touch-icon aligned with the active UI language. */
export function AppBrandingSync() {
  const { language } = useLanguage();

  useEffect(() => {
    applyAppBrandingIcons(getAppLogoUrl(language));
  }, [language]);

  return null;
}
