import { Users, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { getSales } from "@/api/sales";
import { getReturns } from "@/api/returns";
import { format } from "date-fns";
import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { adjustedSaleTotals, returnedQtyByInvoiceFromReturns } from "@/lib/saleReturnsAdjust";

const statusColors = {
  "متأخر": "bg-destructive/10 text-destructive border-destructive/20",
  "قريب": "bg-warning/10 text-warning border-warning/20",
  "عادي": "bg-success/10 text-success border-success/20",
};

const classifyStatus = (dateStr: string) => {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  if (diffDays > 30) return "متأخر" as const;
  if (diffDays > 7) return "قريب" as const;
  return "عادي" as const;
};

export function AccountsReceivable() {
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

  const returnedQtyByInvoice = useMemo(() => returnedQtyByInvoiceFromReturns(returns), [returns]);

  const receivableSales = useMemo(() => {
    return sales
      .filter((s) => s.status !== "cancelled" && s.status !== "ملغي")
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
        return { sale, effectiveRemaining: adj.remainingAmount };
      })
      .filter(({ sale, effectiveRemaining }) => sale.paymentMethod === "credit" && effectiveRemaining > 0);
  }, [sales, returnedQtyByInvoice]);

  const isLoading = salesLoading || returnsLoading;

  const { accounts, totalReceivable } = useMemo(() => {
    const customersMap = new Map<
      string,
      {
        name: string;
        amount: number;
        lastDate: string;
      }
    >();

    receivableSales.forEach(({ sale, effectiveRemaining }) => {
      const key = sale.customerName || "عميل غير معروف";
      const remaining = effectiveRemaining;
      const existing = customersMap.get(key);
      if (existing) {
        existing.amount += remaining;
        if (sale.createdAt > existing.lastDate) {
          existing.lastDate = sale.createdAt;
        }
      } else {
        customersMap.set(key, {
          name: key,
          amount: remaining,
          lastDate: sale.createdAt,
        });
      }
    });

    const allAccounts = Array.from(customersMap.values())
      .map((item) => ({
        ...item,
        status: classifyStatus(item.lastDate),
      }))
      .sort((a, b) => b.amount - a.amount);

    const topAccounts = allAccounts.slice(0, 10);
    return {
      accounts: topAccounts,
      totalReceivable: topAccounts.reduce((acc, curr) => acc + curr.amount, 0),
    };
  }, [receivableSales]);

  return (
    <div className="glass-card rounded-xl p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <Users className="text-primary" size={20} />
          <h3 className="text-lg font-semibold">الحسابات المدينة</h3>
        </div>
        <div className="text-left">
          <p className="text-2xl font-bold text-foreground">{totalReceivable} د.أ</p>
          <p className="text-xs text-muted-foreground">إجمالي المستحقات</p>
        </div>
      </div>
      {isLoading ? (
        <div className="flex items-center justify-center h-24 text-muted-foreground">
          جاري تحميل بيانات المستحقات...
        </div>
      ) : accounts.length === 0 ? (
        <div className="flex items-center justify-center h-24 text-muted-foreground">
          لا توجد حسابات مدينة حالياً
        </div>
      ) : (
        <div className="space-y-3">
          {accounts.map((account, index) => (
            <div
              key={index}
              className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border border-border/50"
            >
              <div className="flex items-center gap-3">
                {account.status === "متأخر" && (
                  <AlertCircle className="text-destructive" size={16} />
                )}
                <div>
                  <p className="font-medium text-foreground">{account.name}</p>
                  <p className="text-xs text-muted-foreground">
                    آخر حركة: {format(new Date(account.lastDate), "yyyy-MM-dd")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold">{account.amount} د.أ</span>
                <Badge
                  variant="outline"
                  className={statusColors[account.status as keyof typeof statusColors]}
                >
                  {account.status}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
