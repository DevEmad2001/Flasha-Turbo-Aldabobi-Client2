import { toPng } from "html-to-image";

/** ~80mm receipt width at 96 CSS px/in (thermal templates use 80mm). */
const THERMAL_CSS_WIDTH_PX = 302;
/** Capture scale — sharper output on dot-matrix / Chinese thermal printers. */
const CAPTURE_PIXEL_RATIO = 2.5;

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

/** Render invoice/receipt HTML off-screen and capture as PNG (Arabic-safe for thermal printers). */
export async function htmlToPngDataUrl(html: string): Promise<string> {
  const { styles, body } = parsePrintHtml(html);
  const thermal = isThermalReceiptHtml(html);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.title = "receipt-capture";
  iframe.style.cssText =
    "position:fixed;left:-10000px;top:0;width:0;height:0;border:0;visibility:hidden;pointer-events:none;";

  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    throw new Error("Capture iframe unavailable");
  }

  doc.open();
  doc.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><style>
    ${styles}
    html, body { margin: 0; padding: 0; background: #fff !important; }
    .__flasha_capture_root__ {
      background: #fff !important;
      color: #000 !important;
      font-family: system-ui, "Segoe UI", Tahoma, "Tajawal", Arial, sans-serif !important;
      direction: rtl;
      width: ${thermal ? `${THERMAL_CSS_WIDTH_PX}px` : "794px"};
      max-width: ${thermal ? `${THERMAL_CSS_WIDTH_PX}px` : "794px"};
    }
  </style></head><body><div class="__flasha_capture_root__">${body}</div></body></html>`);
  doc.close();

  const content = doc.querySelector(".__flasha_capture_root__") as HTMLElement | null;
  if (!content) {
    iframe.remove();
    throw new Error("Capture root missing");
  }

  try {
    await waitForImages(doc);
    try {
      await doc.fonts?.ready;
    } catch {
      /* fonts API unavailable */
    }
    await new Promise((r) => setTimeout(r, 80));

    return await toPng(content, {
      pixelRatio: CAPTURE_PIXEL_RATIO,
      backgroundColor: "#ffffff",
      cacheBust: true,
      skipAutoScale: false,
    });
  } finally {
    iframe.remove();
  }
}

/** Minimal print document — single PNG so any printer (incl. Chinese thermal) prints Arabic correctly. */
export function buildImagePrintHtml(pngDataUrl: string, thermal: boolean): string {
  const pageSize = thermal ? "80mm auto" : "auto";
  const imgWidth = thermal ? "80mm" : "100%";
  const safeSrc = pngDataUrl.replace(/"/g, "&quot;");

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
      html, body { width: ${thermal ? "80mm" : "auto"} !important; margin: 0 !important; padding: 0 !important; }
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

/** Convert PNG data URL to ESC/POS raster (GS v 0) for Bluetooth thermal printers. */
export async function pngDataUrlToEscPosRaster(
  dataUrl: string,
  paperWidthMm: 58 | 80
): Promise<Uint8Array> {
  const targetWidthPx = paperWidthMm === 58 ? 384 : 576;
  const img = await loadImage(dataUrl);

  const scale = targetWidthPx / img.width;
  const targetHeightPx = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidthPx;
  canvas.height = targetHeightPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetWidthPx, targetHeightPx);
  ctx.drawImage(img, 0, 0, targetWidthPx, targetHeightPx);

  const { data, width, height } = ctx.getImageData(0, 0, targetWidthPx, targetHeightPx);
  const bytesPerRow = Math.ceil(width / 8);
  const raster = new Uint8Array(bytesPerRow * height);

  for (let y = 0; y < height; y++) {
    for (let xByte = 0; xByte < bytesPerRow; xByte++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = xByte * 8 + bit;
        if (x >= width) continue;
        const i = (y * width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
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
