import { toast } from "sonner";
import { formatPaymentBreakdownDisplay, payMethodLabelAr, payMethodLabelEn } from "./splitPaymentDisplay";
import { getDirectPrintSettings } from "./directPrint";
import {
  dataUrlToBlobUrl,
  htmlToPngDataUrl,
  isThermalReceiptHtml,
  validateReceiptPng,
  waitForImageElement,
} from "./printAsImage";

/** Default logo on printed sales invoices and daily receipts (used when no configured logo). */
export const DEFAULT_INVOICE_LOGO_URL = "/logorepictnew.png";

const INVOICE_LOGO_STORAGE_KEY = "invoice_logo_url";

/**
 * Configurable invoice/receipt logo (requirement #15).
 * The value is provided by the server (login/me/app-settings) and cached in localStorage so
 * print templates — which are synchronous — can read it without an async fetch.
 */
export function getInvoiceLogoUrl(): string {
  let path = DEFAULT_INVOICE_LOGO_URL;
  try {
    const v = localStorage.getItem(INVOICE_LOGO_STORAGE_KEY);
    if (v && v.trim()) path = v.trim();
  } catch {
    /* localStorage unavailable */
  }
  if (typeof window !== "undefined" && path && !/^https?:\/\//i.test(path) && !path.startsWith("data:")) {
    try {
      return new URL(path, window.location.origin).href;
    } catch {
      return path;
    }
  }
  return path;
}

/** Persist the configured logo (called after login / settings update). */
export function setInvoiceLogoUrl(url: string | null | undefined): void {
  try {
    if (url && String(url).trim()) {
      localStorage.setItem(INVOICE_LOGO_STORAGE_KEY, String(url).trim());
    }
  } catch {
    /* localStorage unavailable */
  }
}

/** @deprecated Use getInvoiceLogoUrl() so settings-configured logos are honored. */
export const INVOICE_LOGO_URL = DEFAULT_INVOICE_LOGO_URL;

const PRINT_ROOT_ID = "__flasha_print_root__";
const PRINT_STYLE_ID = "__flasha_print_style__";

const PRINT_ONLOAD_SCRIPT = `<script>
(function () {
  function waitImages(cb) {
    var imgs = Array.prototype.slice.call(document.images || []);
    if (!imgs.length) return cb();
    var done = 0;
    function tick() { if (++done >= imgs.length) cb(); }
    imgs.forEach(function (img) {
      if (img.complete) tick();
      else { img.addEventListener("load", tick, { once: true }); img.addEventListener("error", tick, { once: true }); }
    });
  }
  function trigger() {
    waitImages(function () {
      setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 250);
    });
  }
  if (document.readyState === "complete") setTimeout(trigger, 100);
  else window.addEventListener("load", function () { setTimeout(trigger, 100); }, { once: true });
})();
</script>`;

function preparePrintHtml(html: string): string {
  if (html.includes("</body>")) {
    return html.replace("</body>", `${PRINT_ONLOAD_SCRIPT}</body>`);
  }
  return html + PRINT_ONLOAD_SCRIPT;
}

function openPrintBlob(html: string): boolean {
  try {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const w = window.open(url, "_blank");
    if (!w) {
      URL.revokeObjectURL(url);
      return false;
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return true;
  } catch {
    return false;
  }
}

function isMobilePrintDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return navigator.maxTouchPoints > 0 && window.innerWidth < 1024;
}

function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

