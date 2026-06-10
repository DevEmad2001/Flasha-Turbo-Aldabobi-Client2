import { Package } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getSales } from "@/api/sales";
import { getReturns } from "@/api/returns";
import { useAuth } from "@/contexts/AuthContext";
import { useMemo } from "react";
import { buildSaleStatusById, customerReturnLineCountsTowardRevenue, customerReturnLineRevenue } from "@/lib/saleReturnsAdjust";

export function TopProducts() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const { data: sales = [], isLoading: salesLoading } = useQuery({
    queryKey: ["sales", isAdmin ? 'all' : user?.id ?? 'all'],
    queryFn: () => getSales(isAdmin ? undefined : user?.id || undefined),
  });

  const { data: returns = [], isLoading: returnsLoading } = useQuery({
    queryKey: ["returns", isAdmin ? "all" : user?.id ?? "all"],
    queryFn: () => getReturns(isAdmin ? undefined : user?.id || undefined),
  });

  const isLoading = salesLoading || returnsLoading;

  const currentMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);

  const saleStatusById = useMemo(() => buildSaleStatusById(sales), [sales]);

  const topProducts = useMemo(() => {
    const productMap = new Map<
      string,
      {
        name: string;
        sales: number;
        revenue: number;
      }
    >();

    sales
      .filter(
        (sale) =>
          (sale.createdAt || "").startsWith(currentMonth) &&
          sale.status !== "cancelled" &&
          sale.status !== "ملغي"
      )
      .forEach((sale) => {
        sale.products?.forEach((p) => {
          const key = p.productId ?? 'unknown';
          const qty = p.quantity ?? 0;
          const price = p.price ?? 0;
          const revenue = qty * price;
          const existing = productMap.get(key);
          if (existing) {
            existing.sales += qty;
            existing.revenue += revenue;
          } else {
            productMap.set(key, {
              name: p.productName || 'منتج غير معروف',
              sales: qty,
              revenue,
            });
          }
        });
      });

    returns
      .filter((r) => (r.status === "مقبول" || r.status === "مقبول – تم الإخراج") && (r.date || "").startsWith(currentMonth))
      .forEach((r) => {
        r.products?.forEach((p: { productId?: string; productName?: string; quantity?: number; price?: number; invoiceId?: string }) => {
          if (!customerReturnLineCountsTowardRevenue(r, p, saleStatusById)) return;
          const key = p.productId ?? "unknown";
          const qty = Number(p.quantity) || 0;
          const rev = customerReturnLineRevenue(r, p, saleStatusById);
          const existing = productMap.get(key);
          if (existing) {
            existing.sales = Math.max(0, existing.sales - qty);
            existing.revenue = Math.max(0, existing.revenue - rev);
          }
        });
      });

    return Array.from(productMap.values())
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 5);
  }, [currentMonth, returns, saleStatusById, sales]);

  const maxSales = topProducts.length > 0 ? Math.max(...topProducts.map((p) => p.sales)) : 0;

  return (
    <div className="glass-card rounded-xl p-6">
      <div className="flex items-center gap-2 mb-6">
        <Package className="text-primary" size={20} />
        <h3 className="text-lg font-semibold">الأكثر مبيعاً</h3>
      </div>
      
      {isLoading ? (
        <div className="flex items-center justify-center h-32 text-muted-foreground">
          جاري تحميل بيانات المبيعات...
        </div>
      ) : topProducts.length === 0 ? (
        <div className="flex items-center justify-center h-32 text-muted-foreground">
          لا توجد بيانات منتجات مباعة لهذا الشهر
        </div>
      ) : (
        <div className="space-y-4">
          {topProducts.map((product, index) => (
            <div key={index} className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{product.name}</span>
                <span className="text-sm text-muted-foreground">{product.sales} قطعة</span>
              </div>
              <div className="relative h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="absolute inset-y-0 right-0 rounded-full gradient-primary"
                  style={{
                    width: maxSales > 0 ? `${(product.sales / maxSales) * 100}%` : "0%",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
