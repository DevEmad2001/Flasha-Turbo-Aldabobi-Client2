import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "@fontsource/tajawal/400.css";
import "@fontsource/tajawal/500.css";
import "@fontsource/tajawal/700.css";
import "./index.css";
import { registerSW } from "virtual:pwa-register";
import { installApiAuthorization } from "./api/config";
import { applyAppBrandingIcons } from "./lib/appLogo";

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
} else if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => void registration.unregister());
  });
}

installApiAuthorization();

applyAppBrandingIcons();

createRoot(document.getElementById("root")!).render(<App />);
