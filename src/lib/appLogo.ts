export type AppLanguage = "ar" | "en";

export const APP_LOGO_AR_URL = "/turbo-logo-ar.png";
export const APP_LOGO_EN_URL = "/turbo-logo-en.png";
export const APP_MARK_URL = "/turbo-mark.png";
export const APP_PWA_ICON_URL = "/turbo-pwa-192.png";

export function getAppLogoUrl(language: AppLanguage): string {
  return language === "ar" ? APP_LOGO_AR_URL : APP_LOGO_EN_URL;
}

export function readStoredAppLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem("flasha-language");
    if (saved === "en" || saved === "ar") return saved;
  } catch {
    /* localStorage unavailable */
  }
  return "ar";
}

/** Keeps small browser/PWA surfaces on the legible, language-neutral brand mark. */
export function applyAppBrandingIcons(): void {
  const icons = [
    { rel: "icon", href: APP_MARK_URL },
    { rel: "apple-touch-icon", href: APP_PWA_ICON_URL },
  ] as const;

  for (const { rel, href } of icons) {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      link.type = "image/png";
      document.head.appendChild(link);
    }
    if (link.getAttribute("href") !== href) {
      link.href = href;
    }
  }
}
