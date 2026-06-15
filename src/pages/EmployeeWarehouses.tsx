import { useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search, Warehouse, Package, ArrowDownToLine, ShoppingCart, ArrowRightLeft, RotateCcw, PackageCheck, Eye, FileSpreadsheet, AlertTriangle, Loader2, Clock, ExternalLink, Receipt } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getDamageRecords, createDamageFromEmployeeStock } from "@/api/damageRecords";
import { getEmployeeWarehouses, getEmployeeRecord, EmployeeWarehouse, WarehouseProduct } from "@/api/employeeWarehouses";
import { ProductImageCarousel } from "@/components/ProductImageCarousel";
import { getProducts, type Product } from "@/api/products";
import { exportExcelFile } from "@/lib/exportExcel";
import { toast } from "sonner";

const defaultProductImages = [
  "https://images.unsplash.com/photo-1585060544812-6b45742d762f?w=400&h=300&fit=crop",
  "https://images.unsplash.com/photo-1601784551446-20c9e07cdbdb?w=400&h=300&fit=crop",
  "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=400&h=300&fit=crop",
  "https://images.unsplash.com/photo-1565849904461-04a58ad377e0?w=400&h=300&fit=crop",
  "https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?w=400&h=300&fit=crop",
  "https://images.unsplash.com/photo-1574944985070-8f3ebc6b79d2?w=400&h=300&fit=crop",
];

const getStableDefaultImage = (seed: string): string => {
  const hash = Math.abs(
    (seed || "").split("").reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
  );
  return defaultProductImages[hash % defaultProductImages.length];
};

interface AggregatedProduct {
  productId: string;
  nameAr: string;
  nameEn: string;
  image: string | null;
  versions?: string[];
  withdrawn: number;
  sold: number;
  suspended: number;
  suspendedSaleIds: string[];
  external: number;
  returned: number;
  transferredOut: number;
  transferredIn: number;
  costPrice?: number;
  sellPrice?: number;
  averagePrice?: number;
  soldTotalValue?: number;
}

function aggregateProducts(
  products: WarehouseProduct[],
  employeeRecord?: { returns?: any[]; transfersOut?: any[]; transfersIn?: any[] } | null
): AggregatedProduct[] {
  const map = new Map<string, AggregatedProduct>();

  for (const p of products) {
    const pid = String(p.productId ?? p.id ?? "");
    const key = pid;
    if (!map.has(key)) {
      map.set(key, {
        productId: key,
        nameAr: p.nameAr ?? p.name ?? "منتج",
        nameEn: p.nameEn ?? p.name ?? "Product",
        image: p.image ?? null,
        withdrawn: 0,
        sold: 0,
        suspended: 0,
        suspendedSaleIds: [],
        external: 0,
        returned: 0,
        transferredOut: 0,
        transferredIn: 0,
        costPrice: undefined,
        sellPrice: undefined,
        averagePrice: undefined,
        soldTotalValue: 0,
      });
    }
    const agg = map.get(key)!;
    if (p.image) agg.image = p.image;
    if (agg.averagePrice == null && p.priceMid != null) agg.averagePrice = Number(p.priceMid);
    if (p.status === "withdrawn") {
      agg.withdrawn += p.quantity ?? 0;
      if (agg.costPrice == null && (p.costPrice ?? p.cost) != null) agg.costPrice = Number(p.costPrice ?? p.cost);
      if (agg.sellPrice == null && (p.priceMid ?? p.priceVip ?? p.priceLow) != null) agg.sellPrice = Number(p.priceMid ?? p.priceVip ?? p.priceLow);
    } else if (p.status === "sold") {
      agg.sold += p.quantity ?? 0;
      const soldPrice = p.soldPrice ?? p.priceMid ?? p.costPrice ?? p.cost ?? 0;
      agg.soldTotalValue = (agg.soldTotalValue ?? 0) + (p.quantity ?? 0) * soldPrice;
      if (agg.costPrice == null && (p.costPrice ?? p.cost) != null) agg.costPrice = Number(p.costPrice ?? p.cost);
    } else if (p.status === "suspended") {
      agg.suspended += p.quantity ?? 0;
      if (p.saleId) {
        const sid = String(p.saleId);
        if (!agg.suspendedSaleIds.includes(sid)) agg.suspendedSaleIds.push(sid);
      }
      if (agg.costPrice == null && (p.costPrice ?? p.cost) != null) agg.costPrice = Number(p.costPrice ?? p.cost);
    } else if (p.status === "external") {
      agg.external += p.quantity ?? 0;
      if (agg.costPrice == null && (p.costPrice ?? p.cost) != null) agg.costPrice = Number(p.costPrice ?? p.cost);
    }
  }

  if (employeeRecord) {
    // يظهر "مرتجع" هنا فقط إذا تم إخراج المنتج من المخزون فعلياً.
    // أما إذا أعيد إلى مستودع الموظف فيعود للمسحوبات ولا نعده مرتجعاً.
    const acceptedReturnStatuses = ['مقبول – تم الإخراج'];
    for (const r of employeeRecord.returns ?? []) {
      if (!acceptedReturnStatuses.includes(r.status)) continue;
      for (const item of r.products ?? []) {
        const pid = String(item.productId ?? "");
        if (!pid) continue;
        if (!map.has(pid)) {
          map.set(pid, {
            productId: pid,
            nameAr: item.productName ?? item.name ?? "منتج",
            nameEn: item.productName ?? item.name ?? "Product",
            image: null,
            withdrawn: 0,
            sold: 0,
            suspended: 0,
            suspendedSaleIds: [],
            external: 0,
            returned: 0,
            transferredOut: 0,
            transferredIn: 0,
            averagePrice: undefined,
          });
        }
        map.get(pid)!.returned += item.quantity ?? 0;
      }
    }
    for (const t of employeeRecord.transfersOut ?? []) {
      for (const item of t.products ?? []) {
        const pid = String(item.productId ?? "");
        if (!pid) continue;
        // لا نُظهر كارد المنتج بناءً على سجل التحويل فقط.
        // التحويلات تُعرض فقط إذا كان المنتج موجودًا فعليًا ضمن مخزون الموظف الحالي (employee_warehouses).
        if (!map.has(pid)) continue;
        map.get(pid)!.transferredOut += item.quantity ?? 0;
      }
    }
    for (const t of employeeRecord.transfersIn ?? []) {
      for (const item of t.products ?? []) {
        const pid = String(item.productId ?? "");
        if (!pid) continue;
        // لا نُنشئ كارد لمجرد وجود تحويل وارد تاريخيًا.
        if (!map.has(pid)) continue;
        map.get(pid)!.transferredIn += item.quantity ?? 0;
      }
    }
  }

  return Array.from(map.values());
}

