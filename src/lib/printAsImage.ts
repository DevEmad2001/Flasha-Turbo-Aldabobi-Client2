import { toPng } from "html-to-image";

/** Receipt width in CSS px at 96dpi — matches physical paper width for PNG capture. */
export function thermalCssWidthPx(paperWidthMm: 58 | 80): number {
  return paperWidthMm === 58 ? 219 : 302;
}

/** Capture scale — sharper on short receipts; reduced on very long supermarket-style invoices. */
const CAPTURE_PIXEL_RATIO_DEFAULT = 2.5;
/** Max raster height per ESC/POS GS v 0 chunk (memory + printer buffer safe). */
const MAX_ESC_POS_CHUNK_HEIGHT_PX = 1600;

const CAPTURE_MOUNT_ID = "__flasha_capture_mount__";
const CAPTURE_STYLE_ID = "__flasha_capture_style__";

function parsePrintHtml(html: string): { styles: string; body: string } {
  const styleBlocks: string[] = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match: RegExpExecArray | null;
  while ((match = styleRegex.exec(html)) !== null) {
    styleBlocks.push(match[1]);
  }
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return {
    styles: styleBlocks.join("\n"),
    body: bodyMatch?.[1] ?? html,
  };
}

export function isThermalReceiptHtml(html: string): boolean {
  return /\b(80|58)\s*mm\b/i.test(html);
}

function waitForImages(root: ParentNode): Promise<void> {
  const imgs = Array.from(root.querySelectorAll("img"));
  if (imgs.length === 0) return Promise.resolve();
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) resolve();
          else {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }
        })
    )
  ).then(() => undefined);
}

