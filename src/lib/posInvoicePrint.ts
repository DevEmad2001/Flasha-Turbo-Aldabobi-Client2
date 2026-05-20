import type { Sale } from "@/api/sales";
import { formatMoneyJod, formatPaymentBreakdownDisplay, payMethodLabelAr, payMethodLabelEn } from "@/lib/splitPaymentDisplay";

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** فاتورة بسيطة بعد البيع من نقطة البيع (تفتح للطباعة) */
export function printPosSaleReceipt(data: Sale, language: "ar" | "en"): void {
  const id = String(data.id ?? "");
  const products = data.products ?? [];
  const total = Number(data.total) || 0;
  const pm = String(data.paymentMethod || "");
  const lines = data.paymentLines;
  const paid = Number(data.paidAmount) || 0;
  const isRTL = language === "ar";
  const currency = language === "ar" ? "د.أ" : "JOD";

  const title = language === "ar" ? `فاتورة ${id}` : `Invoice ${id}`;
  const productsTitle = language === "ar" ? "المنتجات" : "Items";
  const totalLabel = language === "ar" ? "الإجمالي" : "Total";
  const payTitle = language === "ar" ? "طريقة الدفع" : "Payment";
  const thanks = language === "ar" ? "شكراً لتعاملكم معنا" : "Thank you";

  let payDetail = "";
  if (pm === "split" && Array.isArray(lines) && lines.length > 0) {
    const breakdown = formatPaymentBreakdownDisplay(lines, language);
    const sub =
      language === "ar"
        ? `مقسّم: ${breakdown}`
        : `Split: ${breakdown}`;
    payDetail = `<p style="margin:8px 0 0;font-size:15px;font-weight:600;">${escHtml(sub)}</p>`;
  } else {
    const label = language === "ar" ? payMethodLabelAr(pm) : payMethodLabelEn(pm);
    const sub =
      language === "ar"
        ? `${label} — ${formatMoneyJod(paid)} ${currency}`
        : `${label} — ${formatMoneyJod(paid)} ${currency}`;
    payDetail = `<p style="margin:8px 0 0;font-size:15px;">${escHtml(sub)}</p>`;
  }

  const rows = products
    .map((p, idx) => {
      const q = Number(p.quantity) || 0;
      const price = Number(p.price) || 0;
      const lineTotal = formatMoneyJod(q * price);
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #e9ecef;">${idx + 1}</td>
        <td style="padding:10px;border-bottom:1px solid #e9ecef;">${escHtml(String(p.productName || ""))}</td>
        <td style="padding:10px;border-bottom:1px solid #e9ecef;text-align:center;">${q}</td>
        <td style="padding:10px;border-bottom:1px solid #e9ecef;">${formatMoneyJod(price)}</td>
        <td style="padding:10px;border-bottom:1px solid #e9ecef;">${lineTotal}</td>
      </tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html dir="${isRTL ? "rtl" : "ltr"}" lang="${language}">
<head>
  <meta charset="UTF-8" />
  <title>${escHtml(title)}</title>
  <style>
    body { font-family: system-ui, "Segoe UI", Tahoma, Arial, sans-serif; padding: 24px; color: #222; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    .box { max-width: 640px; margin: 0 auto; border: 2px solid #1a1a2e; border-radius: 12px; overflow: hidden; }
    .head { background: #1a1a2e; color: #fff; padding: 16px 20px; text-align: center; }
    .body { padding: 16px 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #1a1a2e; color: #fff; padding: 10px; text-align: ${isRTL ? "right" : "left"}; font-size: 13px; }
    .total { display: flex; justify-content: space-between; margin-top: 16px; padding: 14px; background: #f8f9fa; border-radius: 8px; font-size: 18px; font-weight: 700; }
    .foot { text-align: center; padding: 14px; background: #1a1a2e; color: #fff; font-size: 14px; }
  </style>
</head>
<body>
  <div class="box">
    <div class="head">
      <h1>${escHtml(title)}</h1>
      <div style="opacity:.85;font-size:13px;">FLASHA</div>
    </div>
    <div class="body">
      <h2 style="font-size:16px;margin:0 0 8px;">${escHtml(productsTitle)}</h2>
      <table>
        <thead><tr>
          <th>#</th>
          <th>${language === "ar" ? "المنتج" : "Product"}</th>
          <th>${language === "ar" ? "الكمية" : "Qty"}</th>
          <th>${language === "ar" ? "السعر" : "Price"}</th>
          <th>${language === "ar" ? "الإجمالي" : "Line"}</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="total">
        <span>${escHtml(totalLabel)}</span>
        <span>${formatMoneyJod(total)} ${currency}</span>
      </div>
      <div style="margin-top:16px;padding:12px;border:1px solid #e9ecef;border-radius:8px;background:#fff;">
        <strong>${escHtml(payTitle)}</strong>
        ${payDetail}
      </div>
    </div>
    <div class="foot">${escHtml(thanks)}</div>
  </div>
</body>
</html>`;

  const w = window.open("", "_blank");
  if (w) {
    w.document.write(html);
    w.document.close();
    w.focus();
    // تأخير بسيط حتى يكتمل عرض الصفحة قبل حوار الطباعة (أدق في المتصفحات الحديثة)
    setTimeout(() => {
      try {
        w.focus();
        w.print();
      } catch {
        /* ignore */
      }
    }, 200);
  }
}