/** Print PNG receipt on mobile — img via blob URL, never inject data: URL into innerHTML. */
function printPngViaMainWindow(blobUrl: string, thermal: boolean, paperWidthMm: 58 | 80, onDone?: () => void): void {
  try {
    document.getElementById(PRINT_ROOT_ID)?.remove();
    document.getElementById(PRINT_STYLE_ID)?.remove();

    const pageSize = thermal ? `${paperWidthMm}mm auto` : "auto";
    const imgWidth = thermal ? `${paperWidthMm}mm` : "100%";

    const printRoot = document.createElement("div");
    printRoot.id = PRINT_ROOT_ID;

    const title = document.createElement("div");
    title.className = "flasha-print-title";
    title.textContent = "معاينة الفاتورة";

    const toolbar = document.createElement("div");
    toolbar.className = "flasha-print-toolbar";
    const printButton = document.createElement("button");
    printButton.type = "button";
    printButton.textContent = "اطبع الفاتورة";
    printButton.disabled = true;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "إغلاق";
    toolbar.append(printButton, closeButton);

    const img = document.createElement("img");
    img.alt = "receipt";
    img.style.cssText = `display:block;width:${imgWidth};height:auto;`;
    printRoot.appendChild(title);
    printRoot.appendChild(toolbar);
    printRoot.appendChild(img);

    const printStyle = document.createElement("style");
    printStyle.id = PRINT_STYLE_ID;
    printStyle.textContent = `
      @media print {
        @page { margin: 0; size: ${pageSize}; }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          background: #fff !important;
        }
        body > *:not(#${PRINT_ROOT_ID}) {
          display: none !important;
        }
        #${PRINT_ROOT_ID} {
          display: block !important;
          position: absolute !important;
          left: 0 !important;
          top: 0 !important;
          width: ${thermal ? `${paperWidthMm}mm` : "auto"} !important;
        }
        #${PRINT_ROOT_ID} img {
          width: ${imgWidth} !important;
          max-width: 100% !important;
          height: auto !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-toolbar {
          display: none !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-title {
          display: none !important;
        }
      }
      @media screen {
        #${PRINT_ROOT_ID} {
          position: fixed !important;
          inset: 0 !important;
          left: 0 !important;
          top: 0 !important;
          z-index: 2147483647 !important;
          width: 100vw !important;
          height: 100vh !important;
          overflow: auto !important;
          opacity: 1 !important;
          pointer-events: auto !important;
          background: #f3f4f6 !important;
          padding: 12px !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          gap: 12px !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-title {
          width: min(520px, 100%) !important;
          color: #111827 !important;
          font: 700 18px system-ui, "Segoe UI", Tahoma, Arial, sans-serif !important;
          text-align: center !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-toolbar {
          position: sticky !important;
          top: 0 !important;
          z-index: 1 !important;
          display: flex !important;
          justify-content: center !important;
          gap: 8px !important;
          width: 100% !important;
          padding: 8px !important;
          background: rgba(243, 244, 246, 0.95) !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-toolbar button {
          min-width: 92px !important;
          border: 1px solid #d1d5db !important;
          border-radius: 6px !important;
          background: #111827 !important;
          color: #fff !important;
          font: 600 14px system-ui, sans-serif !important;
          padding: 10px 14px !important;
        }
        #${PRINT_ROOT_ID} .flasha-print-toolbar button + button {
          background: #fff !important;
          color: #111827 !important;
        }
        #${PRINT_ROOT_ID} img {
          background: #fff !important;
          width: ${imgWidth} !important;
          max-width: calc(100vw - 24px) !important;
          height: auto !important;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16) !important;
        }
      }
    `;

    document.head.appendChild(printStyle);
    document.body.appendChild(printRoot);

    const cleanup = () => {
      try {
        printStyle.remove();
        printRoot.remove();
        onDone?.();
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("afterprint", () => {
      printButton.disabled = false;
    });
    printButton.addEventListener("click", () => {
      printButton.disabled = true;
      window.focus();
      window.print();
      setTimeout(() => {
        printButton.disabled = false;
      }, 1000);
    });
    closeButton.addEventListener("click", cleanup);

    img.src = blobUrl;
    void waitForImageElement(img)
      .then(() => {
        printButton.disabled = false;
      })
      .catch(() => cleanup());
  } catch {
    onDone?.();
  }
}

/** Desktop: separate print tab. Mobile thermal: BLE only (system print sends garbled text). */
async function printPngReceipt(pngDataUrl: string, thermal: boolean, paperWidthMm: 58 | 80): Promise<void> {
  await validateReceiptPng(pngDataUrl);
  const blobUrl = dataUrlToBlobUrl(pngDataUrl);
  const revokeLater = () => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      /* ignore */
    }
  };
  setTimeout(revokeLater, 120_000);

  printPngViaMainWindow(blobUrl, thermal, paperWidthMm, revokeLater);
}

