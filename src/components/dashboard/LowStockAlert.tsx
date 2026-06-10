import { AlertTriangle, Package, User } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getProducts } from "@/api/products";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";

const FALLBACK_MIN_STOCK = 2;

export function LowStockAlert() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: getProducts,
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ['employeeWarehouses', isAdmin ? 'all' : 'employee', user?.id],
    queryFn: () => getEmployeeWarehouses(isAdmin ? undefined : user?.id),
    enabled: !!user?.id,
  });

  const warehouseLowStock = isAdmin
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

  const employeeLowStock: { name: string; items: { name: string; qty: number }[] }[] = [];
  relevantWarehouses.forEach((wh: any) => {
    const items = (wh.products || []).filter((p: any) => {
      if (p.status === "sold") return false;
      const qty = Number(p.quantity) || 0;
      if (qty <= 0) return false;
      const min = productMinStockMap[String(p.productId)] ?? FALLBACK_MIN_STOCK;
      return min > 0 && qty <= min;
    });
    if (items.length > 0) {
      employeeLowStock.push({
        name: wh.nameAr || wh.nameEn || wh.employeeName || "—",
        items: items.map((p: any) => ({
          name: p.nameAr || p.nameEn || p.productName || p.name || "—",
          qty: p.quantity ?? 0,
        })),
      });
    }
  });

  const totalWarehouseAlerts = warehouseLowStock.length;
  const totalEmployeeAlerts = employeeLowStock.reduce((s, e) => s + e.items.length, 0);
  const hasAlerts = totalWarehouseAlerts > 0 || totalEmployeeAlerts > 0;
  const lowStockItems = warehouseLowStock.slice(0, 5);

  if (!hasAlerts) {
    return (
      <div className="glass-card rounded-xl p-6">
        <div className="flex items-center gap-2 mb-6">
          <AlertTriangle className="text-success" size={20} />
          <h3 className="text-lg font-semibold">
            {language === "ar" ? "تنبيهات المخزون" : "Stock Alerts"}
          </h3>
        </div>
        <p className="text-muted-foreground text-center py-4">
          {language === "ar" ? "لا توجد تنبيهات مخزون منخفض" : "No low stock alerts"}
        </p>
      </div>
    );
  }

  return (
    <div className="glass-card rounded-xl p-6">
      <div className="flex items-center gap-2 mb-6">
        <AlertTriangle className="text-warning" size={20} />
        <h3 className="text-lg font-semibold">
          {language === "ar" ? "تنبيهات المخزون المنخفض" : "Low Stock Alerts"}
        </h3>
      </div>
      
      <div className="space-y-4">
        {warehouseLowStock.length > 0 && (
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
              <Package size={14} />
              {language === "ar" ? "مخزون المستودع" : "Warehouse"}
            </h4>
            <div className="space-y-2">
              {lowStockItems.map((item) => (
                <div 
                  key={item.id}
                  className="flex items-center justify-between p-3 rounded-lg bg-warning/10 border border-warning/20"
                >
                  <div>
                    <p className="font-medium text-foreground">{item.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {language === "ar" ? "الحد الأدنى" : "Min"}: {item.minStock} {language === "ar" ? "قطعة" : "pcs"}
                    </p>
                  </div>
                  <div className="text-left">
                    <span className="text-2xl font-bold text-warning">{item.stock}</span>
                    <p className="text-xs text-muted-foreground">{language === "ar" ? "متبقي" : "left"}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {employeeLowStock.map((emp) => (
          <div key={emp.name}>
            <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-1">
              <User size={14} />
              {emp.name}
            </h4>
            <div className="space-y-2">
              {emp.items.slice(0, 5).map((item, idx) => (
                <div 
                  key={idx}
                  className="flex items-center justify-between p-3 rounded-lg bg-warning/10 border border-warning/20"
                >
                  <p className="font-medium text-foreground">{item.name}</p>
                  <span className="text-warning font-bold">{item.qty} {language === "ar" ? "قطعة" : "pcs"}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