function SuspendedInvoiceLinks({
  saleIds,
  quantity,
  t,
  onOpenSale,
  variant = "badge",
}: {
  saleIds: string[];
  quantity: number;
  t: (ar: string, en: string) => string;
  onOpenSale: (saleId: string) => void;
  variant?: "badge" | "inline";
}) {
  if (quantity <= 0) return null;

  const label = `${t("معلق", "Suspended")}: ${quantity}`;

  if (saleIds.length === 0) {
    return variant === "badge" ? (
      <Badge className="absolute top-3 end-3 bg-amber-500 text-white shadow-md">{label}</Badge>
    ) : (
      <p className="font-bold text-amber-600">{quantity}</p>
    );
  }

  if (saleIds.length === 1) {
    if (variant === "badge") {
      return (
        <Badge
          className="absolute top-3 end-3 bg-amber-500 text-white shadow-md cursor-pointer hover:bg-amber-600 transition-colors"
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onOpenSale(saleIds[0]);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              onOpenSale(saleIds[0]);
            }
          }}
        >
          {label} · {t("فاتورة", "Invoice")} #{saleIds[0]}
        </Badge>
      );
    }
    return (
      <Button
        type="button"
        variant="link"
        className="h-auto p-0 text-amber-700 font-bold text-base gap-1"
        onClick={() => onOpenSale(saleIds[0])}
      >
        {quantity}
        <ExternalLink size={14} />
        <span className="text-xs font-normal">{t("فاتورة", "Invoice")} #{saleIds[0]}</span>
      </Button>
    );
  }

  if (variant === "badge") {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Badge
            className="absolute top-3 end-3 bg-amber-500 text-white shadow-md cursor-pointer hover:bg-amber-600 transition-colors"
            role="button"
            tabIndex={0}
            onClick={(e) => e.stopPropagation()}
          >
            {label} · {saleIds.length} {t("فواتير", "invoices")}
          </Badge>
        </PopoverTrigger>
        <PopoverContent className="w-56 p-2" align="end" onClick={(e) => e.stopPropagation()}>
          <p className="text-xs text-muted-foreground px-2 py-1">{t("فواتير معلقة", "Suspended invoices")}</p>
          <div className="space-y-1">
            {saleIds.map((id) => (
              <Button
                key={id}
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-2"
                onClick={() => onOpenSale(id)}
              >
                <Receipt size={14} />
                {t("فاتورة", "Invoice")} #{id}
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div className="space-y-2">
      <p className="font-bold text-amber-600">{quantity}</p>
      <div className="flex flex-wrap gap-2">
        {saleIds.map((id) => (
          <Button
            key={id}
            type="button"
            variant="outline"
            size="sm"
            className="gap-1 border-amber-500/30 text-amber-700 hover:bg-amber-500/10"
            onClick={() => onOpenSale(id)}
          >
            <Receipt size={14} />
            {t("فاتورة", "Invoice")} #{id}
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function EmployeeWarehouses() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const currency = t("د.أ", "JD");

  const openSuspendedSale = useCallback(
    (saleId: string) => {
      navigate(`/sales?saleId=${encodeURIComponent(saleId)}`);
    },
    [navigate]
  );

  const { data: allProducts = [] } = useQuery<Product[]>({
    queryKey: ["products"],
    queryFn: getProducts,
  });

  const productMetaById = useMemo(() => {
    const map = new Map<string, { versions?: string[]; image?: string | null; averagePrice?: number | null }>();
    for (const p of allProducts) {
      const id = String(p.id ?? "");
      if (!id) continue;
      map.set(id, {
        versions: Array.isArray(p.versions) ? p.versions : undefined,
        image: p.image ?? null,
        averagePrice: p.priceMid ?? null,
      });
    }
    return map;
  }, [allProducts]);

  const { data: rawWarehouses = [], isLoading, isError } = useQuery<EmployeeWarehouse[]>({
    queryKey: ["employeeWarehouses", "all"],
    queryFn: () => getEmployeeWarehouses(),
  });

  const employeeWarehouses = useMemo(
    () =>
      (rawWarehouses || []).map((w: any) => ({
        id: String(w.id ?? w.employeeId ?? ""),
        employeeId: w.employeeId ?? w.id,
        employeeName: w.employeeName ?? w.nameAr ?? w.nameEn ?? w.name,
        employeeRole: w.employeeRole ?? w.roleAr ?? w.roleEn ?? w.role,
        nameAr: w.nameAr ?? w.employeeName ?? w.name,
        nameEn: w.nameEn ?? w.employeeName ?? w.name,
        roleAr: w.roleAr ?? w.employeeRole ?? w.role,
        roleEn: w.roleEn ?? w.employeeRole ?? w.role,
        products: Array.isArray(w.products) ? w.products : [],
      })),
    [rawWarehouses]
  );

  const filteredEmployees = useMemo(
    () =>
      (employeeWarehouses || []).filter((emp: EmployeeWarehouse) => {
        const nameAr = emp.nameAr ?? emp.employeeName ?? "";
        const nameEn = (emp.nameEn ?? (emp as any).name ?? "").toString().toLowerCase();
        const hasPermission = isAdmin || String(emp.id) === String(user?.id);
        return hasPermission;
      }),
    [employeeWarehouses, isAdmin, user?.id]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeWarehouse | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<AggregatedProduct | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDamageOpen, setIsDamageOpen] = useState(false);
  const [damageQuantity, setDamageQuantity] = useState("1");
  const [damageReason, setDamageReason] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  const queryClient = useQueryClient();

  const effectiveEmployee = useMemo(() => {
    if (isAdmin) return selectedEmployee ?? null;
    const mine = filteredEmployees.find((e) => String(e.id) === String(user?.id));
    return mine ?? null;
  }, [isAdmin, selectedEmployee, filteredEmployees, user?.id]);

  const { data: employeeRecord, isLoading: recordLoading } = useQuery({
    queryKey: ["employeeRecord", effectiveEmployee?.id],
    queryFn: () => getEmployeeRecord(effectiveEmployee!.id),
    enabled: !!effectiveEmployee?.id,
  });

  const { data: employeeDamageRecords = [], isLoading: damageLoading } = useQuery({
    queryKey: ["damage-records", "employee", effectiveEmployee?.id],
    queryFn: () => getDamageRecords({ employeeId: String(effectiveEmployee!.id) }),
    enabled: !!effectiveEmployee?.id,
  });

  const damageMutation = useMutation({
    mutationFn: createDamageFromEmployeeStock,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["damage-records"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      queryClient.invalidateQueries({ queryKey: ["employeeRecord", effectiveEmployee?.id] });
      toast.success(t("تم تسجيل الإتلاف بنجاح", "Damage recorded successfully"));
      setIsDamageOpen(false);
      setIsDetailsOpen(false);
      setDamageQuantity("1");
      setDamageReason("");
      setDamageNotes("");
      setSelectedProduct(null);
    },
    onError: (error: Error) => {
      toast.error(error.message || t("فشل تسجيل الإتلاف", "Failed to record damage"));
    },
  });

  const totalDamageQty = useMemo(
    () => employeeDamageRecords.reduce((sum, r) => sum + (r.quantity || 0), 0),
    [employeeDamageRecords]
  );
  const totalDamageValue = useMemo(
    () => employeeDamageRecords.reduce((sum, r) => sum + (r.total || 0), 0),
    [employeeDamageRecords]
  );

  const aggregatedProducts = useMemo(
    () => {
      const base = aggregateProducts(effectiveEmployee?.products ?? [], employeeRecord);
      return base.map((p) => {
        const meta = productMetaById.get(String(p.productId));
        return {
          ...p,
          image: p.image ?? meta?.image ?? null,
          versions: meta?.versions,
          averagePrice: p.averagePrice ?? meta?.averagePrice ?? undefined,
        };
      });
    },
    [effectiveEmployee?.products, employeeRecord, productMetaById]
  );

  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return aggregatedProducts;
    const q = searchQuery.trim().toLowerCase();
    return aggregatedProducts.filter(
      (p) =>
        (p.nameAr ?? "").toLowerCase().includes(q) ||
        (p.nameEn ?? "").toLowerCase().includes(q)
    );
  }, [aggregatedProducts, searchQuery]);

  const getTotalWithdrawn = (products: WarehouseProduct[]) =>
    products.filter((p) => p.status === "withdrawn").reduce((sum, p) => sum + p.quantity, 0);
  const getTotalSold = (products: WarehouseProduct[]) =>
    products.filter((p) => p.status === "sold").reduce((sum, p) => sum + p.quantity, 0);
  const getTotalSuspended = (products: WarehouseProduct[]) =>
    products.filter((p) => p.status === "suspended").reduce((sum, p) => sum + p.quantity, 0);
  const getTotalExternal = (products: WarehouseProduct[]) =>
    products.filter((p) => p.status === "external").reduce((sum, p) => sum + p.quantity, 0);
  const getTotalRemaining = (products: WarehouseProduct[]) =>
    getTotalWithdrawn(products) + getTotalExternal(products);
  const getTotalValue = (products: WarehouseProduct[]) =>
    products.reduce((sum, p) => sum + ((p.costPrice ?? p.cost ?? 0) * (p.quantity ?? 0)), 0);

  const exportWarehouseToExcel = useCallback(async () => {
    if (!effectiveEmployee) {
      toast.error(t("اختر موظفاً أولاً", "Select an employee first"));
      return;
    }
    if (filteredProducts.length === 0) {
      toast.error(t("لا توجد بيانات للتصدير", "Nothing to export"));
      return;
    }
    const empLabel = t(
      effectiveEmployee.nameAr ?? effectiveEmployee.employeeName ?? "",
      effectiveEmployee.nameEn ?? (effectiveEmployee as any).name ?? ""
    );
    const rows = filteredProducts.map((p) => {
      const avail = (p.withdrawn || 0) + (p.external || 0);
      const row: Record<string, string | number> = {
        [t("الموظف", "Employee")]: empLabel,
        [t("معرف المنتج", "Product ID")]: p.productId,
        [t("اسم المنتج", "Product name")]: t(p.nameAr, p.nameEn),
        [t("متاح", "Available")]: avail,
        [t("مسحوب", "Withdrawn")]: p.withdrawn,
        [t("معلق (فاتورة)", "Suspended (invoice)")]: p.suspended,
        [t("فواتير معلقة", "Suspended invoices")]: p.suspendedSaleIds.join("، ") || "—",
        [t("خارجي", "External")]: p.external,
        [t("مباع", "Sold")]: p.sold,
        [t("مرتجع", "Returned")]: p.returned,
        [t("تحويل صادر", "Transferred out")]: p.transferredOut,
        [t("تحويل وارد", "Transferred in")]: p.transferredIn,
        [t("الإصدارات", "Versions")]: (p.versions || []).join("، ") || "—",
      };
      if (isAdmin) {
        row[t("السعر المتوسط", "Average price")] = p.averagePrice ?? "—";
      }
      return row;
    });
    const safeEmp = empLabel.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40);
    await exportExcelFile(
      [{ name: t("مستودع", "Warehouse"), rows, columnWidth: 22 }],
      `MQ_EmployeeWarehouse_${safeEmp}_${new Date().toISOString().split("T")[0]}.xlsx`
    );
    toast.success(t("تم تصدير Excel", "Excel exported"));
  }, [effectiveEmployee, filteredProducts, t, isAdmin]);

  return (
    <div className="app-page-root space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-4">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-400 shadow-lg relative group">
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            <Warehouse size={28} className="text-white relative z-10" />
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-400 opacity-30 blur-lg -z-10" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {t("مستودعات الموظفين", "Employee Warehouses")}
            </h1>
            <p className="text-muted-foreground">
              {t("إدارة ومتابعة مستودعات الموظفين والبضائع", "Manage and track employee warehouses and goods")}
            </p>
          </div>
        </div>
        {effectiveEmployee && filteredProducts.length > 0 && (
          <Button variant="outline" className="gap-2 shrink-0" onClick={exportWarehouseToExcel}>
            <FileSpreadsheet size={18} />
            {t("تصدير Excel", "Export Excel")}
          </Button>
        )}
      </div>

      {/* Employee selector (Admin only) */}
      {isAdmin && (
        <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
          <Select
            value={selectedEmployee?.id ?? ""}
            onValueChange={(v) =>
              setSelectedEmployee(filteredEmployees.find((e) => e.id === v) ?? null)
            }
          >
            <SelectTrigger className="w-full sm:w-64">
              <SelectValue placeholder={t("اختر موظفاً...", "Select employee...")} />
            </SelectTrigger>
            <SelectContent>
              {filteredEmployees.map((emp) => (
                <SelectItem key={emp.id} value={emp.id}>
                  {t(emp.nameAr ?? emp.employeeName ?? "", emp.nameEn ?? (emp as any).name ?? "")} - {t(emp.roleAr ?? emp.employeeRole ?? "", emp.roleEn ?? emp.employeeRole ?? "")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* For employee: show their warehouse directly. For admin: show after selecting employee */}
      {(!isAdmin && effectiveEmployee) || (isAdmin && effectiveEmployee) ? (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <Card className="border-border/50 border-primary/30 bg-primary/5">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-primary/20">
                  <PackageCheck className="text-primary" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("المتبقية لدي", "My Remaining")}</p>
                  <p className="text-2xl font-bold text-primary">
                    {getTotalRemaining(effectiveEmployee.products || [])}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-primary/10">
                  <Package className="text-primary" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("أنواع المنتجات", "Product Types")}</p>
                  <p className="text-2xl font-bold text-foreground">{aggregatedProducts.length}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-orange-500/10">
                  <ArrowDownToLine className="text-orange-500" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("مسحوبة", "Withdrawn")}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {getTotalWithdrawn(effectiveEmployee.products || [])}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-blue-500/10">
                  <Package className="text-blue-500" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("خارجية", "External")}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {getTotalExternal(effectiveEmployee.products || [])}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-amber-500/10">
                  <Clock className="text-amber-500" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("معلقة (فاتورة)", "Suspended (invoice)")}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {getTotalSuspended(effectiveEmployee.products || [])}
                  </p>
                </div>
              </CardContent>
            </Card>
            <Card className="border-border/50">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="p-3 rounded-xl bg-green-500/10">
                  <ShoppingCart className="text-green-500" size={24} />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{t("مباعة", "Sold")}</p>
                  <p className="text-2xl font-bold text-foreground">
                    {getTotalSold(effectiveEmployee.products || [])}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* جرد الإتلاف */}
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="text-destructive" size={20} />
                  <h3 className="font-semibold">{t("جرد الإتلاف", "Damage Inventory")}</h3>
                </div>
                <div className="flex gap-4 text-sm">
                  <span>{t("الكمية", "Qty")}: <strong>{totalDamageQty}</strong></span>
                  <span>{t("القيمة", "Value")}: <strong>{totalDamageValue.toFixed(2)} {currency}</strong></span>
                </div>
              </div>
              {damageLoading ? (
                <p className="text-sm text-muted-foreground">{t("جاري التحميل...", "Loading...")}</p>
              ) : employeeDamageRecords.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("لا توجد سجلات إتلاف لهذا الموظف", "No damage records for this employee")}</p>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-2">
                  {employeeDamageRecords.slice(0, 10).map((rec) => (
                    <div key={rec.id} className="flex justify-between items-center text-sm bg-background/60 rounded-lg px-3 py-2">
                      <span className="font-medium truncate">{rec.productName}</span>
                      <span className="text-muted-foreground shrink-0 ms-2">
                        {rec.quantity} × {rec.unitPrice?.toFixed(2)} = {rec.total?.toFixed(2)} {currency}
                      </span>
                    </div>
                  ))}
                  {employeeDamageRecords.length > 10 && (
                    <p className="text-xs text-muted-foreground text-center">
                      +{employeeDamageRecords.length - 10} {t("سجلات أخرى", "more records")}
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Search */}
          <div className="relative max-w-md">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
            <Input
              placeholder={t("البحث عن منتج...", "Search for a product...")}
              className="pr-10"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Products Grid - Cards like Products page */}
          {isLoading ? (
            <div className="text-center py-12 text-muted-foreground">
              {t("جاري التحميل...", "Loading...")}
            </div>
          ) : recordLoading && aggregatedProducts.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              {t("جاري التحميل...", "Loading...")}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              {aggregatedProducts.length === 0
                ? t("لا توجد منتجات في هذا المستودع.", "No products in this warehouse.")
                : t("لا توجد نتائج تطابق البحث.", "No results match your search.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 transition-all duration-300">
              {filteredProducts.map((product) => (
                <div
                  key={product.productId}
                  className="glass-card rounded-xl overflow-hidden group border border-border bg-card hover:shadow-lg hover:border-primary/30 transition-all duration-300"
                >
                  <div className="relative h-48 overflow-hidden bg-muted">
                    <ProductImageCarousel
                      image={product.image}
                      alt={t(product.nameAr, product.nameEn)}
                      productId={product.productId}
                      className="w-full h-full"
                    />
                    {(() => {
                      const avail = product.withdrawn + product.external;
                      if (avail <= 0 && product.suspended <= 0) {
                        return (
                          <Badge className="absolute top-3 end-3 bg-destructive text-destructive-foreground shadow-md">
                            {t("غير متوفر", "Unavailable")}
                          </Badge>
                        );
                      }
                      if (avail > 0) {
                        return (
                          <Badge className="absolute top-3 start-3 bg-primary text-primary-foreground">
                            {t("متوفر", "Available")}: {avail}
                          </Badge>
                        );
                      }
                      return null;
                    })()}
                    {product.suspended > 0 && (
                      <SuspendedInvoiceLinks
                        saleIds={product.suspendedSaleIds}
                        quantity={product.suspended}
                        t={t}
                        onOpenSale={openSuspendedSale}
                        variant="badge"
                      />
                    )}
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex items-start gap-2">
                      <Package className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-foreground truncate">
                          {t(product.nameAr, product.nameEn)}
                        </h3>
                        <div className="flex flex-wrap gap-x-2 gap-y-1 mt-1.5 text-xs text-muted-foreground">
                          {isAdmin && product.costPrice != null && (
                            <span>{t("التكلفة", "Cost")}: {product.costPrice} {currency}</span>
                          )}
                          {isAdmin && product.averagePrice != null && (
                            <span>{isAdmin && product.costPrice != null ? "• " : ""}{t("السعر المتوسط", "Average Price")}: {product.averagePrice} {currency}</span>
                          )}
                          {isAdmin && product.sellPrice != null && (
                            <span>• {t("سعر البيع", "Sell Price")}: {product.sellPrice} {currency}</span>
                          )}
                          {product.sold > 0 && (
                            <span>• {t("مباع", "Sold")}: {product.sold}</span>
                          )}
                          {product.suspended > 0 && (
                            <button
                              type="button"
                              className="underline decoration-dotted underline-offset-2 hover:text-amber-700"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (product.suspendedSaleIds.length === 1) {
                                  openSuspendedSale(product.suspendedSaleIds[0]);
                                } else if (product.suspendedSaleIds.length > 1) {
                                  navigate("/sales?suspended=1");
                                }
                              }}
                            >
                              • {t("معلق", "Suspended")}: {product.suspended}
                              {product.suspendedSaleIds.length === 1
                                ? ` (${t("فاتورة", "Invoice")} #${product.suspendedSaleIds[0]})`
                                : product.suspendedSaleIds.length > 1
                                  ? ` (${product.suspendedSaleIds.length} ${t("فواتير", "invoices")})`
                                  : ""}
                            </button>
                          )}
                          {isAdmin && product.sold > 0 && (product.soldTotalValue ?? 0) > 0 && (
                            <span>• {t("إجمالي المبيعات", "Sold Total")}: {product.soldTotalValue} {currency}</span>
                          )}
                        </div>
                      {Array.isArray(product.versions) && product.versions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {product.versions.slice(0, 4).map((v) => (
                            <Badge key={v} variant="secondary" className="text-[11px] py-0.5">
                              {v}
                            </Badge>
                          ))}
                          {product.versions.length > 4 && (
                            <Badge variant="outline" className="text-[11px] py-0.5">
                              +{product.versions.length - 4}
                            </Badge>
                          )}
                        </div>
                      )}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      className="w-full"
                      size="sm"
                      onClick={() => {
                        setSelectedProduct(product);
                        setIsDetailsOpen(true);
                      }}
                    >
                      <Eye size={16} className="ml-2" />
                      {t("عرض التفاصيل", "View Details")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          {isAdmin ? (
            t("اختر موظفاً لعرض مستودعه.", "Select an employee to view their warehouse.")
          ) : (
            t("لا يوجد مستودع خاص بك حالياً.", "You don't have a warehouse at the moment.")
          )}
        </div>
      )}

      {/* Product Details Dialog */}
      <Dialog
        open={isDetailsOpen}
        onOpenChange={(open) => {
          setIsDetailsOpen(open);
          if (!open) setSelectedProduct(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="text-primary" />
              {selectedProduct && t(selectedProduct.nameAr, selectedProduct.nameEn)}
            </DialogTitle>
          </DialogHeader>
          {selectedProduct && (
            <div className="space-y-4">
              <div className="relative h-40 rounded-lg overflow-hidden bg-muted">
                <ProductImageCarousel
                  image={selectedProduct.image}
                  alt={t(selectedProduct.nameAr, selectedProduct.nameEn)}
                  productId={selectedProduct.productId}
                  className="w-full h-full"
                  showArrows={true}
                />
              </div>
              {Array.isArray(selectedProduct.versions) && selectedProduct.versions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">{t("الإصدارات", "Versions")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedProduct.versions.map((v) => (
                      <Badge key={v} variant="secondary">
                        {v}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 flex items-center gap-2 p-3 rounded-lg bg-primary/10 border border-primary/25">
                  <Package className="text-primary shrink-0" size={22} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t("المتاح للبيع", "Available to sell")}</p>
                    <p className="font-bold text-primary text-lg">
                      {(selectedProduct.withdrawn || 0) + (selectedProduct.external || 0)}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t("مسحوب + خارجي — الكمية الظاهرة في المخزون الحالي", "Withdrawn + external — current on-hand stock")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                  <Clock className="text-amber-500 shrink-0" size={20} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-muted-foreground">{t("معلق (فاتورة)", "Suspended (invoice)")}</p>
                    <SuspendedInvoiceLinks
                      saleIds={selectedProduct.suspendedSaleIds}
                      quantity={selectedProduct.suspended}
                      t={t}
                      onOpenSale={openSuspendedSale}
                      variant="inline"
                    />
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t("محجوز على فاتورة معلقة — اضغط لفتح الفاتورة", "Reserved on pending invoice — click to open")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-orange-500/10 border border-orange-500/20">
                  <ArrowDownToLine className="text-orange-500 shrink-0" size={20} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t("مسحوب (مخزون حالي)", "Withdrawn (on hand)")}</p>
                    <p className="font-bold text-orange-600">{selectedProduct.withdrawn}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/20">
                  <ShoppingCart className="text-green-500 shrink-0" size={20} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t("مباع (مكتمل)", "Sold (completed)")}</p>
                    <p className="font-bold text-green-600">{selectedProduct.sold}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-500/10 border border-blue-500/20">
                  <Package className="text-blue-500 shrink-0" size={20} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t("خارجي", "External")}</p>
                    <p className="font-bold text-blue-600">{selectedProduct.external}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                  <RotateCcw className="text-amber-500 shrink-0" size={20} />
                  <div>
                    <p className="text-xs text-muted-foreground">{t("مرتجع", "Returned")}</p>
                    <p className="font-bold text-amber-600">{selectedProduct.returned}</p>
                  </div>
                </div>
                <div className="col-span-2 flex items-center gap-2 p-3 rounded-lg bg-violet-500/10 border border-violet-500/20">
                  <ArrowRightLeft className="text-violet-500 shrink-0" size={20} />
                  <div className="flex-1">
                    <p className="text-xs text-muted-foreground">{t("محوّل منه / إليه", "Transferred Out / In")}</p>
                    <p className="font-bold text-violet-600">
                      {selectedProduct.transferredOut} / {selectedProduct.transferredIn}
                    </p>
                  </div>
                </div>
                {(isAdmin && (selectedProduct.averagePrice != null || selectedProduct.costPrice != null || selectedProduct.sellPrice != null || selectedProduct.sold > 0)) && (
                  <div className="col-span-2 flex flex-wrap gap-3 p-3 rounded-lg bg-muted/50 border border-border">
                    {isAdmin && selectedProduct.costPrice != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("التكلفة", "Cost")}</p>
                        <p className="font-semibold">{selectedProduct.costPrice} {currency}</p>
                      </div>
                    )}
                    {isAdmin && selectedProduct.averagePrice != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("السعر المتوسط", "Average Price")}</p>
                        <p className="font-semibold text-primary">{selectedProduct.averagePrice} {currency}</p>
                      </div>
                    )}
                    {isAdmin && selectedProduct.sellPrice != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("سعر البيع", "Sell Price")}</p>
                        <p className="font-semibold">{selectedProduct.sellPrice} {currency}</p>
                      </div>
                    )}
                    {isAdmin && selectedProduct.sold > 0 && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("كم مباع", "Qty Sold")}</p>
                        <p className="font-semibold">{selectedProduct.sold}</p>
                      </div>
                    )}
                    {isAdmin && selectedProduct.sold > 0 && (selectedProduct.soldTotalValue ?? 0) > 0 && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("إجمالي المبيعات", "Sold Total")}</p>
                        <p className="font-semibold text-green-600">{selectedProduct.soldTotalValue} {currency}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {(() => {
                const avail = (selectedProduct.withdrawn || 0) + (selectedProduct.external || 0);
                if (avail <= 0) return null;
                return (
                  <Button
                    variant="destructive"
                    className="w-full gap-2"
                    onClick={() => {
                      setDamageQuantity("1");
                      setDamageReason("");
                      setDamageNotes("");
                      setIsDamageOpen(true);
                    }}
                  >
                    <AlertTriangle size={16} />
                    {t("إتلاف من المستودع", "Dispose from Warehouse")}
                  </Button>
                );
              })()}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Damage Dialog */}
      <Dialog open={isDamageOpen} onOpenChange={setIsDamageOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle size={18} />
              {t("إتلاف منتج", "Dispose Product")}
            </DialogTitle>
          </DialogHeader>
          {selectedProduct && effectiveEmployee && (
            <div className="space-y-4">
              <p className="text-sm font-medium">{t(selectedProduct.nameAr, selectedProduct.nameEn)}</p>
              <p className="text-xs text-muted-foreground">
                {t("المتاح", "Available")}: {(selectedProduct.withdrawn || 0) + (selectedProduct.external || 0)}
              </p>
              <div className="space-y-2">
                <Label>{t("الكمية", "Quantity")}</Label>
                <Input
                  type="number"
                  min={1}
                  max={(selectedProduct.withdrawn || 0) + (selectedProduct.external || 0)}
                  value={damageQuantity}
                  onChange={(e) => setDamageQuantity(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("سبب الإتلاف", "Reason")} *</Label>
                <Input
                  value={damageReason}
                  onChange={(e) => setDamageReason(e.target.value)}
                  placeholder={t("مثال: تالف، كسر...", "e.g. damaged, broken...")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("ملاحظات", "Notes")}</Label>
                <Textarea
                  value={damageNotes}
                  onChange={(e) => setDamageNotes(e.target.value)}
                  rows={2}
                />
              </div>
              <DialogFooter>
                <Button
                  variant="destructive"
                  disabled={damageMutation.isPending}
                  onClick={() => {
                    const qty = parseInt(damageQuantity, 10);
                    const maxAvail = (selectedProduct.withdrawn || 0) + (selectedProduct.external || 0);
                    if (!Number.isFinite(qty) || qty <= 0 || qty > maxAvail) {
                      toast.error(t("أدخل كمية صحيحة", "Enter a valid quantity"));
                      return;
                    }
                    if (!damageReason.trim()) {
                      toast.error(t("سبب الإتلاف مطلوب", "Damage reason is required"));
                      return;
                    }
                    damageMutation.mutate({
                      employeeId: String(effectiveEmployee.id),
                      employeeName: effectiveEmployee.employeeName || effectiveEmployee.nameAr,
                      productId: selectedProduct.productId,
                      quantity: qty,
                      reason: damageReason.trim(),
                      notes: damageNotes.trim() || undefined,
                      createdBy: user?.name || user?.username,
                    });
                  }}
                >
                  {damageMutation.isPending ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    t("تأكيد الإتلاف", "Confirm Disposal")
                  )}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
