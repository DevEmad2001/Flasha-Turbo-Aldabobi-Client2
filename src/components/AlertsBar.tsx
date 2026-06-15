import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, AlertTriangle, Package, User, X, ShoppingBag } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts } from "@/api/products";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { getExternalPurchases, isExternalPurchaseAwaitingApproval } from "@/api/externalPurchases";
import { getNotifications, markNotificationRead, type Notification } from "@/api/notifications";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import {
  loadDismissedStockAlertKeys,
  saveDismissedStockAlertKeys,
  pruneDismissedAgainstActiveKeys,
  stockAlertKeyMain,
  stockAlertKeyEmployee,
} from "@/lib/dismissedStockAlerts";

const FALLBACK_MIN_STOCK = 2; // For products without minStock (e.g. external)

function notificationLink(n: Notification): string {
  switch (n.type) {
    case "payment_due":
      return "/sales";
    case "low_stock":
      return "/products";
    default:
      return "/notifications";
  }
}

export function AlertsBar() {
  const { user, hasPermission } = useAuth();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const canManagePurchases = isAdmin || hasPermission("manage_external_purchase");

  const { data: notifications = [] } = useQuery({
    queryKey: ["notifications", user?.id, isAdmin],
    queryFn: () =>
      getNotifications({
        employeeId: isAdmin ? undefined : user?.id,
        isAdmin,
      }),
    enabled: !!user?.id,
  });

  const unreadDbNotifications = notifications.filter((n) => !n.isRead);

  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: getProducts,
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ["employeeWarehouses", isAdmin ? "all" : "employee", user?.id],
    queryFn: () => getEmployeeWarehouses(isAdmin ? undefined : user?.id),
    enabled: !!user?.id,
  });

  const { data: externalPurchases = [] } = useQuery({
    queryKey: ["externalPurchases"],
    queryFn: () => getExternalPurchases(),
    enabled: !!canManagePurchases,
  });
  const pendingExternalPurchases = externalPurchases.filter((p) => isExternalPurchaseAwaitingApproval(p.status));

  const { warehouseLowStockAll, employeeLowStockBlocks, activeLowStockKeys } = useMemo(() => {
    const warehouseLowStockAll = isAdmin
      ? products.filter((p) => {
          const min = Number(p.minStock) || 0;
          const stock = Number(p.stock) || 0;
          return min > 0 && stock <= min;
        })
      : [];

    const productMinStockMap = Object.fromEntries(
      products.map((p: any) => [String(p.id), Number(p.minStock) || 0])
    );

    const relevantWarehouses = isAdmin
      ? warehouses
      : warehouses.filter((w: any) => String(w.id) === String(user?.id));

    const activeKeys = new Set<string>();
    warehouseLowStockAll.forEach((p: any) => activeKeys.add(stockAlertKeyMain(p.id)));

    const blocks: {
      warehouseId: string;
      employeeName: string;
      items: { productId: string; name: string; quantity: number }[];
    }[] = [];

    relevantWarehouses.forEach((wh: any) => {
      const items = (wh.products || []).filter((p: any) => {
        if (p.status === "sold") return false;
        const qty = Number(p.quantity) || 0;
        if (qty <= 0) return false;
        const min = productMinStockMap[String(p.productId)] ?? FALLBACK_MIN_STOCK;
        return min > 0 && qty <= min;
      });
      if (items.length > 0) {
        items.forEach((p: any) =>
          activeKeys.add(stockAlertKeyEmployee(wh.id, p.productId))
        );
        blocks.push({
          warehouseId: String(wh.id),
          employeeName: wh.nameAr || wh.nameEn || wh.employeeName || "—",
          items: items.map((p: any) => ({
            productId: String(p.productId),
            name: p.nameAr || p.nameEn || p.productName || p.name || "—",
            quantity: p.quantity ?? 0,
          })),
        });
      }
    });

    return {
      warehouseLowStockAll,
      employeeLowStockBlocks: blocks,
      activeLowStockKeys: activeKeys,
    };
  }, [isAdmin, products, warehouses, user?.id]);

  const activeKeySignature = useMemo(
    () => [...activeLowStockKeys].sort().join("\0"),
    [activeLowStockKeys]
  );

  const [dismissedStockKeys, setDismissedStockKeys] = useState<Set<string>>(() =>
    typeof window !== "undefined" ? loadDismissedStockAlertKeys() : new Set()
  );

  useEffect(() => {
    setDismissedStockKeys((prev) => {
      const pruned = pruneDismissedAgainstActiveKeys(prev, activeLowStockKeys);
      if (pruned.size === prev.size && [...pruned].every((k) => prev.has(k))) return prev;
      saveDismissedStockAlertKeys(pruned);
      return pruned;
    });
  }, [activeKeySignature, activeLowStockKeys]);

  const dismissStockAlert = useCallback((key: string) => {
    setDismissedStockKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveDismissedStockAlertKeys(next);
      return next;
    });
  }, []);

  const warehouseLowStock = warehouseLowStockAll.filter(
    (p: any) => !dismissedStockKeys.has(stockAlertKeyMain(p.id))
  );

  const employeeLowStock = employeeLowStockBlocks
    .map((block) => ({
      ...block,
      items: block.items.filter(
        (item) =>
          !dismissedStockKeys.has(stockAlertKeyEmployee(block.warehouseId, item.productId))
      ),
    }))
    .filter((b) => b.items.length > 0);

  const totalAlerts =
    warehouseLowStock.length +
    employeeLowStock.reduce((s, e) => s + e.items.length, 0) +
    pendingExternalPurchases.length +
    unreadDbNotifications.length;

  if (totalAlerts === 0) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className={cn(
            "relative h-10 w-10 rounded-full",
            totalAlerts > 0 && "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20"
          )}
        >
          <Bell size={20} />
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1 text-[11px] font-bold text-warning-foreground shadow-sm">
            {totalAlerts > 99 ? "99+" : totalAlerts}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-96 p-0"
        align={language === "ar" ? "start" : "end"}
      >
        <div className="border-b border-border p-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold flex items-center gap-2">
              <AlertTriangle size={18} className="text-warning" />
              {language === "ar" ? "التنبيهات والإشعارات" : "Alerts & Notifications"}
            </h3>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </Button>
          </div>
        </div>
        <ScrollArea className="max-h-80">
          <div className="p-3 space-y-4">
            {pendingExternalPurchases.length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
                  <ShoppingBag size={14} />
                  {language === "ar" ? "شراء خارجي" : "External Purchase"}
                </h4>
                <Link
                  to="/external-purchase"
                  onClick={() => setOpen(false)}
                  className="block py-2 px-3 rounded-lg bg-warning/10 border border-warning/20 hover:bg-warning/20 transition-colors"
                >
                  <span className="text-sm font-medium">
                    {language === "ar"
                      ? `لديك ${pendingExternalPurchases.length} طلب شراء في انتظار الموافقة`
                      : `${pendingExternalPurchases.length} purchase(s) awaiting approval`}
                  </span>
                </Link>
              </div>
            )}
            {unreadDbNotifications.length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
                  <Bell size={14} />
                  {language === "ar" ? "إشعارات النظام" : "System notifications"}
                </h4>
                <ul className="space-y-1.5">
                  {unreadDbNotifications.map((n) => (
                    <li key={n.id}>
                      <Link
                        to={notificationLink(n)}
                        onClick={() => {
                          markReadMutation.mutate(n.id);
                          setOpen(false);
                        }}
                        className="block py-2 px-3 rounded-lg bg-primary/10 border border-primary/20 hover:bg-primary/15 transition-colors text-start"
                      >
                        <span className="text-sm font-medium block">
                          {language === "ar" ? n.titleAr : n.titleEn}
                        </span>
                        <span className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                          {language === "ar" ? n.messageAr : n.messageEn}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {warehouseLowStock.length > 0 && (
              <div>
                <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
                  <Package size={14} />
                  {language === "ar" ? "مخزون المستودع الرئيسي" : "Main Warehouse"}
                </h4>
                <ul className="space-y-1.5">
                  {warehouseLowStock.map((p: any) => {
                    const k = stockAlertKeyMain(p.id);
                    return (
                      <li
                        key={p.id}
                        className="flex items-center gap-2 py-2 ps-3 pe-1 rounded-lg bg-warning/10 border border-warning/20"
                      >
                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <span className="text-sm font-medium truncate">
                            {p.nameAr || p.nameEn || p.name}
                          </span>
                          <span className="text-warning font-bold shrink-0">
                            {p.stock} / {p.minStock ?? 0}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            dismissStockAlert(k);
                          }}
                          title={
                            language === "ar"
                              ? "إخفاء حتى يتحسن المخزون"
                              : "Dismiss until stock recovers"
                          }
                          aria-label={
                            language === "ar"
                              ? "إخفاء حتى يتحسن المخزون"
                              : "Dismiss until stock recovers"
                          }
                        >
                          <X size={16} />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {employeeLowStock.map((emp) => (
              <div key={emp.warehouseId}>
                <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
                  <User size={14} />
                  {emp.employeeName}
                </h4>
                <ul className="space-y-1.5">
                  {emp.items.map((item) => {
                    const k = stockAlertKeyEmployee(emp.warehouseId, item.productId);
                    return (
                      <li
                        key={item.productId}
                        className="flex items-center gap-2 py-2 ps-3 pe-1 rounded-lg bg-warning/10 border border-warning/20"
                      >
                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <span className="text-sm font-medium truncate">{item.name}</span>
                          <span className="text-warning font-bold shrink-0">{item.quantity}</span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            dismissStockAlert(k);
                          }}
                          title={
                            language === "ar"
                              ? "إخفاء حتى يتحسن المخزون"
                              : "Dismiss until stock recovers"
                          }
                          aria-label={
                            language === "ar"
                              ? "إخفاء حتى يتحسن المخزون"
                              : "Dismiss until stock recovers"
                          }
                        >
                          <X size={16} />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </ScrollArea>
        <div className="border-t border-border p-2">
          <a
            href={isAdmin ? "/products" : "/employee-warehouses"}
            className="text-xs text-primary hover:underline block text-center"
            onClick={() => setOpen(false)}
          >
            {language === "ar" ? "عرض التفاصيل" : "View details"}
          </a>
        </div>
      </PopoverContent>
    </Popover>
  );
}
