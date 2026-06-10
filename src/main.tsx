import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "@fontsource/tajawal/400.css";
import "@fontsource/tajawal/500.css";
import "@fontsource/tajawal/700.css";
import "./index.css";
import favicon from "./assets/logonew.png";
import { registerSW } from "virtual:pwa-register";
import { installApiAuthorization } from "./api/config";

registerSW({ immediate: true });
installApiAuthorization();

const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
if (faviconLink) {
  faviconLink.href = favicon;
  faviconLink.type = "image/png";
} else {
  const link = document.createElement("link");
  link.rel = "icon";
  link.type = "image/png";
  link.href = favicon;
  document.head.appendChild(link);
}

createRoot(document.getElementById("root")!).render(<App />);
