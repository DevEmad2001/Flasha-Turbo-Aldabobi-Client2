import { DollarSign, TrendingUp, Package, ShoppingCart, Store, Warehouse, LayoutDashboard, RefreshCw } from "lucide-react";
import { StatCard } from "@/components/dashboard/StatCard";
import { SalesChart } from "@/components/dashboard/SalesChart";
import { InventoryDistribution } from "@/components/dashboard/InventoryDistribution";
import { LowStockAlert } from "@/components/dashboard/LowStockAlert";
import { RecentSales } from "@/components/dashboard/RecentSales";
import { TopProducts } from "@/components/dashboard/TopProducts";
import { AccountsReceivable } from "@/components/dashboard/AccountsReceivable";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getSales } from "@/api/sales";
import { getProducts } from "@/api/products";
import { getWithdrawals } from "@/api/withdrawals";
import { getReturns } from "@/api/returns";
import { getEmployees } from "@/api/employees";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import {
  buildSaleStatusById,
  customerReturnLineProfit,
  customerReturnLineQty,
  customerReturnLineRevenue,
  splitCustomerReturnValueByPaymentMethod,
} from "@/lib/saleReturnsAdjust";

export default function Dashboard() {
  const { t } = useLanguage();
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const currency = t("د.أ", "JD");

  const { data: allSales = [], refetch: refetchSales } = useQuery({
    queryKey: ['sales', isAdmin ? 'all' : user?.id ?? 'all'],
    queryFn: () => getSales(isAdmin ? undefined : user?.id || undefined),
  });

  const sales = !user ? allSales : (isAdmin ? allSales : allSales.filter(s => String(s.employeeId) === String(user?.id)));

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: getProducts,
  });

  const { data: allWithdrawals = [], refetch: refetchWithdrawals } = useQuery({
    queryKey: ['withdrawals', isAdmin ? 'all' : user?.id ?? 'all'],
    queryFn: () => getWithdrawals(isAdmin ? undefined : user?.id || undefined),
  });

  const withdrawals = !user ? allWithdrawals : (isAdmin ? allWithdrawals : allWithdrawals.filter(w => String(w.employeeId) === String(user?.id)));

  const { data: employees = [] } = useQuery({
    queryKey: ['employees'],
    queryFn: getEmployees,
  });

  const { data: returns = [] } = useQuery({
    queryKey: ['returns', isAdmin ? 'all' : user?.id ?? 'all'],
    queryFn: () => getReturns(isAdmin ? undefined : user?.id || undefined),
  });

  const saleStatusById = useMemo(() => buildSaleStatusById(allSales), [allSales]);

  // للذمة (credit): نحسب المبلغ المحصّل فعلياً (paidAmount)، لا إجمالي الفاتورة (total)
  const recognizedSaleAmount = (s: { paymentMethod?: string; total?: number; paidAmount?: number }) => {
    const total = Number(s.total) || 0;
    const paid = Number(s.paidAmount) || 0;
    if (s.paymentMethod === 'credit') return paid;
    return total;
  };

  const totalReturnsValue = useMemo(() => {
    let sum = 0;
    for (const ret of returns) {
      if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
      for (const item of ret.products || []) {
        sum += customerReturnLineRevenue(ret, item, saleStatusById);
      }
    }
    return sum;
  }, [returns, saleStatusById]);

  // Calculate stats - exclude cancelled sales from all calculations
  const completedSales = sales.filter(s => s.status !== 'cancelled' && s.status !== 'ملغي');
  const today = new Date().toISOString().split('T')[0];
  const currentMonth = new Date().toISOString().slice(0, 7);

  const todaySales = completedSales.filter(s => (s.createdAt || '').startsWith(today));
  const todaySalesTotal = todaySales.reduce((sum, s) => sum + recognizedSaleAmount(s), 0);
  
  const monthlySales = completedSales.filter(s => (s.createdAt || '').startsWith(currentMonth));
  const monthlySalesTotal = monthlySales.reduce((sum, s) => sum + recognizedSaleAmount(s), 0);

  // خصم المرتجعات من المبيعات اليومية والشهرية (بدون مرتجعات مربوطة بفاتورة ملغاة)
  const todayReturnsValue = useMemo(() => {
    let sum = 0;
    for (const ret of returns) {
      if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
      if (!(ret.date || "").startsWith(today)) continue;
      for (const item of ret.products || []) {
        sum += customerReturnLineRevenue(ret, item, saleStatusById);
      }
    }
    return sum;
  }, [returns, saleStatusById, today]);

  const monthlyReturnsValue = useMemo(() => {
    let sum = 0;
    for (const ret of returns) {
      if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
      if (!(ret.date || "").startsWith(currentMonth)) continue;
      for (const item of ret.products || []) {
        sum += customerReturnLineRevenue(ret, item, saleStatusById);
      }
    }
    return sum;
  }, [returns, saleStatusById, currentMonth]);

  const netTodaySalesTotal = Math.max(0, todaySalesTotal - todayReturnsValue);
  const netMonthlySalesTotal = Math.max(0, monthlySalesTotal - monthlyReturnsValue);

  // Profit Calculation
  const calculateSaleProfit = (sale: any) => {
    const itemsProfit = sale.products?.reduce((sum: number, item: any) => {
      const cost = item.cost || 0;
      const price = item.price || 0;
      return sum + ((price - cost) * item.quantity);
    }, 0) || 0;
    return itemsProfit - (sale.discount || 0);
  };

  const currentMonthSales = completedSales.filter(s => (s.createdAt || '').startsWith(currentMonth));
  
  const carEmployeeIds = new Set(employees.filter(e => e.role === 'سيارة').map(e => String(e.id)));

  // حساب الأرباح قبل خصم المرتجعات
  const storeProfit = currentMonthSales
    .filter(s => !carEmployeeIds.has(String(s.employeeId)))
    .reduce((sum, s) => sum + calculateSaleProfit(s), 0);

  // خصم خسائر المرتجعات (موظفو المتجر فقط — بدون «سيارة»؛ بدون مرتجعات فواتير ملغاة)
  let storeReturnsProfitLoss = 0;
  for (const ret of returns) {
    if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
    if (!(ret.date || "").startsWith(currentMonth)) continue;
    if (carEmployeeIds.has(String(ret.employeeId))) continue;
    for (const item of ret.products || []) {
      storeReturnsProfitLoss += customerReturnLineProfit(ret, item, saleStatusById);
    }
  }

  const netStoreProfit = storeProfit - storeReturnsProfitLoss;

  const todaySalesList = completedSales.filter(s => (s.createdAt || '').startsWith(today));
  const todayStoreProfitGross = todaySalesList
    .filter(s => !carEmployeeIds.has(String(s.employeeId)))
    .reduce((sum, s) => sum + calculateSaleProfit(s), 0);
  let todayStoreReturnsPL = 0;
  for (const ret of returns) {
    if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
    if (!(ret.date || "").startsWith(today)) continue;
    if (carEmployeeIds.has(String(ret.employeeId))) continue;
    for (const item of ret.products || []) {
      todayStoreReturnsPL += customerReturnLineProfit(ret, item, saleStatusById);
    }
  }
  const netTodayStoreProfit = todayStoreProfitGross - todayStoreReturnsPL;

  const warehouseStock = products.reduce((sum, p) => sum + (p.stock ?? 0), 0);
  
  // Total withdrawn items (all time) - exclude rejected only (مرفوض)
  const approvedWithdrawals = withdrawals.filter(w => w.status !== 'مرفوض');
  const withdrawnItemsCount = approvedWithdrawals.reduce((sum, w) => {
    return sum + (w.products?.reduce((pSum: number, p: any) => pSum + (p.quantity ?? 0), 0) || 0);
  }, 0);

  // Withdrawn today
  const withdrawnTodayCount = approvedWithdrawals
    .filter(w => (w.date || '').startsWith(today))
    .reduce((sum, w) => sum + (w.products?.reduce((pSum: number, p: any) => pSum + (p.quantity ?? 0), 0) || 0), 0);

  // Sold items today (net of customer returns that count toward revenue)
  const soldTodayQtyGross = todaySales.reduce((sum, s) => {
    return sum + (s.products?.reduce((pSum: number, p: any) => pSum + (p.quantity ?? 0), 0) || 0);
  }, 0);
  let soldTodayReturnQty = 0;
  for (const ret of returns) {
    if (ret.status !== "مقبول" && ret.status !== "مقبول – تم الإخراج") continue;
    if (!(ret.date || "").startsWith(today)) continue;
    for (const item of ret.products || []) {
      soldTodayReturnQty += customerReturnLineQty(ret, item, saleStatusById);
    }
  }
  const soldTodayCount = Math.max(0, soldTodayQtyGross - soldTodayReturnQty);

  // ملخص المدفوعات: فوري (كاش/فيزا/محفظة) = إجمالي الفاتورة؛ ذمة = المدفوع فقط
  const immediateMethods = new Set(['cash', 'card', 'wallet', 'split', 'click']);
  const immediateSalesTotal = completedSales
    .filter(s => immediateMethods.has(s.paymentMethod || ''))
    .reduce((sum, s) => sum + (Number(s.total) || 0), 0);
  const creditSales = completedSales
    .filter(s => s.paymentMethod === 'credit')
    .reduce((sum, s) => sum + (Number(s.paidAmount) || 0), 0);
  const totalSales = completedSales.reduce((sum, s) => sum + recognizedSaleAmount(s), 0);
  
  const { immediate: returnValueImmediate, credit: returnValueCredit } = splitCustomerReturnValueByPaymentMethod(
    returns,
    allSales,
    saleStatusById
  );

  // الصافي بعد خصم المرتجعات (بدون ازدواجية مع فواتير ملغاة)
  const netTotalSales = Math.max(0, totalSales - totalReturnsValue);
  const netImmediateSalesTotal = Math.max(0, immediateSalesTotal - returnValueImmediate);
  const netCreditSales = Math.max(0, creditSales - returnValueCredit);

  const cashPercentage = netTotalSales > 0 ? Math.round((netImmediateSalesTotal / netTotalSales) * 100) : 0;
  const creditPercentage = netTotalSales > 0 ? Math.round((netCreditSales / netTotalSales) * 100) : 0;

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-96 h-96 bg-primary/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-accent/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>

      <div className="space-y-4 sm:space-y-6 md:space-y-8 px-2 sm:px-4 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
            <div className="p-2 sm:p-4 rounded-2xl bg-gradient-to-br from-primary to-accent shadow-lg relative group shrink-0">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <LayoutDashboard size={20} className="text-white relative z-10 sm:w-7 sm:h-7" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-primary to-accent opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground animate-slide-in-right">
                {t("لوحة التحكم", "Dashboard")}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 sm:mt-1 animate-slide-in-right animation-delay-100">
                {t("مرحباً بك في نظام FLASHA لإدارة المخزون", "Welcome to FLASHA Inventory Management System")}
              </p>
            </div>
          </div>
          {hasPermission("view_daily_sales_summary") && (
            <Button variant="default" size="sm" asChild className="w-full sm:w-auto">
              <Link to="/daily-sales-summary">{t("ملخص مبيعات اليوم", "Daily sales summary")}</Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => {
            queryClient.invalidateQueries({ queryKey: ['sales'] });
            queryClient.invalidateQueries({ queryKey: ['returns'] });
            queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
            queryClient.invalidateQueries({ queryKey: ['monthlyPerformance'] });
            refetchSales();
            refetchWithdrawals();
          }} className="gap-1 sm:gap-2 text-xs sm:text-sm w-full sm:w-auto">
            <RefreshCw size={14} />
            <span className="hidden sm:inline">{t("تحديث", "Refresh")}</span>
            <span className="sm:hidden">{t("تح", "Ref")}</span>
          </Button>
        </div>

        {/* Main Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 md:gap-6">
          {[
            {
              title: t("مبيعات اليوم", "Today's Sales"),
              value: `${netTodaySalesTotal.toLocaleString()} ${currency}`,
              icon: <ShoppingCart size={24} />,
              trend: 0, // Need historical data for trend
              trendLabel: t("من أمس", "from yesterday"),
              iconBg: "bg-primary/10 text-primary",
            },
            {
              title: t("مبيعات الشهر", "Monthly Sales"),
              value: `${netMonthlySalesTotal.toLocaleString()} ${currency}`,
              icon: <DollarSign size={24} />,
              trend: 0,
              trendLabel: t("من الشهر الماضي", "from last month"),
              iconBg: "bg-success/10 text-success",
            },
            {
              title: t("ربح المتجر اليوم", "Store profit today"),
              value: `${netTodayStoreProfit.toLocaleString()} ${currency}`,
              icon: <Store size={24} />,
              trend: 0,
              trendLabel: t("بعد المرتجعات", "after returns"),
              iconBg: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
            },
            {
              title: t("أرباح المتجر (الشهر)", "Store profit (month)"),
              value: `${netStoreProfit.toLocaleString()} ${currency}`,
              icon: <Store size={24} />,
              trend: 0,
              trendLabel: t("هذا الشهر", "this month"),
              iconBg: "bg-accent/10 text-accent",
            },
          ].map((stat, index) => (
            <div key={stat.title} className="animate-scale-in" style={{ animationDelay: `${index * 100}ms` }}>
              <StatCard {...stat} />
            </div>
          ))}
        </div>

        {/* Inventory Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 md:gap-6">
          {[
            {
              title: t("مخزون المستودع", "Warehouse Stock"),
              value: t(`${warehouseStock} قطعة`, `${warehouseStock} pieces`),
              icon: <Warehouse size={24} />,
              iconBg: "bg-primary/10 text-primary",
            },
            {
              title: t("المنتجات المسحوبة", "Withdrawn Products"),
              value: t(`${withdrawnItemsCount} قطعة`, `${withdrawnItemsCount} pieces`),
              icon: <Package size={24} />,
              iconBg: "bg-accent/10 text-accent",
            },
            {
              title: t("المنتجات المباعة اليوم", "Products Sold Today"),
              value: t(`${soldTodayCount} قطعة`, `${soldTodayCount} pieces`),
              icon: <TrendingUp size={24} />,
              iconBg: "bg-success/10 text-success",
            },
          ].map((stat, index) => (
            <div key={stat.title} className="animate-scale-in" style={{ animationDelay: `${(index + 4) * 100}ms` }}>
              <StatCard {...stat} />
            </div>
          ))}
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 md:gap-6 animate-fade-in-up" style={{ animationDelay: "300ms" }}>
          <div className="md:col-span-2">
            <SalesChart />
          </div>
          <InventoryDistribution />
        </div>

        {/* Sales & Products Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 md:gap-6 animate-fade-in-up" style={{ animationDelay: "400ms" }}>
          <RecentSales />
          <TopProducts />
        </div>

        {/* Alerts & Accounts Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 md:gap-6 animate-fade-in-up" style={{ animationDelay: "500ms" }}>
          <LowStockAlert />
          <AccountsReceivable />
        </div>

        {/* Daily Summary */}
        <div className="glass-card rounded-xl p-3 sm:p-4 md:p-6 animate-fade-in-up" style={{ animationDelay: "600ms" }}>
          <h3 className="text-sm sm:text-base md:text-lg font-semibold mb-3 sm:mb-4 md:mb-6">{t("تقرير الجرد اليومي", "Daily Inventory Report")}</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 md:gap-6">
            {[
              { value: warehouseStock.toString(), label: t("إجمالي المخزون", "Total Stock"), color: "primary" },
              { value: soldTodayCount.toString(), label: t("مباع اليوم", "Sold Today"), color: "success" },
              { value: withdrawnTodayCount.toString(), label: t("مسحوب اليوم", "Withdrawn Today"), color: "accent" },
              { value: warehouseStock.toString(), label: t("المتبقي بالمستودع", "Warehouse Remaining"), color: "warning" },
            ].map((item, index) => (
              <div
                key={item.label}
                className={`text-center p-4 rounded-lg bg-${item.color}/5 border border-${item.color}/10 hover:scale-105 transition-transform duration-300`}
                style={{ animationDelay: `${index * 100}ms` }}
              >
                <p className={`text-3xl font-bold text-${item.color}`}>{item.value}</p>
                <p className="text-sm text-muted-foreground mt-1">{item.label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Payment Summary */}
        <div className="glass-card rounded-xl p-3 sm:p-4 md:p-6 animate-fade-in-up" style={{ animationDelay: "700ms" }}>
          <h3 className="text-sm sm:text-base md:text-lg font-semibold mb-3 sm:mb-4 md:mb-6">{t("ملخص المدفوعات", "Payment Summary")}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 sm:gap-3 md:gap-6">
            <div className="flex items-center justify-between p-4 rounded-lg bg-success/5 border border-success/10 hover:scale-105 transition-transform duration-300">
              <div>
                <p className="text-sm text-muted-foreground">{t("مدفوعات فورية (كاش/فيزا/محفظة)", "Immediate (cash/card/wallet)")}</p>
                <p className="text-2xl font-bold text-success mt-1">{netImmediateSalesTotal.toLocaleString()} {currency}</p>
              </div>
              <div className="text-success text-sm font-bold">{cashPercentage}%</div>
            </div>
            <div className="flex items-center justify-between p-4 rounded-lg bg-warning/5 border border-warning/10 hover:scale-105 transition-transform duration-300">
              <div>
                <p className="text-sm text-muted-foreground">{t("محصّل الذمة (المدفوع فقط)", "Credit collected (paid only)")}</p>
                <p className="text-2xl font-bold text-warning mt-1">{netCreditSales.toLocaleString()} {currency}</p>
              </div>
              <div className="text-warning text-sm font-bold">{creditPercentage}%</div>
            </div>
            <div className="flex items-center justify-between p-4 rounded-lg bg-primary/5 border border-primary/10 hover:scale-105 transition-transform duration-300">
              <div>
                <p className="text-sm text-muted-foreground">{t("إجمالي المحصّل الصافي", "Net total collected")}</p>
                <p className="text-2xl font-bold text-primary mt-1">{netTotalSales.toLocaleString()} {currency}</p>
              </div>
              <div className="text-primary text-sm font-bold">100%</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
