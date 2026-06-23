import type { Sale } from "@/api/sales";
import { getInvoiceLogoUrl, openPrintDocument } from "@/lib/printSaleInvoice";
import { formatMoneyJod, formatPaymentBreakdownDisplay, payMethodLabelAr, payMethodLabelEn } from "@/lib/splitPaymentDisplay";

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Thermal receipt after POS sale (opens print dialog) */
export function printPosSaleReceipt(data: Sale, language: "ar" | "en"): void {
  const id = String(data.id ?? "");
  const products = data.products ?? [];
  const total = Number(data.total) || 0;
  const pm = String(data.paymentMethod || "");
  const lines = data.paymentLines;
  const paid = Number(data.paidAmount) || 0;
  const isRTL = language === "ar";
  const currency = language === "ar" ? "د.أ" : "JOD";
  const cashierName = data.employeeName || (language === "ar" ? "—" : "—");
  const customerName = data.customerName || (language === "ar" ? "—" : "—");
  const createdAt = data.createdAt || "";
  const notes = (data as { notes?: string }).notes?.trim() || "";

  const title = language === "ar" ? `فاتورة ${id}` : `Invoice ${id}`;
  const thanks = language === "ar" ? "شكراً لتعاملكم معنا" : "Thank you for your business";

  const subtotal = products.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.price) || 0), 0);
  const discountAmount = Number(data.discount_amount ?? data.discount) || (total < subtotal ? Math.round((subtotal - total) * 100) / 100 : 0);
  const discountPct = Number(data.discount_percentage) || (subtotal > 0 && discountAmount > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : 0);

  let payDetail = "";
  if (pm === "split" && Array.isArray(lines) && lines.length > 0) {
    const breakdown = formatPaymentBreakdownDisplay(lines, language);
    const sub = language === "ar" ? `مقسّم: ${breakdown}` : `Split: ${breakdown}`;
    payDetail = `<div class="receipt-line">${escHtml(sub)}</div>`;
  } else {
    const label = language === "ar" ? payMethodLabelAr(pm) : payMethodLabelEn(pm);
    const sub = `${label} — ${formatMoneyJod(paid)} ${currency}`;
    payDetail = `<div class="receipt-line">${escHtml(sub)}</div>`;
  }

  const rows = products
    .map((p) => {
      const q = Number(p.quantity) || 0;
      const price = Number(p.price) || 0;
      const lineTotal = q * price;
      const name = escHtml(String(p.productName || ""));
      return `<tr>
        <td class="col-qty">${q}</td>
        <td class="col-name">${name}</td>
        <td class="col-price">${formatMoneyJod(price)}</td>
        <td class="col-total">${formatMoneyJod(lineTotal)}</td>
      </tr>`;
    })
    .join("");

  const fmtDate = createdAt ? new Date(createdAt).toLocaleString(language === "ar" ? "ar-EG" : "en-US", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }) : (language === "ar" ? "—" : "—");

  const invoiceTypeLabel = language === "ar" ? "فاتورة مبيعات" : "SALES INVOICE";
  const logoUrl = getInvoiceLogoUrl();

  const html = `<!DOCTYPE html>
<html dir="${isRTL ? "rtl" : "ltr"}" lang="${language}">
<head>
  <meta charset="UTF-8" />
  <title>${escHtml(title)}</title>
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

    /* Logo & header */
    .receipt-header { text-align: center; padding-bottom: 6px; }
    .receipt-logo-img { max-height: 52px; max-width: 100%; width: auto; height: auto; display: block; margin: 0 auto 4px; object-fit: contain; }
    .receipt-company { font-size: 10px; color: #555; margin-top: 2px; }
    .receipt-divider { border: none; border-top: 1px dashed #000; margin: 6px 0; }

    /* Invoice type */
    .invoice-type { text-align: center; font-weight: 700; font-size: 13px; padding: 4px 0; }

    /* Info rows */
    .info-table { width: 100%; border-collapse: collapse; font-size: 10px; }
    .info-table td { padding: 1px 0; vertical-align: top; }
    .info-label { color: #555; white-space: nowrap; }
    .info-value { font-weight: 500; }
    .info-table tr:last-child td { padding-bottom: 0; }

    /* Items table */
    .items-table { width: 100%; border-collapse: collapse; margin: 2px 0; }
    .items-table th {
      font-size: 10px;
      font-weight: 600;
      padding: 4px 2px;
      border-bottom: 1px solid #000;
      white-space: nowrap;
    }
    .items-table td { padding: 3px 2px; border-bottom: 1px dotted #ccc; vertical-align: top; }
    .items-table tr:last-child td { border-bottom: none; }
    .col-qty { width: 10%; text-align: center; white-space: nowrap; }
    .col-name { width: 45%; text-align: start; word-break: break-word; }
    .col-price { width: 22%; text-align: right; white-space: nowrap; }
    .col-total { width: 23%; text-align: right; white-space: nowrap; font-weight: 500; }

    /* Summary */
    .summary { margin-top: 4px; }
    .summary-row {
      display: flex;
      justify-content: space-between;
      padding: 2px 0;
      font-size: 11px;
    }
    .summary-row.total {
      font-size: 15px;
      font-weight: 800;
      padding: 6px 0;
      margin-top: 4px;
      border-top: 2px solid #000;
      border-bottom: 2px solid #000;
    }
    .summary-row.pay {
      margin-top: 6px;
      padding-top: 4px;
      border-top: 1px dashed #000;
      font-weight: 600;
    }

    /* Footer */
    .receipt-footer { text-align: center; padding-top: 8px; font-size: 10px; color: #555; }

    /* Numpad-like compact layout */
    .receipt-line { font-size: 11px; }

    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="receipt-header">
      <img class="receipt-logo-img" src="${logoUrl}" alt="FLASHA" />
      <div class="receipt-company">Turbo ERP System</div>
    </div>

    <hr class="receipt-divider" />

    <div class="invoice-type">${escHtml(invoiceTypeLabel)}</div>

    <hr class="receipt-divider" />

    <table class="info-table">
      <tr>
        <td class="info-label">${language === "ar" ? "رقم الفاتورة" : "Invoice #"}</td>
        <td class="info-value">${escHtml(id)}</td>
      </tr>
      ${customerName !== "—" && customerName ? `<tr>
        <td class="info-label">${language === "ar" ? "العميل" : "Customer"}</td>
        <td class="info-value">${escHtml(customerName)}</td>
      </tr>` : ""}
      ${cashierName !== "—" && cashierName ? `<tr>
        <td class="info-label">${language === "ar" ? "المندوب" : "Sales rep"}</td>
        <td class="info-value">${escHtml(cashierName)}</td>
      </tr>` : ""}
      <tr>
        <td class="info-label">${language === "ar" ? "التاريخ" : "Date"}</td>
        <td class="info-value">${escHtml(fmtDate)}</td>
      </tr>
    </table>

    ${notes ? `<hr class="receipt-divider" />
    <div style="font-size:10px;padding:2px 0;">
      <div style="font-weight:600;margin-bottom:2px;">${language === "ar" ? "ملاحظات" : "Notes"}</div>
      <div>${escHtml(notes)}</div>
    </div>` : ""}

    <hr class="receipt-divider" />

    <table class="items-table">
      <thead>
        <tr>
          <th class="col-qty">${language === "ar" ? "ع" : "Qty"}</th>
          <th class="col-name">${language === "ar" ? "الصنف" : "Item"}</th>
          <th class="col-price">${language === "ar" ? "السعر" : "Price"}</th>
          <th class="col-total">${language === "ar" ? "الإجمالي" : "Total"}</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <hr class="receipt-divider" />

    <div class="summary">
      <div class="summary-row">
        <span>${language === "ar" ? "المجموع الفرعي" : "Subtotal"}</span>
        <span>${formatMoneyJod(subtotal)} ${currency}</span>
      </div>
      ${discountAmount > 0 || discountPct > 0 ? `<div class="summary-row">
        <span>${language === "ar" ? "الخصم" : "Discount"}</span>
        <span>${discountPct > 0 ? `${formatMoneyJod(discountPct)}%` : ""}${discountPct > 0 && discountAmount > 0 ? " — " : ""}${discountAmount > 0 ? `${formatMoneyJod(discountAmount)} ${currency}` : ""}</span>
      </div>` : ""}
      <div class="summary-row total">
        <span>${language === "ar" ? "الإجمالي" : "Grand Total"}</span>
        <span>${formatMoneyJod(total)} ${currency}</span>
      </div>
      <div class="summary-row pay">
        <span>${language === "ar" ? "طريقة الدفع" : "Payment"}</span>
        <span>${payDetail.replace(/<[^>]*>/g, "")}</span>
      </div>
    </div>

    <hr class="receipt-divider" />

    <div class="receipt-footer">
      ${escHtml(thanks)}
    </div>
  </div>
</body>
</html>`;

  openPrintDocument(html);
}
