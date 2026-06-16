import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, PackageX, Search, Calendar, Download, Plus, X } from "lucide-react";
import PageWrapper from "@/components/PageWrapper";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDamageRecords, createDamageFromProduct, createDamageFromEmployeeStock, type DamageRecord } from "@/api/damageRecords";
import { getProducts } from "@/api/products";
import { getEmployees } from "@/api/employees";
import { getSellerAvailableProducts } from "@/api/lostItems";
import { pickEmployeeDisplayName } from "@/lib/employeeDisplayName";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { SearchableSelect } from "@/components/SearchableSelect";
import { format } from "date-fns";
import { toast } from "sonner";
import { API_BASE_URL } from "@/api/config";

const DEFECT_REASONS = [
  { value: "سوء تخزين", labelAr: "سوء تخزين", labelEn: "Poor storage" },
  { value: "كسر", labelAr: "كسر", labelEn: "Breakage" },
  { value: "انتهاء صلاحية", labelAr: "انتهاء صلاحية", labelEn: "Expired" },
  { value: "عيب مصنع", labelAr: "عيب مصنع", labelEn: "Manufacturing defect" },
  { value: "أخرى", labelAr: "أخرى", labelEn: "Other" },
];

const sourceLabel = (row: DamageRecord, ar: boolean) => {
  if (row.sourceType === "Return") {
    return ar ? `مرتجع #${row.sourceId || "—"}` : `Return #${row.sourceId || "—"}`;
  }
  if (row.sourceType === "Sale") {
    return ar ? `استبدال فاتورة #${row.sourceId || "—"}` : `Exchange sale #${row.sourceId || "—"}`;
  }
  if (row.sourceType === "EmployeeWarehouse") {
    return ar ? `مستودع موظف #${row.sourceId || "—"}` : `Employee warehouse #${row.sourceId || "—"}`;
  }
  return ar ? "منتج / مخزون رئيسي" : "Product / main stock";
};

type DamageProductOption = {
  id: string;
  name: string;
  stock: number;
};