/** Opens print — renders receipt as PNG first (Arabic-safe), then print dialog or BLE raster. */
export function openPrintDocument(html: string): void {
  const toastId = toast.loading("جاري تحضير الفاتورة للطباعة...");
  void openPrintDocumentAsImage(html)
    .then(() => {
      toast.dismiss(toastId);
    })
    .catch((err) => {
      toast.dismiss(toastId);
      console.error("Image print failed:", err);
      toast.error("تعذّر تحضير الفاتورة للطباعة", {
        description:
          "استخدم Chrome وفَعّل الطباعة المباشرة بالبلوتوث من الإعدادات، ثم أعد المحاولة.",
        duration: 8000,
      });
    });
}

async function openPrintDocumentAsImage(html: string): Promise<void> {
  const thermal = isThermalReceiptHtml(html);
  const directPrintSettings = getDirectPrintSettings();
  const paperWidthMm = directPrintSettings.paperWidthMm;
  const pngDataUrl = await htmlToPngDataUrl(html, thermal ? paperWidthMm : 80);
  await validateReceiptPng(pngDataUrl);

  await printPngReceipt(pngDataUrl, thermal, paperWidthMm);
}

const formatMoney = (n: number) => Math.round(n * 100) / 100;

const invoiceEsc = (s: string) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

interface SaleForPrint {
  id?: string;
  customer?: { name?: string; phone?: string };
  date?: string;
  paymentType?: string;
  discount?: number;
  discount_percentage?: number;
  discount_amount?: number;
  final_total?: number;
  total?: number;
  paidAmount?: number;
  remainingAmount?: number;
  dueDate?: string;
  lastPaymentDate?: string;
  reissuedFromInvoiceId?: string;
  reissueSourceReturnId?: string;
  notes?: string;
  items?: Array<{
    quantity: number;
    sellingPrice: number;
    productName: string;
  }>;
  payments?: Array<{
    date: string;
    amount: number;
    payMethod?: string | null;
    dueAfterPayment?: string | null;
  }>;
}

export function mapApiSaleToPrint(sale: Record<string, unknown>): SaleForPrint {
  const products = (sale.products as Array<Record<string, unknown>>) || [];
  return {
    id: String(sale.id ?? ""),
    customer: { name: String(sale.customerName ?? "عميل نقدي"), phone: "" },
    date: String(sale.createdAt ?? ""),
    paymentType: String(sale.paymentMethod ?? ""),
    discount: Number(sale.discount) || 0,
    discount_percentage: Number(sale.discount_percentage) || 0,
    discount_amount: Number(sale.discount_amount) || 0,
    final_total: Number(sale.final_total) || Number(sale.total) || 0,
    total: Number(sale.total) || 0,
    paidAmount: Number(sale.paidAmount) || 0,
    remainingAmount: Number(sale.remainingAmount) || 0,
    notes: sale.notes != null ? String(sale.notes) : undefined,
    items: products.map((p) => ({
      quantity: Number(p.quantity) || 0,
      sellingPrice: Number(p.price) || 0,
      productName: String(p.productName ?? p.name ?? ""),
    })),
  };
}

/** Unified sale invoice print — PNG image path for all screens (POS, Sales, Customers, daily summary). */
export function printApiSaleInvoice(
  sale: Record<string, unknown>,
  options?: {
    employeeName?: string;
    paymentTypeLabel?: string;
    language?: "ar" | "en";
    notes?: string;
  }
): void {
  const lang = options?.language ?? "ar";
  const data = mapApiSaleToPrint(sale);

  if (options?.paymentTypeLabel) {
    data.paymentType = options.paymentTypeLabel;
  } else {
    const raw = String(sale.paymentMethod ?? data.paymentType ?? "").trim();
    if (/^[a-z_]+$/i.test(raw)) {
      data.paymentType = lang === "ar" ? payMethodLabelAr(raw) : payMethodLabelEn(raw);
    }
  }

  if (options?.notes?.trim()) data.notes = options.notes.trim();
  else if (sale.notes != null && String(sale.notes).trim()) data.notes = String(sale.notes).trim();

  const employeeName =
    options?.employeeName ??
    String(sale.employeeName ?? "");

  printSaleInvoice(data, employeeName || undefined);
}

