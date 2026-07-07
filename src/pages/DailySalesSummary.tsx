import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Calendar,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
  RotateCcw,
  BarChart3,
  Printer,
  FileDown,
} from "lucide-react";
import { exportExcelFile, type ExcelSheet } from "@/lib/exportExcel";
import PageWrapper from "@/components/PageWrapper";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getDailySalesSummary, getDailySales } from "@/api/sales";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { printApiSaleInvoice, printDailySalesReport, printDailySalesReceipt } from "@/lib/printSaleInvoice";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const payMethodLabel = (method: string, ar: boolean) => {
  const map: Record<string, [string, string]> = {
    cash: ["نقدي", "Cash"],
    card: ["بطاقة", "Card"],
    credit: ["ذمة", "Credit"],
    installment: ["تقسيط", "Installment"],
    split: ["مقسّم", "Split"],
    unknown: ["غير محدد", "Unknown"],
  };
  const pair = map[method] || [method, method];
  return ar ? pair[0] : pair[1];
};

const paymentTypeBadge = (type: string | undefined) => {
  const colors: Record<string, string> = {
    نقدي: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
    كاش: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
    cash: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
    ذمة: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    credit: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    مقسّم: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
    split: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
    تقسيط: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300",
  };
  const t = type || "";
  const color = colors[t] || colors[t.toLowerCase()] || "bg-gray-100 text-gray-800";
  return <Badge className={`${color} border-0`}>{t || "—"}</Badge>;
};

const CASH_METHODS = new Set(["cash", "نقدي", "كاش", "card", "فيزا"]);
const CREDIT_METHODS = new Set(["credit", "ذمة", "installment", "تقسيط", "تقسيط ذمة"]);
const WALLET_METHODS = new Set(["wallet", "click", "محفظة", "كليك"]);
const SPLIT_METHODS = new Set(["split", "مقسّم"]);

function paymentBreakdownFromSummary(
  rows: { method: string; amount: number }[] | undefined
) {
  const amountFor = (methods: Set<string>) =>
    (rows || [])
      .filter((r) => methods.has(String(r.method || "").trim().toLowerCase()) || methods.has(String(r.method || "").trim()))
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const cash = Math.round(amountFor(CASH_METHODS) * 100) / 100;
  const credit = Math.round(amountFor(CREDIT_METHODS) * 100) / 100;
  const wallet = Math.round(amountFor(WALLET_METHODS) * 100) / 100;
  const split = Math.round(amountFor(SPLIT_METHODS) * 100) / 100;
  return { cash, credit, wallet, split };
}

