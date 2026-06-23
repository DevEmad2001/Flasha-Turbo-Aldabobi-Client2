import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "@fontsource/tajawal/400.css";
import "@fontsource/tajawal/500.css";
import "@fontsource/tajawal/700.css";
import "./index.css";
import { registerSW } from "virtual:pwa-register";
import { installApiAuthorization } from "./api/config";
import { applyAppBrandingIcons } from "./lib/appLogo";

registerSW({ immediate: true });
installApiAuthorization();

applyAppBrandingIcons();

createRoot(document.getElementById("root")!).render(<App />);
