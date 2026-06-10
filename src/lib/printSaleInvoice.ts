import { formatPaymentBreakdownDisplay, payMethodLabelAr } from "./splitPaymentDisplay";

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
  <script>window.onload=function(){window.print();window.close();}</script>
</body></html>`;

  const printWindow = window.open("", "_blank");
  if (printWindow) {
    printWindow.document.write(printContent);
    printWindow.document.close();
  }
}

export function printSaleInvoice(sale: SaleForPrint, employeeName: string) {
  const invoiceDiscount = Number(sale.discount) || 0;
  const subtotalBeforeDiscount = (sale.items || []).reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.sellingPrice) || 0),
    0
  );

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
          <img class="receipt-logo-img" src="/logonew.png" alt="FLASHA" />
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
          <tr>
            <td class="info-label">الكاشير</td>
            <td class="info-value">${invoiceEsc(employeeName)}</td>
          </tr>
          <tr>
            <td class="info-label">التاريخ</td>
            <td class="info-value">${sale.date || ""}</td>
          </tr>
          <tr>
            <td class="info-label">طريقة الدفع</td>
            <td class="info-value">${sale.paymentType || ""}</td>
          </tr>
        </table>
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
          ${(sale.discount_percentage ?? invoiceDiscount) > 0 ? `<div class="srow">
            <span>الخصم${sale.discount_percentage ? ` (${Number(sale.discount_percentage)}%)` : ""}</span>
            <span>${formatMoney(invoiceDiscount)}</span>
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
      <script>
        window.onload = function() { window.print(); window.close(); };
      </script>
    </body>
    </html>
  `;

  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.write(printContent);
    printWindow.document.close();
  }
}
