import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import obfuscatorPlugin from "vite-plugin-javascript-obfuscator";
import { VitePWA } from "vite-plugin-pwa";

// Hosts allowed when dev/preview is accessed by hostname (PWA / reverse-proxy checks).
const pwaAllowedHosts = [
  "wei-noncontemptible-bridger.ngrok-free.dev",
  "f119-2a01-9700-3fa2-3b00-80fb-e7d5-d076-8c54.ngrok-free.app",
  "mq-erp.com",
  "www.mq-erp.com",
  "194.163.157.119",
];

let mqBuildStamp = "";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    allowedHosts: pwaAllowedHosts,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  preview: {
    host: "::",
    port: 4173,
    allowedHosts: pwaAllowedHosts,
  },
  plugins: [
    {
      name: "mq-build-stamp",
      buildStart() {
        mqBuildStamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      },
      transformIndexHtml(html: string) {
        return html.replace(/%VITE_BUILD_STAMP%/g, mqBuildStamp || "dev");
      },
    },
    react(),
    VitePWA({
      // Put SW + manifest under /assets/ so hosts that only resolve real files for /assets/* still serve them (root was returning index.html).
      filename: "assets/sw.js",
      manifestFilename: "assets/manifest.webmanifest",
      registerType: "autoUpdate",
      injectRegister: null,
      includeAssets: [
        "favicon.ico",
        "robots.txt",
        "mq-logo.png",
        "mq-logo-white.png",
        "placeholder.svg",
      ],
      manifest: {
        id: "/",
        name: "MQ - نظام إدارة المخزون",
        short_name: "MQ",
        description: "نظام MQ ERP لإدارة المخزون والمبيعات والموظفين",
        theme_color: "#3b82f6",
        background_color: "#f4f6fb",
        display: "standalone",
        start_url: "/",
        scope: "/",
        lang: "ar",
        dir: "rtl",
        orientation: "any",
        icons: [
          {
            src: "/mq-logo.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/mq-logo.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/mq-logo-white.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // لا نخزّن index.html في precache — وإلا يبقى shell قديم يشير إلى حزم JS قديمة بعد النشر
        // (نفس قاعدة البيانات + API محدث لكن الواجهة لا تعرض التحديثات).
        globPatterns: ["**/*.{js,css,ico,png,svg,woff2,webmanifest}"],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "pages",
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 32, maxAgeSeconds: 60 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
    mode === "development" && componentTagger(),
    mode !== "development" &&
      obfuscatorPlugin({
        apply: "build",
        options: {
          compact: true,
          controlFlowFlattening: true,
          controlFlowFlatteningThreshold: 0.5,
          deadCodeInjection: false,
          debugProtection: false,
          stringArray: true,
          stringArrayEncoding: ["base64"],
          rotateStringArray: true,
          renameGlobals: false,
          target: "browser",
        },
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
