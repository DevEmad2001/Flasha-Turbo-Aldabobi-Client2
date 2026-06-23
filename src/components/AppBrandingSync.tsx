import { useEffect } from "react";
import { applyAppBrandingIcons } from "@/lib/appLogo";

/** Keeps tab icon and PWA apple-touch-icon aligned with the active UI language. */
export function AppBrandingSync() {
  useEffect(() => {
    applyAppBrandingIcons();
  }, []);

  return null;
}
