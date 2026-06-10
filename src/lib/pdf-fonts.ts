import type jsPDF from "jspdf";

let cachedRegularBase64: string | null = null;
let cachedBoldBase64: string | null = null;

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

/** Public Tajawal TTF in `public/fonts/` (bundled locally for jsPDF embedding). */
const publicFontUrl = (filename: string) => {
  const viteBase =
    `${import.meta.env.BASE_URL ?? "/"}`.trim() || "/";
  const normalizedBase = viteBase.endsWith("/") ? viteBase : `${viteBase}/`;
  if (typeof window !== "undefined") {
    return new URL(`fonts/${filename}`, `${window.location.origin}${normalizedBase}`).href;
  }
  return `${normalizedBase}fonts/${filename}`.replace(/([^:])\/{2,}/gu, "$1/");
};

const fetchAsBase64 = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load font: ${url}`);
  const buffer = await res.arrayBuffer();
  return arrayBufferToBase64(buffer);
};

/** Embeds Tajawal for Arabic shaping in PDF (jsPDF fallback fonts break Arabic glyphs). */
export const ensureTajawalFont = async (doc: jsPDF) => {
  const fontList = doc.getFontList?.() as Record<string, unknown> | undefined;
  if (fontList?.Tajawal) return;

  if (!cachedRegularBase64) {
    cachedRegularBase64 = await fetchAsBase64(publicFontUrl("Tajawal-Regular.ttf"));
  }
  if (!cachedBoldBase64) {
    cachedBoldBase64 = await fetchAsBase64(publicFontUrl("Tajawal-Bold.ttf"));
  }

  doc.addFileToVFS("Tajawal-Regular.ttf", cachedRegularBase64);
  doc.addFont("Tajawal-Regular.ttf", "Tajawal", "normal");

  doc.addFileToVFS("Tajawal-Bold.ttf", cachedBoldBase64);
  doc.addFont("Tajawal-Bold.ttf", "Tajawal", "bold");
};