async function urlToDataUrl(url: string): Promise<string> {
  if (!url || url.startsWith("data:")) return url;
  try {
    const res = await fetch(url, { mode: "cors", credentials: "same-origin" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

/** Replace img src with inline base64 so html-to-image never hits CORS/taint. */
async function inlineImagesInHtml(html: string): Promise<string> {
  const imgRegex = /<img\b[^>]*\ssrc=["']([^"']+)["'][^>]*>/gi;
  const matches = [...html.matchAll(imgRegex)];
  if (matches.length === 0) return html;

  let result = html;
  for (const match of matches) {
    const fullTag = match[0];
    const src = match[1];
    const dataUrl = await urlToDataUrl(src);
    if (dataUrl !== src) {
      result = result.replace(fullTag, fullTag.replace(src, dataUrl));
    }
  }
  return result;
}

function capturePixelRatioForHeight(scrollHeightPx: number): number {
  if (scrollHeightPx > 14000) return 1;
  if (scrollHeightPx > 8000) return 1.25;
  if (scrollHeightPx > 4000) return 1.75;
  if (scrollHeightPx > 2000) return 2;
  return CAPTURE_PIXEL_RATIO_DEFAULT;
}

async function captureToPng(content: HTMLElement): Promise<string> {
  const pixelRatio = capturePixelRatioForHeight(content.scrollHeight);
  const opts = {
    pixelRatio,
    backgroundColor: "#ffffff",
    cacheBust: true,
    skipAutoScale: false,
    useCORS: true,
    includeQueryParams: true,
  };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 180 * attempt));
      return await toPng(content, opts);
    } catch (e) {
      lastErr = e;
      // Retry long receipts with lower resolution
      if (attempt < 2 && content.scrollHeight > 4000) {
        opts.pixelRatio = Math.max(1, opts.pixelRatio - 0.5);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("PNG capture failed");
}

function cleanupCaptureNodes(): void {
  document.getElementById(CAPTURE_MOUNT_ID)?.remove();
  document.getElementById(CAPTURE_STYLE_ID)?.remove();
}

/** Render invoice/receipt HTML off-screen and capture as PNG (Arabic-safe for thermal printers). */
export async function htmlToPngDataUrl(html: string, paperWidthMm: 58 | 80 = 80): Promise<string> {
  const { styles, body } = parsePrintHtml(html);
  const thermal = isThermalReceiptHtml(html);
  const thermalWidthPx = thermalCssWidthPx(paperWidthMm);
  const inlinedBody = await inlineImagesInHtml(body);

  cleanupCaptureNodes();

  const styleEl = document.createElement("style");
  styleEl.id = CAPTURE_STYLE_ID;
  styleEl.textContent = `
    #${CAPTURE_MOUNT_ID} .__flasha_capture_root__ {
      background: #fff !important;
      color: #000 !important;
      font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif !important;
      direction: rtl;
      width: ${thermal ? `${thermalWidthPx}px` : "794px"};
      max-width: ${thermal ? `${thermalWidthPx}px` : "794px"};
    }
    ${styles}
  `;

  const mount = document.createElement("div");
  mount.id = CAPTURE_MOUNT_ID;
  mount.setAttribute("aria-hidden", "true");
  mount.style.cssText =
    "position:fixed;left:-9999px;top:0;opacity:0.01;pointer-events:none;z-index:-1;overflow:visible;";
  mount.innerHTML = `<div class="__flasha_capture_root__">${inlinedBody}</div>`;

  document.head.appendChild(styleEl);
  document.body.appendChild(mount);

  const content = mount.querySelector(".__flasha_capture_root__") as HTMLElement | null;
  if (!content) {
    cleanupCaptureNodes();
    throw new Error("Capture root missing");
  }

  try {
    await waitForImages(mount);
    try {
      await document.fonts?.ready;
    } catch {
      /* fonts API unavailable */
    }
    await new Promise((r) => setTimeout(r, 150));
    return await captureToPng(content);
  } finally {
    cleanupCaptureNodes();
  }
}

/** Minimal print document — single PNG so any printer (incl. Chinese thermal) prints Arabic correctly. */
export function buildImagePrintHtml(
  imageSrc: string,
  thermal: boolean,
  officeFit = false,
  paperWidthMm: 58 | 80 = 80
): string {
  const safeSrc = imageSrc.replace(/"/g, "&quot;");

  if (officeFit && thermal) {
    const fitMm = paperWidthMm === 58 ? 52 : 72;
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>print</title>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body { display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; }
    img {
      display: block;
      width: ${fitMm}mm;
      max-width: ${fitMm}mm;
      height: auto;
      margin: 0 auto;
      page-break-inside: avoid;
    }
    @media print {
      @page { size: A4 portrait; margin: 8mm; }
      html, body { margin: 0 !important; padding: 0 !important; }
      img { width: ${fitMm}mm !important; max-width: ${fitMm}mm !important; height: auto !important; page-break-inside: avoid; }
    }
  </style>
</head>
<body><img src="${safeSrc}" alt="receipt" /></body>
</html>`;
  }

  const pageSize = thermal ? `${paperWidthMm}mm auto` : "auto";
  const imgWidth = thermal ? `${paperWidthMm}mm` : "100%";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>print</title>
  <style>
    @page { margin: 0; size: ${pageSize}; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body { display: flex; justify-content: center; }
    img {
      display: block;
      width: ${imgWidth};
      max-width: 100%;
      height: auto;
      margin: 0 auto;
      image-rendering: -webkit-optimize-contrast;
      image-rendering: crisp-edges;
    }
    @media print {
      @page { margin: 0; size: ${pageSize}; }
      html, body { width: ${thermal ? `${paperWidthMm}mm` : "auto"} !important; margin: 0 !important; padding: 0 !important; }
      img { width: ${imgWidth} !important; page-break-inside: avoid; }
    }
  </style>
</head>
<body><img src="${safeSrc}" alt="receipt" /></body>
</html>`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load receipt image"));
    img.src = src;
  });
}

/** Ensure captured receipt PNG has real content (not a blank white image). */
export async function validateReceiptPng(dataUrl: string): Promise<HTMLImageElement> {
  const img = await loadImage(dataUrl);
  if (img.naturalWidth < 20 || img.naturalHeight < 20) {
    throw new Error("Receipt image is empty");
  }
  return img;
}

/** Blob URL avoids huge data: URLs in innerHTML (Chrome blank-print bug). */
export function dataUrlToBlobUrl(dataUrl: string): string {
  const [header, b64] = dataUrl.split(",");
  const mime = header?.match(/:(.*?);/)?.[1] ?? "image/png";
  const binary = atob(b64 ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

async function waitForImageElement(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) {
    try {
      await img.decode();
    } catch {
      /* ignore */
    }
    return;
  }
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Receipt image failed to load"));
  });
  try {
    await img.decode();
  } catch {
    /* ignore */
  }
}

export { waitForImageElement };

function imageDataToEscPosRaster(width: number, height: number, data: Uint8ClampedArray): Uint8Array {
  const bytesPerRow = Math.ceil(width / 8);
  const raster = new Uint8Array(bytesPerRow * height);

  for (let y = 0; y < height; y++) {
    for (let xByte = 0; xByte < bytesPerRow; xByte++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = xByte * 8 + bit;
        if (x >= width) continue;
        const i = (y * width + x) * 4;
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (lum < 168) byte |= 0x80 >> bit;
      }
      raster[y * bytesPerRow + xByte] = byte;
    }
  }

  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;
  const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  const out = new Uint8Array(header.length + raster.length);
  out.set(header, 0);
  out.set(raster, header.length);
  return out;
}

/** Convert PNG to one or more ESC/POS raster chunks (long supermarket receipts). */
export async function pngDataUrlToEscPosRasterChunks(
  dataUrl: string,
  paperWidthMm: 58 | 80
): Promise<Uint8Array[]> {
  const targetWidthPx = paperWidthMm === 58 ? 384 : 576;
  const img = await loadImage(dataUrl);
  const scale = targetWidthPx / img.width;
  const totalHeightPx = Math.max(1, Math.round(img.height * scale));

  if (totalHeightPx <= MAX_ESC_POS_CHUNK_HEIGHT_PX) {
    return [await pngDataUrlToEscPosRaster(dataUrl, paperWidthMm)];
  }

  const chunks: Uint8Array[] = [];
  let offsetY = 0;

  while (offsetY < totalHeightPx) {
    const chunkHeight = Math.min(MAX_ESC_POS_CHUNK_HEIGHT_PX, totalHeightPx - offsetY);
    const canvas = document.createElement("canvas");
    canvas.width = targetWidthPx;
    canvas.height = chunkHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidthPx, chunkHeight);
    const srcY = offsetY / scale;
    const srcH = chunkHeight / scale;
    ctx.drawImage(img, 0, srcY, img.width, srcH, 0, 0, targetWidthPx, chunkHeight);

    const { data, width, height } = ctx.getImageData(0, 0, targetWidthPx, chunkHeight);
    chunks.push(imageDataToEscPosRaster(width, height, data));
    offsetY += chunkHeight;
  }

  return chunks;
}

/** Convert PNG data URL to ESC/POS raster (GS v 0) for Bluetooth thermal printers. */
export async function pngDataUrlToEscPosRaster(
  dataUrl: string,
  paperWidthMm: 58 | 80
): Promise<Uint8Array> {
  const chunks = await pngDataUrlToEscPosRasterChunks(dataUrl, paperWidthMm);
  if (chunks.length === 1) return chunks[0];

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}
