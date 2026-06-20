export type AppLanguage = "ar" | "en";

export const APP_LOGO_AR_URL = "/logotrubonewArabic.png";
export const APP_LOGO_EN_URL = "/logotrubonewEnglish.png";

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

/** Updates favicon and apple-touch-icon for browser tab + PWA home screen. */
export function applyAppBrandingIcons(url: string): void {
  for (const rel of ["icon", "apple-touch-icon"] as const) {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      link.type = "image/png";
      document.head.appendChild(link);
    }
    if (link.getAttribute("href") !== url) {
      link.href = url;
    }
  }
}