export function printDailySalesReport(
  sales: Array<Record<string, unknown>>,
  date: string,
  summary?: { grossSales?: number; netSales?: number; invoiceCount?: number }
) {
  const rows = sales.flatMap((sale) => {
    const items = (sale.products as Array<Record<string, unknown>>) || [];
    if (items.length === 0) {
      return [{
        invoiceId: String(sale.id ?? ""),
        customer: String(sale.customerName ?? "—"),
        product: "—",
        qty: 0,
        price: 0,
        lineTotal: Number(sale.total) || 0,
      }];
    }
    return items.map((p) => ({
      invoiceId: String(sale.id ?? ""),
      customer: String(sale.customerName ?? "—"),
      product: String(p.productName ?? ""),
      qty: Number(p.quantity) || 0,
      price: Number(p.price) || 0,
      lineTotal: (Number(p.quantity) || 0) * (Number(p.price) || 0),
    }));
  });

  const gross = summary?.grossSales ?? sales.reduce((s, x) => s + (Number(x.total) || 0), 0);
  const net = summary?.netSales ?? gross;
  const count = summary?.invoiceCount ?? sales.length;

  const printContent = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head><meta charset="UTF-8"><title>ملخص مبيعات ${date}</title>
<style>
  @page { margin: 0; size: 80mm auto; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
    font-size: 9px; line-height: 1.35;
    padding: 8px 4px; width: 80mm; margin: 0 auto;
    background: #fff; color: #000;
  }
  @media print { @page { margin: 0; size: 80mm auto; } body { padding: 4px; width: 80mm; } }
  h1 { text-align: center; font-size: 12px; margin-bottom: 4px; font-weight: 700; }
  .meta { text-align: center; color: #555; margin-bottom: 8px; font-size: 9px; }
  table { width: 100%; border-collapse: collapse; font-size: 8px; }
  th, td { border: 1px solid #ccc; padding: 2px 3px; text-align: right; word-break: break-word; }
  th { background: #f3f4f6; font-weight: 600; }
  .totals { margin-top: 8px; font-weight: 700; font-size: 10px; text-align: center; }
</style></head>
<body>
  <h1>FLASHA — ملخص مبيعات اليوم</h1>
  <p class="meta">التاريخ: ${invoiceEsc(date)} — عدد الفواتير: ${count}</p>
  <table>
    <thead><tr><th>فاتورة</th><th>العميل</th><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
    <tbody>
      ${rows.map((r) => `<tr><td>${invoiceEsc(r.invoiceId)}</td><td>${invoiceEsc(r.customer)}</td><td>${invoiceEsc(r.product)}</td><td>${r.qty}</td><td>${r.price}</td><td>${formatMoney(r.lineTotal)}</td></tr>`).join("")}
    </tbody>
  </table>
  <p class="totals">إجمالي المبيعات: ${formatMoney(gross)} — الصافي: ${formatMoney(net)}</p>
</body></html>`;

  openPrintDocument(printContent);
}

export function printDailySalesReceipt(
  date: string,
  summary: {
    cash: number;
    credit: number;
    wallet: number;
    split?: number;
    netSales: number;
    invoiceCount: number;
    suspendedCount?: number;
  }
) {
  const logoUrl = getInvoiceLogoUrl();
  const printContent = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>ملخص مبيعات ${invoiceEsc(date)}</title>
  <style>
    @page { margin: 0; size: 80mm auto; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
      background: #fff;
      color: #000;
      font-size: 11px;
      line-height: 1.4;
      padding: 8px 0;
      width: 80mm;
      margin: 0 auto;
    }
    @media print {
      @page { margin: 0; size: 80mm auto; }
      body { padding: 0; width: 80mm; }
    }
    .receipt { padding: 4px 8px; }
    .receipt-header { text-align: center; padding-bottom: 6px; }
    .receipt-logo-img { max-height: 52px; max-width: 100%; width: auto; height: auto; display: block; margin: 0 auto 4px; object-fit: contain; }
    .receipt-company { font-size: 10px; color: #555; margin-top: 2px; }
    .dash-divider { border: none; border-top: 1px dashed #000; margin: 6px 0; }
    .receipt-title { text-align: center; font-weight: 700; font-size: 13px; padding: 4px 0; }
    .meta { text-align: center; font-size: 10px; color: #555; margin-bottom: 4px; }
    .summary { margin-top: 4px; }
    .srow {
      display: flex; justify-content: space-between;
      padding: 3px 0; font-size: 11px;
    }
    .srow.net {
      font-size: 14px; font-weight: 800; padding: 6px 0;
      margin-top: 4px;
      border-top: 2px solid #000;
      border-bottom: 2px solid #000;
    }
    .receipt-footer { text-align: center; padding-top: 8px; font-size: 10px; color: #555; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="receipt-header">
      <img class="receipt-logo-img" src="${logoUrl}" alt="FLASHA" />
      <div class="receipt-company">Turbo ERP System</div>
    </div>
    <hr class="dash-divider" />
    <div class="receipt-title">ملخص مبيعات اليوم</div>
    <p class="meta">التاريخ: ${invoiceEsc(date)}</p>
    <hr class="dash-divider" />
    <div class="summary">
      <div class="srow"><span>عدد الفواتير</span><span>${summary.invoiceCount}</span></div>
      ${summary.suspendedCount != null && summary.suspendedCount > 0 ? `<div class="srow"><span>فواتير معلقة</span><span>${summary.suspendedCount}</span></div>` : ""}
      <div class="srow"><span>كاش / فيزا</span><span>${formatMoney(summary.cash)} د.أ</span></div>
      <div class="srow"><span>ذمة</span><span>${formatMoney(summary.credit)} د.أ</span></div>
      <div class="srow"><span>محفظة</span><span>${formatMoney(summary.wallet)} د.أ</span></div>
      ${summary.split != null && summary.split > 0 ? `<div class="srow"><span>مقسّم</span><span>${formatMoney(summary.split)} د.أ</span></div>` : ""}
      <div class="srow net"><span>صافي المبيعات</span><span>${formatMoney(summary.netSales)} د.أ</span></div>
    </div>
    <hr class="dash-divider" />
    <div class="receipt-footer">FLASHA — ملخص يومي</div>
  </div>
</body>
</html>`;

  openPrintDocument(printContent);
}

export function printSaleInvoice(sale: SaleForPrint, employeeName?: string) {
  const invoiceDiscount = Number(sale.discount_amount ?? sale.discount) || 0;
  const discountPct = Number(sale.discount_percentage) || 0;
  const subtotalBeforeDiscount = (sale.items || []).reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.sellingPrice) || 0),
    0
  );

  const logoUrl = getInvoiceLogoUrl();
  const itemCount = (sale.items || []).length;
  const compact = itemCount > 40;
  const printContent = `
    <!DOCTYPE html>
    <html dir="rtl" lang="ar">
    <head>
      <meta charset="UTF-8">
      <title>فاتورة ${sale.id}</title>
      <style>
        @page { margin: 0; size: 80mm auto; }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
          font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
          background: #fff;
          color: #000;
          font-size: 11px;
          line-height: 1.4;
          padding: 8px 0;
          width: 80mm;
          margin: 0 auto;
        }
        @media print {
          @page { margin: 0; size: 80mm auto; }
          body { padding: 0; width: 80mm; }
        }
        .receipt { padding: 4px 8px; }
        .receipt-header { text-align: center; padding-bottom: 6px; }
        .receipt-logo-img { max-height: 52px; max-width: 100%; width: auto; height: auto; display: block; margin: 0 auto 4px; object-fit: contain; }
        .receipt-company { font-size: 10px; color: #555; margin-top: 2px; }
        .dash-divider { border: none; border-top: 1px dashed #000; margin: 6px 0; }
        .invoice-type { text-align: center; font-weight: 700; font-size: 13px; padding: 4px 0; }
        .info-table { width: 100%; border-collapse: collapse; font-size: 10px; }
        .info-table td { padding: 1px 0; vertical-align: top; }
        .info-label { color: #555; white-space: nowrap; padding-inline-end: 8px; }
        .info-value { font-weight: 500; }
        .items-table { width: 100%; border-collapse: collapse; margin: 2px 0; }
        .items-table th {
          font-size: 10px; font-weight: 600; padding: 4px 2px;
          border-bottom: 1px solid #000; white-space: nowrap;
        }
        .items-table td { padding: 3px 2px; border-bottom: 1px dotted #ccc; vertical-align: top; }
        .items-table tr:last-child td { border-bottom: none; }
        .iqty { width: 10%; text-align: center; white-space: nowrap; }
        .iname { width: 45%; text-align: start; word-break: break-word; }
        .iprice { width: 22%; text-align: right; white-space: nowrap; }
        .itotal { width: 23%; text-align: right; white-space: nowrap; font-weight: 500; }
        .summary { margin-top: 4px; }
        .srow {
          display: flex; justify-content: space-between;
          padding: 2px 0; font-size: 11px;
        }
        .srow.gtotal {
          font-size: 15px; font-weight: 800; padding: 6px 0;
          margin-top: 4px;
          border-top: 2px solid #000;
          border-bottom: 2px solid #000;
        }
        .srow.pay {
          margin-top: 6px; padding-top: 4px;
          border-top: 1px dashed #000; font-weight: 600;
        }
        .srow.remaining { color: #d97706; font-weight: 600; }
        .reissue-banner {
          text-align: center; font-size: 10px; font-weight: 600;
          padding: 4px 0; color: #555;
        }
        .reissue-banner small { display: block; font-weight: 400; font-size: 9px; }
        .payments-table { width: 100%; border-collapse: collapse; margin: 2px 0; font-size: 9px; }
        .payments-table th { font-weight: 600; padding: 3px 2px; border-bottom: 1px solid #000; text-align: start; }
        .payments-table td { padding: 2px; border-bottom: 1px dotted #ccc; }
        .receipt-footer { text-align: center; padding-top: 8px; font-size: 10px; color: #555; }
        .receipt-footer .copy { font-size: 9px; color: #999; margin-top: 4px; }
        body.compact-receipt { font-size: 9px; line-height: 1.25; }
        body.compact-receipt .items-table th,
        body.compact-receipt .items-table td { padding: 1px 2px; font-size: 8px; }
        body.compact-receipt .info-table { font-size: 8px; }
        body.compact-receipt .srow { font-size: 9px; padding: 1px 0; }
        body.compact-receipt .srow.gtotal { font-size: 12px; }
        body.compact-receipt .receipt-logo-img { max-height: 40px; }
        @media print { body { padding: 0; } }
      </style>
    </head>
    <body class="${compact ? "compact-receipt" : ""}">
      <div class="receipt">
        <div class="receipt-header">
          <img class="receipt-logo-img" src="${logoUrl}" alt="FLASHA" />
          <div class="receipt-company">Turbo ERP System</div>
        </div>
        <hr class="dash-divider" />
        <div class="invoice-type">فاتورة مبيعات</div>
        <hr class="dash-divider" />
        <table class="info-table">
          <tr>
            <td class="info-label">رقم الفاتورة</td>
            <td class="info-value">${sale.id}</td>
          </tr>
          <tr>
            <td class="info-label">العميل</td>
            <td class="info-value">${invoiceEsc(sale.customer?.name || "")}${sale.customer?.phone ? ` (${invoiceEsc(sale.customer.phone)})` : ""}</td>
          </tr>
          ${employeeName ? `<tr>
            <td class="info-label">المندوب</td>
            <td class="info-value">${invoiceEsc(employeeName)}</td>
          </tr>` : ""}
          <tr>
            <td class="info-label">التاريخ</td>
            <td class="info-value">${sale.date || ""}</td>
          </tr>
          <tr>
            <td class="info-label">طريقة الدفع</td>
            <td class="info-value">${sale.paymentType || ""}</td>
          </tr>
        </table>
        ${sale.notes ? `
        <hr class="dash-divider" />
        <div style="font-size:10px;padding:2px 0;">
          <div style="font-weight:600;margin-bottom:2px;">ملاحظات</div>
          <div>${invoiceEsc(sale.notes)}</div>
        </div>
        ` : ""}
        ${sale.reissueSourceReturnId || sale.reissuedFromInvoiceId ? `
        <div class="reissue-banner">
          تقيد من أصل مرتجع
          <small>مرتجع #${sale.reissueSourceReturnId ?? "—"}${sale.reissuedFromInvoiceId ? ` · الفاتورة الأصلية الملغاة #${sale.reissuedFromInvoiceId}` : ""}</small>
        </div>
        ` : ""}
        <hr class="dash-divider" />
        <table class="items-table">
          <thead>
            <tr>
              <th class="iqty">ع</th>
              <th class="iname">الصنف</th>
              <th class="iprice">السعر</th>
              <th class="itotal">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            ${(sale.items || []).map((item) => {
              const qty = Number(item.quantity) || 0;
              const unit = Number(item.sellingPrice) || 0;
              const lineTotal = qty * unit;
              return `
              <tr>
                <td class="iqty">${qty}</td>
                <td class="iname">${invoiceEsc(item.productName)}</td>
                <td class="iprice">${formatMoney(unit)}</td>
                <td class="itotal">${formatMoney(lineTotal)}</td>
              </tr>
            `;
            }).join("")}
          </tbody>
        </table>
        <hr class="dash-divider" />
        <div class="summary">
          <div class="srow">
            <span>المجموع الفرعي</span>
            <span>${formatMoney(subtotalBeforeDiscount)}</span>
          </div>
          ${invoiceDiscount > 0 || discountPct > 0 ? `<div class="srow">
            <span>الخصم</span>
            <span>${discountPct > 0 ? `${formatMoney(discountPct)}%` : ""}${discountPct > 0 && invoiceDiscount > 0 ? " — " : ""}${invoiceDiscount > 0 ? `${formatMoney(invoiceDiscount)} د.أ` : ""}</span>
          </div>` : ""}
          <div class="srow gtotal">
            <span>الإجمالي</span>
            <span>${sale.final_total ?? sale.total}</span>
          </div>
          ${(sale.paidAmount ?? 0) > 0 ? `<div class="srow">
            <span>المدفوع</span>
            <span>${sale.paidAmount}</span>
          </div>` : ""}
          ${(sale.remainingAmount ?? 0) > 0 ? `<div class="srow remaining">
            <span>المتبقي</span>
            <span>${sale.remainingAmount}</span>
          </div>` : ""}
          ${sale.dueDate && (sale.paymentType === "تقسيط ذمة" || (sale.remainingAmount ?? 0) > 0) ? `<div class="srow">
            <span>تاريخ الاستحقاق</span>
            <span>${String(sale.dueDate).slice(0, 10)}</span>
          </div>` : ""}
          ${sale.paymentType === "مقسّم" && sale.payments?.length ? `<div class="srow pay">
            <span>تفاصيل المقسّم</span>
            <span>${formatPaymentBreakdownDisplay(sale.payments, "ar")}</span>
          </div>` : ""}
        </div>
        ${(sale.payments && sale.payments.length > 0) ? `
        <hr class="dash-divider" />
        <div style="font-size:10px;font-weight:600;margin-bottom:2px;">سجل التسديدات</div>
        <table class="payments-table">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>المبلغ</th>
              <th>طريقة السداد</th>
              <th>استحقاق بعد الدفع</th>
            </tr>
          </thead>
          <tbody>
            ${sale.payments.map((p) => `
              <tr>
                <td>${String(p.date).replace('T', ' ').slice(0, 16)}</td>
                <td>${p.amount}</td>
                <td>${p.payMethod ? payMethodLabelAr(p.payMethod) : "—"}</td>
                <td>${p.dueAfterPayment ? String(p.dueAfterPayment).slice(0, 10) : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        ` : ''}
        <hr class="dash-divider" />
        <div class="receipt-footer">
          <div>شكراً لتعاملكم معنا</div>
          <div class="copy">فاتورة غير معتمدة</div>
        </div>
      </div>
    </body>
    </html>
  `;

  openPrintDocument(printContent);
}

export interface CustomerStatementForPrint {
  customer: { name?: string | null; phone?: string | null; shopName?: string | null };
  dateFrom?: string | null;
  dateTo?: string | null;
  openingBalance: number;
  closingBalance: number;
  totals: { debit: number; credit: number };
  transactions: Array<{
    date: string;
    type: string;
    invoiceId?: string;
    description: string;
    debit: number;
    credit: number;
    balance: number;
  }>;
}

/** Thermal receipt — كشف حساب العميل */
export function printCustomerStatement(statement: CustomerStatementForPrint): void {
  const logoUrl = getInvoiceLogoUrl();
  const customer = statement.customer;
  const rangeLabel =
    statement.dateFrom || statement.dateTo
      ? `${statement.dateFrom || "—"} → ${statement.dateTo || "—"}`
      : "كل الفترة";

  const rows = statement.transactions
    .map((trx) => {
      const dateStr = trx.date ? String(trx.date).slice(0, 10) : "—";
      const debit = trx.debit ? formatMoney(trx.debit) : "";
      const credit = trx.credit ? formatMoney(trx.credit) : "";
      return `<tr>
        <td class="cdate">${invoiceEsc(dateStr)}</td>
        <td class="cdesc">${invoiceEsc(trx.description)}</td>
        <td class="camt dr">${debit}</td>
        <td class="camt cr">${credit}</td>
        <td class="camt bal">${formatMoney(trx.balance)}</td>
      </tr>`;
    })
    .join("");

  const printContent = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="UTF-8">
  <title>كشف حساب ${invoiceEsc(customer.name || "")}</title>
  <style>
    @page { margin: 0; size: 80mm auto; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: "Tajawal", system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
      background: #fff; color: #000;
      font-size: 10px; line-height: 1.35;
      padding: 8px 0; width: 80mm; margin: 0 auto;
    }
    @media print {
      @page { margin: 0; size: 80mm auto; }
      body { padding: 0; width: 80mm; }
    }
    .receipt { padding: 4px 8px; }
    .receipt-header { text-align: center; padding-bottom: 6px; }
    .receipt-logo-img { max-height: 48px; max-width: 100%; display: block; margin: 0 auto 4px; object-fit: contain; }
    .receipt-company { font-size: 9px; color: #555; }
    .dash-divider { border: none; border-top: 1px dashed #000; margin: 6px 0; }
    .receipt-title { text-align: center; font-weight: 700; font-size: 12px; padding: 4px 0; }
    .meta { font-size: 9px; margin: 2px 0; }
    .meta strong { font-weight: 600; }
    .summary { margin: 4px 0; }
    .srow { display: flex; justify-content: space-between; padding: 2px 0; font-size: 10px; }
    .srow.total { font-weight: 800; font-size: 12px; border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 5px 0; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 8px; margin-top: 4px; }
    th { font-weight: 600; padding: 3px 1px; border-bottom: 1px solid #000; text-align: start; }
    td { padding: 2px 1px; border-bottom: 1px dotted #ccc; vertical-align: top; }
    .cdate { white-space: nowrap; width: 18%; }
    .cdesc { width: 32%; word-break: break-word; }
    .camt { text-align: left; white-space: nowrap; width: 16%; }
    .dr { color: #b91c1c; }
    .cr { color: #15803d; }
    .bal { font-weight: 600; }
    .receipt-footer { text-align: center; padding-top: 8px; font-size: 9px; color: #555; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="receipt-header">
      <img class="receipt-logo-img" src="${logoUrl}" alt="FLASHA" />
      <div class="receipt-company">Turbo ERP System</div>
    </div>
    <hr class="dash-divider" />
    <div class="receipt-title">كشف حساب عميل</div>
    <hr class="dash-divider" />
    <div class="meta"><strong>العميل:</strong> ${invoiceEsc(customer.name || "—")}</div>
    ${customer.phone ? `<div class="meta"><strong>الهاتف:</strong> ${invoiceEsc(customer.phone)}</div>` : ""}
    ${customer.shopName ? `<div class="meta"><strong>المحل:</strong> ${invoiceEsc(customer.shopName)}</div>` : ""}
    <div class="meta"><strong>الفترة:</strong> ${invoiceEsc(rangeLabel)}</div>
    <hr class="dash-divider" />
    <div class="summary">
      <div class="srow"><span>رصيد افتتاحي</span><span>${formatMoney(statement.openingBalance)}</span></div>
      <div class="srow"><span>إجمالي مدين</span><span>${formatMoney(statement.totals.debit)}</span></div>
      <div class="srow"><span>إجمالي دائن</span><span>${formatMoney(statement.totals.credit)}</span></div>
      <div class="srow total"><span>الرصيد المستحق</span><span>${formatMoney(statement.closingBalance)} د.أ</span></div>
    </div>
    ${statement.transactions.length > 0 ? `
    <hr class="dash-divider" />
    <table>
      <thead>
        <tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    ` : `<p class="meta" style="text-align:center;margin-top:8px;">لا توجد حركات في هذه الفترة</p>`}
    <hr class="dash-divider" />
    <div class="receipt-footer">FLASHA — كشف حساب</div>
  </div>
</body>
</html>`;

  openPrintDocument(printContent);
}
