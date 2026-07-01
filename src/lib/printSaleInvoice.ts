import { formatPaymentBreakdownDisplay, payMethodLabelAr } from "./splitPaymentDisplay";
import { shouldUseDirectPrint, sendDirectPrintFromHtml, sendDirectPrintFromPng } from "./directPrint";
import {
  buildImagePrintHtml,
  htmlToPngDataUrl,
  isThermalReceiptHtml,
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

function waitForImages(root: ParentNode, cb: () => void): void {
  const imgs = Array.from(root.querySelectorAll("img"));
  if (imgs.length === 0) {
    cb();
    return;
  }
  let done = 0;
  const tick = () => {
    done += 1;
    if (done >= imgs.length) {
      void (async () => {
        for (const img of imgs) {
          try {
            if (img.decode) await img.decode();
          } catch {
            /* ignore decode errors */
          }
        }
        cb();
      })();
    }
  };
  imgs.forEach((img) => {
    if (img.complete) tick();
    else {
      img.addEventListener("load", tick, { once: true });
      img.addEventListener("error", tick, { once: true });
    }
  });
}

/** Print from the main window — required on phones so the system print picker (Bluetooth/USB) appears. */
function printViaMainWindow(html: string): boolean {
  try {
    document.getElementById(PRINT_ROOT_ID)?.remove();
    document.getElementById(PRINT_STYLE_ID)?.remove();

    const { styles, body } = parsePrintHtml(html);
    const printRoot = document.createElement("div");
    printRoot.id = PRINT_ROOT_ID;
    printRoot.setAttribute("aria-hidden", "true");
    printRoot.innerHTML = body;

    const printStyle = document.createElement("style");
    printStyle.id = PRINT_STYLE_ID;
    printStyle.textContent = `
      @media print {
        @page { margin: 0; size: 80mm auto; }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: 80mm !important;
          height: auto !important;
          overflow: visible !important;
          background: #fff !important;
        }
        body > *:not(#${PRINT_ROOT_ID}) {
          display: none !important;
          visibility: hidden !important;
        }
        #${PRINT_ROOT_ID}, #${PRINT_ROOT_ID} * {
          visibility: visible !important;
        }
        #${PRINT_ROOT_ID} {
          display: block !important;
          position: absolute !important;
          left: 0 !important;
          top: 0 !important;
          width: 80mm !important;
          margin: 0 auto !important;
        }
      }
      @media screen {
        #${PRINT_ROOT_ID} {
          position: fixed;
          left: -10000px;
          top: 0;
          width: 80mm;
          opacity: 0;
          pointer-events: none;
        }
      }
      ${styles}
    `;

    document.head.appendChild(printStyle);
    document.body.appendChild(printRoot);

    const cleanup = () => {
      try {
        printStyle.remove();
        printRoot.remove();
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("afterprint", () => setTimeout(cleanup, 500), { once: true });

    waitForImages(printRoot, () => {
      setTimeout(() => {
        window.focus();
        window.print();
      }, 200);
    });
    return true;
  } catch {
    return false;
  }
}

function scheduleIframePrint(win: Window, doc: Document, onFail: () => void): void {
  let started = false;
  const triggerPrint = () => {
    if (started) return;
    started = true;
    waitForImages(doc, () => {
      setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {
          onFail();
        }
      }, 200);
    });
  };

  if (doc.readyState === "complete") {
    setTimeout(triggerPrint, 150);
  } else {
    win.addEventListener("load", () => setTimeout(triggerPrint, 150), { once: true });
  }
}

/** Single print dialog for PNG receipt HTML (no iframe / no duplicate scripts). */
function printImageReceiptOnce(imageHtml: string): void {
  if (printViaMainWindow(imageHtml)) return;
  const prepared = preparePrintHtml(imageHtml);
  if (isIOSDevice() || isMobilePrintDevice()) {
    if (openPrintBlob(prepared)) return;
  }
  openPrintPopup(prepared);
}

/** Opens the print dialog once — hidden off-screen on desktop (no iframe flash). */
function openPrintDocumentInternal(html: string): void {
  // Image receipts and desktop: one print dialog via hidden main-window root.
  if (printViaMainWindow(html)) return;

  const preparedWithScript = preparePrintHtml(html);

  if (isIOSDevice() || isMobilePrintDevice()) {
    if (openPrintBlob(preparedWithScript)) return;
    openPrintPopup(preparedWithScript);
    return;
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.title = "print";
  iframe.style.cssText =
    "position:fixed;left:-10000px;top:0;width:0;height:0;border:0;margin:0;padding:0;opacity:0;pointer-events:none;z-index:-9999;overflow:hidden";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  if (!win) {
    document.body.removeChild(iframe);
    openPrintPopup(preparedWithScript);
    return;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    } catch {
      /* ignore */
    }
  };

  const doc = win.document;
  doc.open();
  doc.write(html);
  doc.close();

  win.onafterprint = () => setTimeout(cleanup, 2000);

  scheduleIframePrint(win, doc, () => {
    cleanup();
    if (!openPrintBlob(preparedWithScript)) openPrintPopup(preparedWithScript);
  });
}

/** Opens print — renders receipt as PNG first (Arabic-safe), then print dialog or BLE raster. */
export function openPrintDocument(html: string): void {
  void openPrintDocumentAsImage(html).catch((err) => {
    console.warn("Image print failed, falling back to HTML:", err);
    openPrintDocumentLegacy(html);
  });
}

function openPrintDocumentLegacy(html: string): void {
  if (shouldUseDirectPrint()) {
    void sendDirectPrintFromHtml(html).catch(() => {
      openPrintDocumentInternal(html);
    });
    return;
  }
  openPrintDocumentInternal(html);
}

async function openPrintDocumentAsImage(html: string): Promise<void> {
  const thermal = isThermalReceiptHtml(html);
  const pngDataUrl = await htmlToPngDataUrl(html);
  const imageHtml = buildImagePrintHtml(pngDataUrl, thermal);

  if (shouldUseDirectPrint()) {
    await sendDirectPrintFromPng(pngDataUrl);
    return;
  }
  printImageReceiptOnce(imageHtml);
}

/** Fallback when iframe/blob printing is blocked — tab stays open until the user closes it. */
function openPrintPopup(html: string): void {
  const prepared = preparePrintHtml(html);
  if (openPrintBlob(prepared)) return;
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.open();
  w.document.write(prepared);
  w.document.close();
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
  body { font-family: Tahoma, Arial, sans-serif; font-size: 12px; padding: 16px; }
  h1 { text-align: center; font-size: 18px; margin-bottom: 4px; }
  .meta { text-align: center; color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: right; }
  th { background: #f3f4f6; }
  .totals { margin-top: 12px; font-weight: bold; }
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
      font-family: system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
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
          font-family: system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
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
        @media print { body { padding: 0; } }
      </style>
    </head>
    <body>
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
      font-family: system-ui, "Segoe UI", Tahoma, Arial, sans-serif;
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