export default function DamageWarehouse() {
  const { language } = useLanguage();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const isRTL = language === "ar";
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [exporting, setExporting] = useState(false);

  // Manual damage modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [damageSource, setDamageSource] = useState<"employee" | "main">("employee");
  const [formSellerId, setFormSellerId] = useState("");
  const [formProductId, setFormProductId] = useState("");
  const [formQuantity, setFormQuantity] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formNotes, setFormNotes] = useState("");

  useEffect(() => {
    if (user?.id) setFormSellerId(String(user.id));
  }, [user?.id]);

  const exportToExcel = async () => {
    setExporting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/damage-records/export`);
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `damage-records-${Date.now()}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(isRTL ? 'تم تصدير البيانات بنجاح' : 'Data exported successfully');
    } catch {
      toast.error(isRTL ? 'فشل تصدير البيانات' : 'Failed to export data');
    } finally {
      setExporting(false);
    }
  };

  const { data: records = [], isLoading, isError, error } = useQuery({
    queryKey: ["damage-records", filterDate],
    queryFn: () =>
      getDamageRecords(filterDate ? { date: filterDate } : undefined),
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: getProducts,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: getEmployees,
    enabled: isAdmin,
  });

  const effectiveSellerId = isAdmin ? formSellerId : String(user?.id || "");

  const { data: sellerProducts = [] } = useQuery({
    queryKey: ["seller-available-products", "damage", effectiveSellerId],
    queryFn: () => getSellerAvailableProducts(effectiveSellerId),
    enabled: damageSource === "employee" && !!effectiveSellerId,
  });

  const sellerDisplayName = useMemo(() => {
    if (!effectiveSellerId) return "";
    const emp = employees.find((e) => String(e.id) === effectiveSellerId);
    if (emp) return pickEmployeeDisplayName(emp.name, emp.username);
    if (!isAdmin && user) return pickEmployeeDisplayName(user.name, user.username);
    return "";
  }, [effectiveSellerId, employees, isAdmin, user]);

  const damageProductOptions = useMemo((): DamageProductOption[] => {
    if (damageSource === "main" && isAdmin) {
      return products
        .map((p) => ({
          id: String(p.id),
          name: p.name,
          stock: Number(p.stock) || 0,
        }))
        .filter((p) => p.stock > 0)
        .sort((a, b) => a.name.localeCompare(b.name, "ar"));
    }
    return sellerProducts
      .map((p) => ({
        id: String(p.id),
        name: p.name || String(p.id),
        stock: Number(p.availableStock) || 0,
      }))
      .filter((p) => p.stock > 0)
      .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  }, [damageSource, isAdmin, products, sellerProducts]);

  const createMutation = useMutation({
    mutationFn: async (payload: { productId: string; quantity: number; reason: string; notes?: string }) => {
      if (damageSource === "main" && isAdmin) {
        return createDamageFromProduct(payload);
      }
      const sellerId = isAdmin ? formSellerId : String(user?.id || "");
      if (!sellerId) throw new Error(isRTL ? "يرجى اختيار البائع" : "Please select a seller");
      const actorName = pickEmployeeDisplayName(user?.name, user?.username);
      return createDamageFromEmployeeStock({
        ...payload,
        employeeId: sellerId,
        employeeName: sellerDisplayName || actorName,
        createdBy: actorName,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["damage-records"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      toast.success(isRTL ? "تم تسجيل المادة التالفة وخصمها من المخزن بنجاح" : "Defective item recorded and deducted from stock");
      setIsModalOpen(false);
      resetForm();
    },
    onError: (error) => {
      console.error("Damage record error:", error);
      toast.error(error instanceof Error ? error.message : isRTL ? "فشل تسجيل المادة التالفة" : "Failed to record defective item");
    },
  });

  const resetForm = () => {
    setDamageSource("employee");
    if (user?.id) setFormSellerId(String(user.id));
    setFormProductId("");
    setFormQuantity("");
    setFormReason("");
    setFormNotes("");
  };

  const handleSellerChange = (sellerId: string) => {
    setFormSellerId(sellerId);
    setFormProductId("");
    setFormQuantity("");
  };

  const handleDamageSourceChange = (source: "employee" | "main") => {
    setDamageSource(source);
    setFormProductId("");
    setFormQuantity("");
  };

  const filteredProducts = damageProductOptions;

  const selectedProduct = damageProductOptions.find((p) => p.id === formProductId);

  const handleSubmit = () => {
    if (!formProductId) {
      toast.error(isRTL ? "يرجى اختيار المنتج" : "Please select a product");
      return;
    }
    const qty = Number(formQuantity);
    if (!qty || qty <= 0) {
      toast.error(isRTL ? "يرجى إدخال كمية صالحة" : "Please enter a valid quantity");
      return;
    }
    if (!effectiveSellerId && damageSource === "employee") {
      toast.error(isRTL ? "يرجى اختيار البائع" : "Please select a seller");
      return;
    }
    if (selectedProduct && qty > selectedProduct.stock) {
      const stockLabel =
        damageSource === "main"
          ? isRTL ? "المخزون الرئيسي" : "main stock"
          : isRTL ? "مستودع البائع" : "seller warehouse";
      toast.error(
        isRTL
          ? `الكمية أكبر من المتوفر في ${stockLabel} (${selectedProduct.stock})`
          : `Quantity exceeds available stock in ${stockLabel} (${selectedProduct.stock})`
      );
      return;
    }
    if (!formReason) {
      toast.error(isRTL ? "يرجى تحديد سبب الإتلاف" : "Please select a defect reason");
      return;
    }
    createMutation.mutate({
      productId: formProductId,
      quantity: qty,
      reason: formReason,
      notes: formNotes || undefined,
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        String(r.productName || "").toLowerCase().includes(q) ||
        String(r.productId).includes(q) ||
        String(r.reason || "").toLowerCase().includes(q) ||
        String(r.createdBy || "").toLowerCase().includes(q)
    );
  }, [records, search]);

  const totals = useMemo(() => {
    let qty = 0;
    let value = 0;
    for (const r of filtered) {
      qty += Number(r.quantity) || 0;
      value += Number(r.total) || 0;
    }
    return { qty, value: Math.round(value * 100) / 100 };
  }, [filtered]);

  return (
    <PageWrapper>
      <div className="app-page-header">
        <div className="flex items-center gap-3">
          <div className="app-icon-badge app-icon-badge--destructive">
            <PackageX size={22} />
          </div>
          <div>
            <h1 className="app-page-title">
              {isRTL ? "مستودع الإتلاف" : "Damage Warehouse"}
            </h1>
            <p className="app-page-subtitle">
              {isRTL
                ? "سجل الأصناف المُتلفة من المخزون أو المرتجعات — لا تعود للبيع"
                : "Items written off from stock or returns — not returned to sellable inventory"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-2 sm:mt-0">
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setIsModalOpen(true)}
            className="gap-2"
          >
            <Plus size={16} />
            {isRTL ? "إضافة مادة تالفة" : "Add Defective Item"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportToExcel}
            disabled={exporting}
            className="gap-2"
          >
            <Download size={16} />
            {exporting
              ? (isRTL ? 'جاري التصدير...' : 'Exporting...')
              : (isRTL ? 'تصدير Excel' : 'Export to Excel')}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "عدد العمليات" : "Operations"}</p>
          <p className="text-2xl font-bold mt-1">{filtered.length}</p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "إجمالي الكميات" : "Total quantity"}</p>
          <p className="text-2xl font-bold mt-1">{totals.qty}</p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">{isRTL ? "قيمة تقديرية" : "Est. value"}</p>
          <p className="text-2xl font-bold mt-1">{totals.value} {isRTL ? "د.أ" : "JD"}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 -translate-y-1/2 start-3 text-muted-foreground" size={18} />
          <Input
            className="ps-10"
            placeholder={isRTL ? "بحث بالمنتج أو السبب..." : "Search product or reason..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="relative w-full sm:w-48">
          <Calendar className="absolute top-1/2 -translate-y-1/2 start-3 text-muted-foreground" size={18} />
          <Input
            type="date"
            className="ps-10"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
          />
        </div>
      </div>

      {isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 flex gap-2 text-destructive">
          <AlertTriangle size={20} />
          <span>{error instanceof Error ? error.message : "Error"}</span>
        </div>
      )}

      {/* Add Defective Item Modal */}
      <Dialog open={isModalOpen} onOpenChange={(open) => { setIsModalOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{isRTL ? "إضافة مادة تالفة يدوي" : "Add Defective Item Manually"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            {isAdmin && (
              <div>
                <Label>{isRTL ? "مصدر الإتلاف" : "Damage source"}</Label>
                <Select
                  value={damageSource}
                  onValueChange={(v) => handleDamageSourceChange(v as "employee" | "main")}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="employee">
                      {isRTL ? "مستودع البائع" : "Seller warehouse"}
                    </SelectItem>
                    <SelectItem value="main">
                      {isRTL ? "المخزون الرئيسي" : "Main stock"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {(damageSource === "employee" || !isAdmin) && (
              <div>
                <Label>{isRTL ? "البائع" : "Seller"}</Label>
                {isAdmin ? (
                  <Select value={formSellerId} onValueChange={handleSellerChange}>
                    <SelectTrigger className="mt-1" dir={isRTL ? "rtl" : "ltr"}>
                      <SelectValue placeholder={isRTL ? "اختر البائع..." : "Select seller..."} />
                    </SelectTrigger>
                    <SelectContent>
                      {employees.map((emp) => (
                        <SelectItem key={emp.id} value={String(emp.id)}>
                          {pickEmployeeDisplayName(emp.name, emp.username)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    className="mt-1 bg-muted"
                    value={sellerDisplayName}
                    readOnly
                    disabled
                    dir="auto"
                  />
                )}
              </div>
            )}

            <div>
              <Label>
                {isRTL
                  ? damageSource === "main"
                    ? "المنتج (المخزون الرئيسي)"
                    : "المنتج (مستودع البائع)"
                  : damageSource === "main"
                    ? "Product (main stock)"
                    : "Product (seller warehouse)"}
              </Label>
              <SearchableSelect
                className="mt-1"
                dir={isRTL ? "rtl" : "ltr"}
                value={formProductId}
                onValueChange={setFormProductId}
                placeholder={isRTL ? "اختر المنتج..." : "Select product..."}
                searchPlaceholder={isRTL ? "ابحث عن منتج..." : "Search product..."}
                emptyText={isRTL ? "لا توجد نتائج" : "No results"}
                disabled={damageSource === "employee" && !effectiveSellerId}
                options={filteredProducts.map((p) => ({
                  value: p.id,
                  label: p.name,
                  hint: isRTL ? `متاح: ${p.stock}` : `avail: ${p.stock}`,
                }))}
              />
              {damageSource === "employee" && !effectiveSellerId && (
                <p className="text-xs text-muted-foreground mt-1">
                  {isRTL ? "اختر البائع أولاً" : "Select a seller first"}
                </p>
              )}
              {selectedProduct && (
                <p className="text-xs text-muted-foreground mt-1">
                  {isRTL
                    ? damageSource === "main"
                      ? "المتوفر في المخزون الرئيسي"
                      : "المتوفر في مستودع البائع"
                    : damageSource === "main"
                      ? "Main stock available"
                      : "Seller warehouse available"}
                  : {selectedProduct.stock || 0}
                </p>
              )}
            </div>

            {/* Quantity */}
            <div>
              <Label>{isRTL ? "الكمية التالفة" : "Defective Quantity"}</Label>
              <Input
                type="number"
                min={1}
                max={selectedProduct?.stock || undefined}
                value={formQuantity}
                onChange={(e) => setFormQuantity(e.target.value)}
                placeholder="1"
              />
            </div>

            {/* Reason */}
            <div>
              <Label>{isRTL ? "سبب الإتلاف" : "Defect Reason"}</Label>
              <Select value={formReason} onValueChange={setFormReason}>
                <SelectTrigger>
                  <SelectValue placeholder={isRTL ? "اختر السبب" : "Select reason"} />
                </SelectTrigger>
                <SelectContent>
                  {DEFECT_REASONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {isRTL ? r.labelAr : r.labelEn}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Notes */}
            <div>
              <Label>{isRTL ? "ملاحظات إضافية" : "Additional Notes"} <span className="text-muted-foreground">({isRTL ? "اختياري" : "optional"})</span></Label>
              <Textarea
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder={isRTL ? "ملاحظات..." : "Notes..."}
                rows={3}
              />
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setIsModalOpen(false); resetForm(); }}
              >
                {isRTL ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                onClick={handleSubmit}
                disabled={createMutation.isPending}
              >
                {createMutation.isPending
                  ? (isRTL ? "جاري الحفظ..." : "Saving...")
                  : (isRTL ? "تسجيل الإتلاف" : "Record Damage")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <div className="hidden md:block app-table-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">#</TableHead>
              <TableHead className="text-right">{isRTL ? "الصنف" : "Product"}</TableHead>
              <TableHead className="text-right">{isRTL ? "الكمية" : "Qty"}</TableHead>
              <TableHead className="text-right">{isRTL ? "سعر الوحدة" : "Unit"}</TableHead>
              <TableHead className="text-right">{isRTL ? "الإجمالي" : "Total"}</TableHead>
              <TableHead className="text-right">{isRTL ? "السبب" : "Reason"}</TableHead>
              <TableHead className="text-right">{isRTL ? "المصدر" : "Source"}</TableHead>
              <TableHead className="text-right">{isRTL ? "بواسطة" : "By"}</TableHead>
              <TableHead className="text-right">{isRTL ? "التاريخ" : "Date"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {isRTL ? "جاري التحميل..." : "Loading..."}
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {isRTL ? "لا توجد سجلات إتلاف" : "No damage records"}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.id}</TableCell>
                  <TableCell className="font-medium">{row.productName || row.productId}</TableCell>
                  <TableCell>{row.quantity}</TableCell>
                  <TableCell>{row.unitPrice}</TableCell>
                  <TableCell>{row.total}</TableCell>
                  <TableCell>{row.reason || "—"}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{sourceLabel(row, isRTL)}</Badge>
                  </TableCell>
                  <TableCell>{row.createdBy || "—"}</TableCell>
                  <TableCell>
                    {row.createdAt
                      ? format(new Date(row.createdAt), "yyyy-MM-dd HH:mm")
                      : "—"}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden space-y-3">
        {isLoading ? (
          <p className="text-center py-8 text-muted-foreground">{isRTL ? "جاري التحميل..." : "Loading..."}</p>
        ) : filtered.length === 0 ? (
          <p className="text-center py-8 text-muted-foreground">{isRTL ? "لا توجد سجلات إتلاف" : "No damage records"}</p>
        ) : (
          filtered.map((row) => (
            <div key={row.id} className="rounded-xl border bg-card p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{row.productName || row.productId}</p>
                  <p className="text-xs text-muted-foreground">#{row.id}</p>
                </div>
                <Badge variant="outline" className="shrink-0">{sourceLabel(row, isRTL)}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-xs text-muted-foreground">{isRTL ? "الكمية" : "Qty"}</p>
                  <p className="font-semibold">{row.quantity}</p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-xs text-muted-foreground">{isRTL ? "الإجمالي" : "Total"}</p>
                  <p className="font-semibold">{row.total}</p>
                </div>
                <div className="rounded-lg bg-destructive/5 p-2 col-span-2">
                  <p className="text-xs text-muted-foreground">{isRTL ? "السبب" : "Reason"}</p>
                  <p className="font-medium">{row.reason || "—"}</p>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground border-t pt-2">
                <span>{row.createdBy || "—"}</span>
                <span>
                  {row.createdAt ? format(new Date(row.createdAt), "yyyy-MM-dd HH:mm") : "—"}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </PageWrapper>
  );
}
