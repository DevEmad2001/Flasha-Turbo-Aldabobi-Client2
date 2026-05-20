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
} from "lucide-react";
import PageWrapper from "@/components/PageWrapper";
import { Input } from "@/components/ui/input";
import { getDailySalesSummary } from "@/api/sales";
import { useLanguage } from "@/contexts/LanguageContext";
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

export default function DailySalesSummary() {
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["daily-sales-summary", date],
    queryFn: () => getDailySalesSummary(date),
  });

  const currency = isRTL ? "د.أ" : "JD";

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
          <button
            type="button"
            className="text-sm text-primary mt-4 hover:underline"
            onClick={() => refetch()}
          >
            {isRTL ? "تحديث" : "Refresh"}
          </button>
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
    </PageWrapper>
  );
}