export default function DailySalesSummary() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const { user } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);

  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: ["daily-sales-summary", date],
    queryFn: () => getDailySalesSummary(date),
  });

  const { data: sales = [], isLoading: salesLoading } = useQuery({
    queryKey: ["daily-sales", date],
    queryFn: () => getDailySales(date),
  });

  const currency = isRTL ? "د.أ" : "JD";

  const handlePrint = (sale: (typeof sales)[number]) => {
    const employeeName = sale.employeeName || user?.name || "—";
    printApiSaleInvoice(sale as Record<string, unknown>, {
      employeeName,
      language: isRTL ? "ar" : "en",
    });
  };

  const handlePrintDayReport = () => {
    if (sales.length === 0) return;
    printDailySalesReport(sales as Array<Record<string, unknown>>, date, {
      grossSales: data?.grossSales,
      netSales: data?.netSales,
      invoiceCount: data?.invoiceCount,
    });
  };

  const handlePrintSmallReceipt = () => {
    if (!data) return;
    const breakdown = paymentBreakdownFromSummary(data.salesByPaymentMethod);
    const suspendedCount = sales.filter(
      (s) =>
        String(s.status || "").toLowerCase() === "suspended" ||
        String(s.paymentMethod || "").toLowerCase() === "suspended"
    ).length;
    printDailySalesReceipt(date, {
      ...breakdown,
      invoiceCount: data.invoiceCount,
      netSales: data.netSales,
      suspendedCount: suspendedCount > 0 ? suspendedCount : undefined,
    });
  };

  const exportToExcel = async () => {
    if (sales.length === 0) return;

    const payType = (s: (typeof sales)[number]) => {
      const raw = s.paymentMethod || "";
      const map: Record<string, string> = {
        cash: isRTL ? "نقدي" : "Cash",
        card: isRTL ? "بطاقة" : "Card",
        credit: isRTL ? "ذمة" : "Credit",
        installment: isRTL ? "تقسيط" : "Installment",
        split: isRTL ? "مقسّم" : "Split",
        كاش: isRTL ? "نقدي" : "Cash",
        فيزا: isRTL ? "بطاقة" : "Card",
        "تقسيط ذمة": isRTL ? "ذمة" : "Credit",
        محفظة: isRTL ? "محفظة" : "Wallet",
      };
      return map[raw] || raw || "—";
    };

    const summaryData = sales.map((s) => ({
      [isRTL ? "رقم الفاتورة" : "Invoice #"]: s.id,
      [isRTL ? "العميل" : "Customer"]: s.customerName || "—",
      [isRTL ? "الموظف" : "Employee"]: s.employeeName || "—",
      [isRTL ? "طريقة الدفع" : "Payment"]: payType(s),
      [isRTL ? "الإجمالي قبل الخصم" : "Subtotal"]: ((s as { discount_amount?: number }).discount_amount
        ? (Number(s.total) || 0) + (Number((s as { discount_amount?: number }).discount_amount) || 0)
        : Number(s.total) || 0),
      [isRTL ? "قيمة الخصم" : "Discount"]: (s as { discount_amount?: number }).discount_amount ?? 0,
      [isRTL ? "نسبة الخصم" : "Discount %"]: (s as { discount_percentage?: number }).discount_percentage ?? 0,
      [isRTL ? "الإجمالي" : "Total"]: s.total,
      [isRTL ? "المدفوع" : "Paid"]: s.paidAmount ?? 0,
      [isRTL ? "المتبقي" : "Remaining"]: s.remainingAmount ?? 0,
      [isRTL ? "التاريخ" : "Date"]: s.createdAt?.slice(0, 10) || "—",
    }));
    const itemsData: Record<string, string | number>[] = [];
    for (const s of sales) {
      const items = s.products || [];
      if (items.length === 0) {
        itemsData.push({
          [isRTL ? "رقم الفاتورة" : "Invoice #"]: s.id,
          [isRTL ? "العميل" : "Customer"]: s.customerName || "—",
          [isRTL ? "المنتج" : "Product"]: "—",
          [isRTL ? "الكمية" : "Qty"]: 0,
          [isRTL ? "السعر" : "Price"]: "",
          [isRTL ? "الإجمالي" : "Total"]: s.total,
        });
      } else {
        for (const item of items) {
          itemsData.push({
            [isRTL ? "رقم الفاتورة" : "Invoice #"]: s.id,
            [isRTL ? "العميل" : "Customer"]: s.customerName || "—",
            [isRTL ? "المنتج" : "Product"]: (item as { productName?: string }).productName || (item as { name?: string }).name || "—",
            [isRTL ? "الكمية" : "Qty"]: Number((item as { quantity?: number }).quantity) || 0,
            [isRTL ? "السعر" : "Price"]: Number((item as { sellingPrice?: number }).sellingPrice || (item as { price?: number }).price) || 0,
            [isRTL ? "الإجمالي" : "Total"]: s.total,
          });
        }
      }
    }
    const sheets: ExcelSheet[] = [
      { name: isRTL ? "ملخص الفواتير" : "Invoice Summary", rows: summaryData },
    ];
    if (itemsData.length > 0) {
      sheets.push({ name: isRTL ? "بنود الفواتير" : "Invoice Items", rows: itemsData });
    }
    await exportExcelFile(sheets, `FLASHA_DailySales_${date}.xlsx`);
  };

  return (
    <PageWrapper>
      <div className="app-page-header">
        <div className="flex items-center gap-3">
          <div className="app-icon-badge">
            <BarChart3 size={22} />
          </div>
          <div>
            <h1 className="app-page-title">
              {isRTL ? "ملخص مبيعات اليوم" : "Daily Sales Summary"}
            </h1>
            <p className="app-page-subtitle">
              {isRTL
                ? "إحصائيات مجمّعة ليوم محدد — استعلامات سريعة من الخادم"
                : "Aggregated stats for a selected day — server-side queries"}
            </p>
          </div>
        </div>
        <div className="relative w-full sm:w-52 mt-4 sm:mt-0">
          <Calendar className="absolute top-1/2 -translate-y-1/2 start-3 text-muted-foreground" size={18} />
          <Input
            type="date"
            className="ps-10"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </div>

      {isError && (
        <p className="text-destructive mb-4">
          {error instanceof Error ? error.message : "Error"}
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4 sm:mb-6">
        <div className="stat-card-modern">
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Receipt size={16} />
            {isRTL ? "عدد الفواتير" : "Invoices"}
          </div>
          <p className="text-xl sm:text-2xl font-bold mt-2">{isLoading ? "…" : data?.invoiceCount ?? 0}</p>
        </div>
        <div className="stat-card-modern">
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <TrendingUp size={16} />
            {isRTL ? "إجمالي المبيعات" : "Gross sales"}
          </div>
          <p className="text-2xl font-bold mt-2">
            {isLoading ? "…" : `${data?.grossSales ?? 0} ${currency}`}
          </p>
        </div>
        <div className="stat-card-modern">
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <TrendingDown size={16} />
            {isRTL ? "إجمالي الخصومات" : "Discounts"}
          </div>
          <p className="text-2xl font-bold mt-2">
            {isLoading ? "…" : `${data?.totalDiscounts ?? 0} ${currency}`}
          </p>
        </div>
        <div className="stat-card-modern stat-card-modern--primary">
          <div className="flex items-center gap-2 text-sm opacity-90">
            <Wallet size={16} />
            {isRTL ? "صافي المبيعات" : "Net sales"}
          </div>
          <p className="text-2xl font-bold mt-2">
            {isLoading ? "…" : `${data?.netSales ?? 0} ${currency}`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <div className="app-table-card p-3 sm:p-4 min-w-0">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm sm:text-base">
            <Wallet size={18} />
            {isRTL ? "المبيعات حسب طريقة الدفع" : "Sales by payment method"}
          </h2>
          <div className="overflow-x-auto -mx-1 px-1">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">{isRTL ? "الطريقة" : "Method"}</TableHead>
                <TableHead className="text-right">{isRTL ? "العدد" : "Count"}</TableHead>
                <TableHead className="text-right">{isRTL ? "المبلغ" : "Amount"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.salesByPaymentMethod || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    {isLoading || isFetching ? "…" : isRTL ? "لا بيانات" : "No data"}
                  </TableCell>
                </TableRow>
              ) : (
                data!.salesByPaymentMethod.map((row) => (
                  <TableRow key={row.method}>
                    <TableCell>{payMethodLabel(row.method, isRTL)}</TableCell>
                    <TableCell>{row.count}</TableCell>
                    <TableCell>
                      {row.amount} {currency}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </div>

        <div className="app-table-card p-3 sm:p-4 min-w-0">
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-sm sm:text-base">
            <RotateCcw size={18} />
            {isRTL ? "المرتجعات" : "Returns"}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <p className="text-sm text-muted-foreground">{isRTL ? "عدد المرتجعات" : "Return count"}</p>
              <p className="text-xl font-bold">{data?.returnsCount ?? 0}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">{isRTL ? "قيمة المرتجعات" : "Return value"}</p>
              <p className="text-xl font-bold">
                {data?.returnsValue ?? 0} {currency}
              </p>
            </div>
          </div>
        </div>

        <div className="app-table-card p-3 sm:p-4 lg:col-span-2 min-w-0">
          <h2 className="font-semibold mb-3 text-sm sm:text-base">
            {isRTL ? "المنتجات الأكثر مبيعاً" : "Top products"}
          </h2>
          <div className="overflow-x-auto -mx-1 px-1">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">{isRTL ? "الصنف" : "Product"}</TableHead>
                <TableHead className="text-right">{isRTL ? "الكمية" : "Qty"}</TableHead>
                <TableHead className="text-right">{isRTL ? "الإيراد" : "Revenue"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.topProducts || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    {isLoading ? "…" : isRTL ? "لا مبيعات في هذا اليوم" : "No sales this day"}
                  </TableCell>
                </TableRow>
              ) : (
                data!.topProducts.map((p) => (
                  <TableRow key={p.productId}>
                    <TableCell>{p.productName || p.productId}</TableCell>
                    <TableCell>{p.quantity}</TableCell>
                    <TableCell>
                      {p.revenue} {currency}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </div>
      </div>

      <div className="mt-6 sm:mt-8 min-w-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h2 className="text-base sm:text-lg font-semibold">
            {isRTL ? "فواتير اليوم" : "Today's Invoices"}
          </h2>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              className="gap-2 flex-1 sm:flex-none min-w-[calc(50%-0.25rem)] sm:min-w-0"
              onClick={handlePrintSmallReceipt}
              disabled={!data || isLoading}
            >
              <Printer size={16} />
              {isRTL ? "طباعة ملخص صغير" : "Print small summary"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-2 flex-1 sm:flex-none min-w-[calc(50%-0.25rem)] sm:min-w-0"
              onClick={handlePrintDayReport}
              disabled={sales.length === 0}
            >
              <Printer size={16} />
              <span className="truncate">{isRTL ? "طباعة ملخص اليوم" : "Print day report"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-2 flex-1 sm:flex-none min-w-[calc(50%-0.25rem)] sm:min-w-0"
              onClick={exportToExcel}
              disabled={sales.length === 0}
            >
              <FileDown size={16} />
              <span className="truncate">{isRTL ? "تصدير إكسيل" : "Export Excel"}</span>
            </Button>
          </div>
        </div>

        {/* Mobile invoice cards */}
        <div className="md:hidden space-y-3">
          {salesLoading ? (
            <p className="text-center py-8 text-muted-foreground text-sm">
              {isRTL ? "جاري التحميل..." : "Loading..."}
            </p>
          ) : sales.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground text-sm">
              {isRTL ? "لا توجد فواتير في هذا اليوم" : "No invoices for this day"}
            </p>
          ) : (
            sales.map((sale) => (
              <div key={sale.id} className="rounded-xl border bg-card p-3 space-y-2 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm break-all">#{sale.id}</p>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{sale.customerName || "—"}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 h-8 w-8"
                    onClick={() => handlePrint(sale)}
                    title={isRTL ? "طباعة" : "Print"}
                  >
                    <Printer size={16} />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {paymentTypeBadge(sale.paymentMethod)}
                  <span className="text-sm font-bold tabular-nums">{sale.total} {currency}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {sale.createdAt?.slice(0, 10) || "—"}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="hidden md:block border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={isRTL ? "text-right" : "text-left"}>
                  {isRTL ? "رقم الفاتورة" : "Invoice #"}
                </TableHead>
                <TableHead className={isRTL ? "text-right" : "text-left"}>
                  {isRTL ? "العميل" : "Customer"}
                </TableHead>
                <TableHead className={isRTL ? "text-right" : "text-left"}>
                  {isRTL ? "طريقة الدفع" : "Payment"}
                </TableHead>
                <TableHead className={isRTL ? "text-right" : "text-left"}>
                  {isRTL ? "الإجمالي" : "Total"}
                </TableHead>
                <TableHead className={isRTL ? "text-right" : "text-left"}>
                  {isRTL ? "التاريخ" : "Date"}
                </TableHead>
                <TableHead className={cn("w-[80px]", isRTL ? "text-right" : "text-left")}>
                  {isRTL ? "طباعة" : "Print"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {salesLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    {isRTL ? "جاري التحميل..." : "Loading..."}
                  </TableCell>
                </TableRow>
              ) : sales.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    {isRTL ? "لا توجد فواتير في هذا اليوم" : "No invoices for this day"}
                  </TableCell>
                </TableRow>
              ) : (
                sales.map((sale) => (
                  <TableRow key={sale.id}>
                    <TableCell className="font-medium">{sale.id}</TableCell>
                    <TableCell>{sale.customerName || "—"}</TableCell>
                    <TableCell>{paymentTypeBadge(sale.paymentMethod)}</TableCell>
                    <TableCell className="font-semibold">{sale.total} {currency}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {sale.createdAt?.slice(0, 10) || "—"}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handlePrint(sale)}
                        title={isRTL ? "طباعة" : "Print"}
                      >
                        <Printer size={18} />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </div>
      </div>
    </PageWrapper>
  );
}
