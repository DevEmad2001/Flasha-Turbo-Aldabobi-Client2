import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "@fontsource/tajawal/400.css";
import "@fontsource/tajawal/500.css";
import "@fontsource/tajawal/700.css";
import "./index.css";
import { registerSW } from "virtual:pwa-register";
import { installApiAuthorization } from "./api/config";
import { applyAppBrandingIcons, getAppLogoUrl, readStoredAppLanguage } from "./lib/appLogo";

registerSW({ immediate: true });
installApiAuthorization();

applyAppBrandingIcons(getAppLogoUrl(readStoredAppLanguage()));

createRoot(document.getElementById("root")!).render(<App />);
