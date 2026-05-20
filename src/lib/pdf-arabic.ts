import bidiFactory from "bidi-js";
// CJS package: default import avoids named-export interop misses in bundlers.
import reshaperPkg from "arabic-persian-reshaper";

const bidi = bidiFactory();

type ReshaperModule = { ArabicShaper: { convertArabic(s: string): string } };

const convertArabic = (reshaperPkg as unknown as ReshaperModule).ArabicShaper.convertArabic.bind(
  (reshaperPkg as unknown as ReshaperModule).ArabicShaper
);

const hasArabic = (value: string) => /[\u0600-\u06FF]/.test(value);

/**
 * Reshape Arabic + BiDi reorder for jsPDF rendering (logical LTR placement per glyph).
 */
export const pdfArabic = (value: string) => {
  if (!value) return "";
  if (!hasArabic(value)) return value;
  try {
    const reshaped = convertArabic(value);
    const embedding = bidi.getEmbeddingLevels(reshaped, "ltr");
    return bidi.getReorderedString(reshaped, embedding);
  } catch {
    return value;
  }
};
