import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";

// Hosts allowed when dev/preview is accessed by hostname (PWA / reverse-proxy checks).
const pwaAllowedHosts = [
  "productflasha.onrender.com",
  "http://localhost:8081",
];

const flashaBuildStamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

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
      name: "flasha-build-stamp",
      transformIndexHtml(html: string) {
        return html.replace(/__FLASHA_BUILD_STAMP__/g, flashaBuildStamp);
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
        "flasha-logo.svg",
        "flasha-icon.svg",
        "logotrubonewArabic.png",
        "logotrubonewEnglish.png",
        "logorepictnew.png",
        "placeholder.svg",
      ],
      manifest: {
        id: "/",
        name: "FLASHA - نظام إدارة المخزون",
        short_name: "FLASHA",
        description: "نظام FLASHA ERP لإدارة المخزون والمبيعات والموظفين",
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
            src: "/logotrubonewArabic.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/logotrubonewArabic.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/logotrubonewEnglish.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/logotrubonewArabic.png",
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
    // Obfuscation breaks Vite lazy route chunks (404 on /assets/pages/Home). Keep disabled for production.
  ].filter(Boolean),
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: "assets/[name]-[hash].js",
        entryFileNames: "assets/[name]-[hash].js",
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
