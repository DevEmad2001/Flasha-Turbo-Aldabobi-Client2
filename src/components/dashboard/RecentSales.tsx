import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { getSales } from "@/api/sales";
import { getReturns } from "@/api/returns";
import { useAuth } from "@/contexts/AuthContext";
import { useMemo } from "react";
import { adjustedSaleTotals, returnedQtyByInvoiceFromReturns } from "@/lib/saleReturnsAdjust";

const statusColors: Record<string, string> = {
  "completed": "bg-success/10 text-success border-success/20",
  "pending": "bg-warning/10 text-warning border-warning/20",
  "cancelled": "bg-destructive/10 text-destructive border-destructive/20",
  "مكتمل": "bg-success/10 text-success border-success/20",
  "معلق": "bg-warning/10 text-warning border-warning/20",
  "ملغي": "bg-destructive/10 text-destructive border-destructive/20",
};

export function RecentSales() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const { data: sales = [] } = useQuery({
    queryKey: ['sales', isAdmin ? 'all' : user?.id ?? 'all'],
    queryFn: () => getSales(isAdmin ? undefined : user?.id || undefined),
  });

  const { data: returns = [] } = useQuery({
    queryKey: ["returns", isAdmin ? "all" : user?.id ?? "all"],
    queryFn: () => getReturns(isAdmin ? undefined : user?.id || undefined),
  });

  const returnedQtyByInvoice = useMemo(() => returnedQtyByInvoiceFromReturns(returns), [returns]);

  // Get last 5 active sales with totals net of accepted customer returns
  const recentSales = useMemo(() => {
    const active = sales.filter((s) => s.status !== "cancelled" && s.status !== "ملغي");
    return [...active]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 5)
      .map((sale) => {
        const adj = adjustedSaleTotals(
          {
            id: String(sale.id),
            status: sale.status,
            total: sale.total,
            paidAmount: sale.paidAmount,
            products: (sale.products || []).map((p) => ({
              productId: String(p.productId),
              quantity: p.quantity,
              price: p.price,
            })),
          },
          returnedQtyByInvoice
        );
        return { ...sale, displayTotal: adj.total };
      });
  }, [sales, returnedQtyByInvoice]);

  return (
    <div className="glass-card rounded-xl p-6">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-semibold">آخر المبيعات</h3>
        <a href="/sales" className="text-primary text-sm hover:underline">عرض الكل</a>
      </div>
      
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <th className="text-right py-3 px-2 text-sm font-medium text-muted-foreground">رقم الفاتورة</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-muted-foreground">العميل</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-muted-foreground">المبلغ</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-muted-foreground">طريقة الدفع</th>
              <th className="text-right py-3 px-2 text-sm font-medium text-muted-foreground">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {recentSales.map((sale) => (
              <tr key={sale.id} className="border-b border-border/50 hover:bg-muted/30 transition-colors">
                <td className="py-3 px-2 text-sm font-medium">#{sale.id}</td>
                <td className="py-3 px-2 text-sm">{sale.customerName || "عميل عام"}</td>
                <td className="py-3 px-2 text-sm font-semibold">{(sale as { displayTotal?: number }).displayTotal ?? sale.total} د.أ</td>
                <td className="py-3 px-2 text-sm text-muted-foreground">
                  {sale.paymentMethod === "cash"
                    ? "نقدي"
                    : sale.paymentMethod === "credit"
                      ? "آجل"
                      : sale.paymentMethod === "split"
                        ? "مقسّم"
                        : sale.paymentMethod === "click"
                          ? "كليك"
                          : sale.paymentMethod === "wallet"
                            ? "محفظة"
                            : "بطاقة"}
                </td>
                <td className="py-3 px-2">
                  <Badge 
                    variant="outline" 
                    className={statusColors[sale.status || 'completed'] || statusColors["completed"]}
                  >
                    {sale.status === 'completed' ? 'مكتمل' : sale.status === 'pending' ? 'معلق' : sale.status || 'مكتمل'}
                  </Badge>
                </td>
              </tr>
            ))}
            {recentSales.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center py-4 text-muted-foreground">
                  لا توجد مبيعات حديثة
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
