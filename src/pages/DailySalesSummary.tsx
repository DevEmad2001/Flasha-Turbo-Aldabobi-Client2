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
import * as XLSX from "xlsx";
import PageWrapper from "@/components/PageWrapper";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getDailySalesSummary, getDailySales } from "@/api/sales";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { printSaleInvoice } from "@/lib/printSaleInvoice";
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
    printSaleInvoice(sale as Parameters<typeof printSaleInvoice>[0], employeeName);
  };

  const exportToExcel = () => {
    if (sales.length === 0) return;
    const exportData = sales.map((s) => ({
      [isRTL ? "رقم الفاتورة" : "Invoice #"]: s.id,
      [isRTL ? "العميل" : "Customer"]: s.customer?.name || s.customerName || "—",
      [isRTL ? "طريقة الدفع" : "Payment"]: s.paymentType || s.paymentMethod || "—",
      [isRTL ? "الإجمالي" : "Total"]: s.total,
      [isRTL ? "المدفوع" : "Paid"]: s.paidAmount ?? 0,
      [isRTL ? "المتبقي" : "Remaining"]: s.remainingAmount ?? 0,
      [isRTL ? "التاريخ" : "Date"]: s.date || s.createdAt?.slice(0, 10) || "—",
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isRTL ? "فواتير اليوم" : "Daily Invoices");
    const maxWidth = 25;
    const colWidths = Object.keys(exportData[0] || {}).map(() => ({ wch: maxWidth }));
    ws["!cols"] = colWidths;
    XLSX.writeFile(wb, `FLASHA_DailySales_${date}.xlsx`);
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="stat-card-modern">
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Receipt size={16} />
            {isRTL ? "عدد الفواتير" : "Invoices"}
          </div>
          <p className="text-2xl font-bold mt-2">{isLoading ? "…" : data?.invoiceCount ?? 0}</p>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="app-table-card p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2">
            <Wallet size={18} />
            {isRTL ? "المبيعات حسب طريقة الدفع" : "Sales by payment method"}
          </h2>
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

        <div className="app-table-card p-4">
          <h2 className="font-semibold mb-3 flex items-center gap-2">
            <RotateCcw size={18} />
            {isRTL ? "المرتجعات" : "Returns"}
          </h2>
          <div className="grid grid-cols-2 gap-4">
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

        <div className="app-table-card p-4 lg:col-span-2">
          <h2 className="font-semibold mb-3">
            {isRTL ? "المنتجات الأكثر مبيعاً" : "Top products"}
          </h2>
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

      <div className="mt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">
            {isRTL ? "فواتير اليوم" : "Today's Invoices"}
          </h2>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={exportToExcel}
            disabled={sales.length === 0}
          >
            <FileDown size={16} />
            {isRTL ? "تصدير إكسيل" : "Export Excel"}
          </Button>
        </div>

        <div className="border rounded-lg overflow-hidden">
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
                    <TableCell>{sale.customer?.name || sale.customerName || "—"}</TableCell>
                    <TableCell>{paymentTypeBadge(sale.paymentType || sale.paymentMethod)}</TableCell>
                    <TableCell className="font-semibold">{sale.total} {currency}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {sale.date ? String(sale.date).slice(0, 10) : sale.createdAt?.slice(0, 10) || "—"}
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
    </PageWrapper>
  );
}
