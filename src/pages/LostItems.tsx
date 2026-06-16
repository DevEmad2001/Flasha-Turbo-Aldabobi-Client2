import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, SearchX, FileDown } from "lucide-react";
import { exportExcelFile } from "@/lib/exportExcel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import {
  getLostItems,
  createLostItem,
  updateLostItem,
  deleteLostItem,
  getSellerAvailableProducts,
  LostItem,
  StatusUpdatePayload,
  SellerAvailableProduct,
} from "@/api/lostItems";
import { getEmployees } from "@/api/employees";
import { getProducts } from "@/api/products";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";
import { SearchableSelect } from "@/components/SearchableSelect";
import { pickEmployeeDisplayName } from "@/lib/employeeDisplayName";

const LostItemsPage = () => {
  const { t, isRTL } = useLanguage();
  const { toast } = useToast();
  const { hasPermission, user } = useAuth();
  const queryClient = useQueryClient();
  const canView = hasPermission("view_lost_items") || hasPermission("manage_lost_items");
  const canCreate = hasPermission("create_lost_items") || hasPermission("manage_lost_items");
  const canEdit = hasPermission("edit_lost_items") || hasPermission("manage_lost_items");
  const canDelete = hasPermission("delete_lost_items") || hasPermission("manage_lost_items");
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";

  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<LostItem | null>(null);
  const [formSellerId, setFormSellerId] = useState("");
  const [formProductId, setFormProductId] = useState("");
  const [formProductName, setFormProductName] = useState("");
  const [formQuantity, setFormQuantity] = useState(1);
  const [formDateLost, setFormDateLost] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formCostPrice, setFormCostPrice] = useState(0);
  const [formSalePrice, setFormSalePrice] = useState(0);
  const [formMaxQty, setFormMaxQty] = useState(0);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [statusConfirmItem, setStatusConfirmItem] = useState<LostItem | null>(null);
  const [restockSellerId, setRestockSellerId] = useState("");

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["lost-items"],
    queryFn: getLostItems,
    enabled: canView,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: getEmployees,
    enabled: canView,
  });

  const { data: mainProducts = [] } = useQuery({
    queryKey: ["products", "lost-items-main"],
    queryFn: getProducts,
    enabled: canView && canCreate && isAdmin,
  });

  const { data: sellerProducts = [] } = useQuery({
    queryKey: ["seller-available-products", formSellerId],
    queryFn: () => getSellerAvailableProducts(formSellerId),
    enabled: canView && canCreate && !isAdmin && !!formSellerId,
  });

  const createMutation = useMutation({
    mutationFn: (data: {
      productId: string;
      productName: string;
      quantity: number;
      dateLost: string;
      notes: string;
      createdBy: string;
      employeeId: string;
      employeeName: string;
      mainStock?: boolean;
    }) => createLostItem(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lost-items"] });
      queryClient.invalidateQueries({ queryKey: ["seller-available-products"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم خصم الكمية من مستودع البائع وتسجيل المفقود", "Quantity deducted from seller warehouse and lost item recorded"),
      });
      setIsAddOpen(false);
      resetForm();
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: error.message,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; fields: Partial<LostItem> }) =>
      updateLostItem(data.id, data.fields),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lost-items"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم تحديث العنصر المفقود بنجاح", "Lost item updated successfully"),
      });
      setIsEditOpen(false);
      setSelectedItem(null);
      resetForm();
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: error.message,
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (data: StatusUpdatePayload & { id: string }) => {
      const { id, ...payload } = data;
      return updateLostItem(id, payload);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["lost-items"] });
      const sb = data as unknown as Record<string, unknown>;
      if (sb.stockAdjusted) {
        toast({
          title: t("تمت إعادة المنتج", "Item Restocked"),
          description: t(
            "تم إرجاع المنتج إلى مستودع البائع بنجاح",
            "Item returned to seller warehouse successfully"
          ),
        });
      } else {
        toast({
          title: t("تم", "Success"),
          description: t("تم تحديث حالة العنصر بنجاح", "Item status updated successfully"),
        });
      }
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: error.message,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteLostItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lost-items"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم حذف العنصر المفقود بنجاح", "Lost item deleted successfully"),
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: error.message,
      });
    },
  });

  const defaultSellerId = isAdmin ? "" : String(user?.id || "");

  const resetForm = () => {
    setFormSellerId(defaultSellerId);
    setFormProductId("");
    setFormProductName("");
    setFormQuantity(1);
    setFormDateLost(new Date().toISOString().slice(0, 10));
    setFormNotes("");
    setFormCostPrice(0);
    setFormSalePrice(0);
    setFormMaxQty(0);
  };

  useEffect(() => {
    if (isAddOpen && !isAdmin && user?.id) {
      setFormSellerId(String(user.id));
    }
  }, [isAddOpen, isAdmin, user?.id]);

  const lockedSellerName = useMemo(() => {
    if (!user?.id) return "";
    const emp = employees.find((e) => String(e.id) === String(user.id));
    return pickEmployeeDisplayName(emp?.name, user.name, user.username);
  }, [employees, user]);

  const productSelectOptions = useMemo(() => {
    if (isAdmin) {
      return mainProducts
        .filter((p) => (Number(p.stock) || 0) > 0)
        .map((p) => ({
          value: String(p.id),
          label: p.name || String(p.id),
          hint: `${t("متوفر", "avail")}: ${Number(p.stock) || 0}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "ar"));
    }
    return sellerProducts.map((p: SellerAvailableProduct) => ({
      value: String(p.id),
      label: p.isExternal ? `${p.name || String(p.id)} (${t("خارجي", "External")})` : p.name || String(p.id),
      hint: `${t("متوفر", "avail")}: ${p.availableStock}`,
    }));
  }, [isAdmin, mainProducts, sellerProducts, t]);

  const handleSellerChange = (value: string) => {
    setFormSellerId(value);
    setFormProductId("");
    setFormProductName("");
    setFormCostPrice(0);
    setFormSalePrice(0);
    setFormMaxQty(0);
    setFormQuantity(1);
  };

  const handleProductChange = (value: string) => {
    setFormProductId(value);
    if (isAdmin) {
      const prod = mainProducts.find((p) => String(p.id) === value);
      if (prod) {
        setFormProductName(prod.name || value);
        setFormCostPrice(Number(prod.cost) || 0);
        setFormSalePrice(Number(prod.price) || 0);
        setFormMaxQty(Number(prod.stock) || 0);
        setFormQuantity(Math.min(formQuantity, Number(prod.stock) || 1));
      } else {
        setFormProductName(value);
        setFormCostPrice(0);
        setFormSalePrice(0);
        setFormMaxQty(0);
      }
      return;
    }
    const prod = sellerProducts.find((p: SellerAvailableProduct) => String(p.id) === value);
    if (prod) {
      setFormProductName(prod.name || value);
      setFormCostPrice(Number(prod.cost) || 0);
      setFormSalePrice(Number(prod.price) || 0);
      setFormMaxQty(Number(prod.availableStock) || 0);
      setFormQuantity(Math.min(formQuantity, Number(prod.availableStock) || 1));
    } else {
      setFormProductName(value);
      setFormCostPrice(0);
      setFormSalePrice(0);
      setFormMaxQty(0);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProductId.trim() || !formProductName.trim()) return;
    if (!isAdmin && !formSellerId.trim()) return;
    if (formQuantity <= 0 || (formMaxQty > 0 && formQuantity > formMaxQty)) {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: isAdmin
          ? t("الكمية أكبر من المتوفر في المخزون الرئيسي", "Quantity exceeds main stock")
          : t("الكمية أكبر من المتوفر في مستودع البائع", "Quantity exceeds seller warehouse stock"),
      });
      return;
    }
    const sellerId = isAdmin ? "" : String(user?.id || formSellerId);
    const seller = employees.find((emp) => String(emp.id) === sellerId);
    createMutation.mutate({
      productId: formProductId,
      productName: formProductName,
      quantity: formQuantity,
      dateLost: formDateLost || new Date().toISOString().slice(0, 10),
      notes: formNotes,
      createdBy: user?.name || user?.username || "",
      ...(isAdmin
        ? { mainStock: true }
        : {
            employeeId: sellerId,
            employeeName: seller?.name || lockedSellerName || user?.name || "",
          }),
    });
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !formProductId.trim() || !formProductName.trim()) return;
    updateMutation.mutate({
      id: selectedItem.id,
      fields: {
        productId: formProductId,
        productName: formProductName,
        quantity: formQuantity,
        dateLost: formDateLost,
        notes: formNotes,
        employeeId: formSellerId || selectedItem.employeeId,
        employeeName: employees.find((e) => String(e.id) === formSellerId)?.name || selectedItem.employeeName,
      },
    });
  };

  const openEdit = (item: LostItem) => {
    setSelectedItem(item);
    setFormSellerId(item.employeeId || "");
    setFormProductId(item.productId);
    setFormProductName(item.productName);
    setFormQuantity(item.quantity);
    setFormDateLost(item.dateLost?.slice(0, 10) || "");
    setFormNotes(item.notes || "");
    setFormCostPrice(item.costPrice || 0);
    setFormSalePrice(item.salePrice || 0);
    setIsEditOpen(true);
  };

  const confirmDelete = (item: LostItem) => {
    const ok = window.confirm(
      t(
        `هل أنت متأكد من حذف العنصر المفقود «${item.productName}»؟`,
        `Delete lost item «${item.productName}»?`
      )
    );
    if (ok) deleteMutation.mutate(item.id);
  };

  const handleStatusChange = (item: LostItem, newStatus: string) => {
    const currentStatus = item.status || "missing";
    if (newStatus === currentStatus) return;

    // Opening the confirmation modal for "Found"
    if (newStatus === "found") {
      setStatusConfirmItem(item);
      setRestockSellerId(item.employeeId || "");
      setStatusConfirmOpen(true);
      return;
    }

    // Reversal: changing from 'found' back to 'missing' → decrements stock
    if (currentStatus === "found") {
      const ok = window.confirm(
        t(
          `سيتم خصم الكمية (${item.quantity}) من مستودع البائع (${item.employeeName || ""}). هل أنت متأكد؟`,
          `Quantity (${item.quantity}) will be deducted from seller warehouse (${item.employeeName || ""}). Are you sure?`
        )
      );
      if (!ok) return;
    }

    statusMutation.mutate({ id: item.id, status: newStatus });
  };

  const handleRestockFromModal = () => {
    if (!statusConfirmItem) return;
    const sellerId = statusConfirmItem.employeeId || restockSellerId;
    if (!sellerId) {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: t("اختر البائع لإرجاع المنتج لمستودعه", "Select the seller to return the item to their warehouse"),
      });
      return;
    }
    const seller = employees.find((e) => String(e.id) === sellerId);
    statusMutation.mutate({
      id: statusConfirmItem.id,
      status: "found",
      action: "restock",
      employeeId: sellerId,
      employeeName: seller?.name || statusConfirmItem.employeeName,
    });
    setStatusConfirmOpen(false);
    setStatusConfirmItem(null);
    setRestockSellerId("");
  };

  const handleDeleteFromModal = () => {
    if (!statusConfirmItem) return;
    deleteMutation.mutate(statusConfirmItem.id);
    setStatusConfirmOpen(false);
    setStatusConfirmItem(null);
  };

  const filteredItems = items.filter((i) => {
    const matchSearch =
      !searchTerm ||
      i.productName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      i.productId?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      i.notes?.toLowerCase().includes(searchTerm.toLowerCase());
    const itemDate = i.dateLost?.slice(0, 10) || "";
    const matchDateFrom = !dateFrom || itemDate >= dateFrom;
    const matchDateTo = !dateTo || itemDate <= dateTo;
    return matchSearch && matchDateFrom && matchDateTo;
  });

  const exportToExcel = async () => {
    if (filteredItems.length === 0) {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: t("لا توجد عناصر للتصدير", "No items to export"),
      });
      return;
    }
    const statusLabel = (s: string | undefined) => {
      return s === "found" ? t("وجدته", "Found") : t("مفقود", "Missing");
    };

    const exportData = filteredItems.map((item) => ({
      [t("اسم المنتج", "Product Name")]: item.productName,
      [t("البائع", "Seller")]: item.employeeName || "-",
      [t("الكمية", "Quantity")]: item.quantity,
      [t("سعر التكلفة", "Cost Price")]: item.costPrice ?? "-",
      [t("إجمالي التكلفة", "Total Cost")]: item.costPrice != null ? (item.costPrice * item.quantity).toFixed(2) : "-",
      [t("سعر البيع", "Sale Price")]: item.salePrice ?? "-",
      [t("إجمالي البيع", "Total Sale")]: item.salePrice != null ? (item.salePrice * item.quantity).toFixed(2) : "-",
      [t("الحالة", "Status")]: statusLabel(item.status),
      [t("تاريخ الفقدان", "Date Lost")]: item.dateLost
        ? new Date(item.dateLost).toLocaleDateString()
        : "-",
      [t("ملاحظات", "Notes")]: item.notes || "-",
      [t("المسجل بواسطة", "Created By")]: item.createdBy,
      [t("تاريخ التسجيل", "Created At")]: item.createdAt
        ? new Date(item.createdAt).toLocaleString()
        : "-",
    }));
    await exportExcelFile(
      [{ name: t("العناصر المفقودة", "Lost Items"), rows: exportData, columnWidth: 30 }],
      `FLASHA_LostItems_${new Date().toISOString().split("T")[0]}.xlsx`
    );
    toast({
      title: t("تم", "Success"),
      description: t("تم تصدير الملف بنجاح", "File exported successfully"),
    });
  };

  if (!canView) {
    return (
      <PageWrapper
        title={t("العناصر المفقودة", "Lost Items")}
        icon={<SearchX className="h-6 w-6 sm:h-7 sm:w-7" />}
      >
        <p className="text-muted-foreground py-8 text-center">
          {t("لا تملك صلاحية الوصول إلى هذه الصفحة", "You do not have permission to access this page")}
        </p>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper
      title={t("العناصر المفقودة", "Lost Items")}
      description={t("تسجيل المفقودات من مستودع البائع مع أسعار التكلفة والبيع", "Track lost items from seller warehouse with cost and sale prices")}
      icon={<SearchX className="h-6 w-6 sm:h-7 sm:w-7" />}
    >
      <div className="mobile-stat-grid-3 mb-4 sm:mb-6">
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">
            {t("إجمالي العناصر المفقودة", "Total Lost Items")}
          </p>
          <p className="text-2xl font-bold mt-1">{items.length}</p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">
            {t("مفقود", "Missing")}
          </p>
          <p className="text-2xl font-bold mt-1 text-amber-500">
            {items.filter((i) => (i.status || "missing") === "missing").length}
          </p>
        </div>
        <div className="stat-card-modern">
          <p className="text-sm text-muted-foreground">
            {t("تم العثور", "Found")}
          </p>
          <p className="text-2xl font-bold mt-1 text-green-600">
            {items.filter((i) => i.status === "found").length}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className={cn("relative flex-1 max-w-sm w-full", isRTL && "max-w-full sm:max-w-sm")}>
            <Search
              className={cn(
                "absolute top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none",
                isRTL ? "right-3" : "left-3"
              )}
            />
            <Input
              placeholder={t("بحث في العناصر المفقودة...", "Search lost items...")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={cn(isRTL ? "pr-10" : "pl-10")}
              dir="auto"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={exportToExcel} className="gap-2 shrink-0">
              <FileDown className="h-4 w-4" />
              {t("تصدير إكسيل", "Export Excel")}
            </Button>
            {canCreate && (
            <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogTrigger asChild>
            <Button onClick={resetForm} size="sm" className="shrink-0 h-8 px-2.5 text-xs gap-1 sm:h-10 sm:px-4 sm:text-sm sm:gap-2">
              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">{t("إضافة", "Add")}</span>
              <span className="hidden sm:inline">{t("إضافة عنصر مفقود", "Add Lost Item")}</span>
            </Button>
          </DialogTrigger>
          <DialogContent dir={isRTL ? "rtl" : "ltr"} className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("عنصر مفقود جديد", "New Lost Item")}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreate}>
              <div className="grid gap-4 py-4">
                {!isAdmin && (
                <div className="grid gap-2">
                  <Label htmlFor="add-seller">{t("البائع", "Seller")}</Label>
                    <Input
                      id="add-seller"
                      value={lockedSellerName}
                      readOnly
                      disabled
                      className="bg-muted"
                      dir="auto"
                    />
                </div>
                )}
                {isAdmin && (
                  <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                    {t("الخصم من المخزون الرئيسي", "Deducted from main warehouse stock")}
                  </div>
                )}
                <div className="grid gap-2">
                  <Label htmlFor="add-product">
                    {isAdmin
                      ? t("المنتج من المخزون الرئيسي", "Product from main stock")
                      : t("المنتج من مستودع البائع", "Product from seller warehouse")}
                  </Label>
                  <SearchableSelect
                    dir={isRTL ? "rtl" : "ltr"}
                    value={formProductId}
                    onValueChange={handleProductChange}
                    disabled={!isAdmin && !formSellerId}
                    placeholder={
                      isAdmin || formSellerId
                        ? t("اختر منتج...", "Select product...")
                        : t("اختر البائع أولاً", "Select seller first")
                    }
                    searchPlaceholder={t("ابحث عن منتج...", "Search product...")}
                    emptyText={t("لا توجد منتجات متاحة", "No available products")}
                    options={productSelectOptions}
                  />
                </div>
                {formProductId && (
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border">
                    <div>
                      <p className="text-xs text-muted-foreground">{t("سعر التكلفة", "Cost Price")}</p>
                      <p className="font-semibold text-destructive">{formCostPrice.toFixed(2)} {t("د.أ", "JD")}</p>
                      <p className="text-xs text-muted-foreground mt-1">{t("المطلوب دفعه", "Amount owed")}: {(formCostPrice * formQuantity).toFixed(2)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">{t("سعر البيع", "Sale Price")}</p>
                      <p className="font-semibold text-primary">{formSalePrice.toFixed(2)} {t("د.أ", "JD")}</p>
                      <p className="text-xs text-muted-foreground mt-1">{t("الإجمالي", "Total")}: {(formSalePrice * formQuantity).toFixed(2)}</p>
                    </div>
                  </div>
                )}
                {formProductName && (
                  <div className="grid gap-2">
                    <Label>{t("اسم المنتج", "Product Name")}</Label>
                    <Input value={formProductName} readOnly className="bg-muted" dir="auto" />
                  </div>
                )}
                <div className="grid gap-2">
                  <Label htmlFor="add-quantity">{t("الكمية", "Quantity")}</Label>
                  <Input
                    id="add-quantity"
                    type="number"
                    min={1}
                    max={formMaxQty > 0 ? formMaxQty : undefined}
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(Number(e.target.value))}
                    required
                  />
                  {formMaxQty > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {isAdmin
                        ? t("المتوفر في المخزون الرئيسي", "Available in main stock")
                        : t("المتوفر في مستودع البائع", "Available in seller warehouse")}
                      : {formMaxQty}
                    </p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="add-date">{t("تاريخ الفقدان", "Date Lost")}</Label>
                  <Input
                    id="add-date"
                    type="date"
                    value={formDateLost}
                    onChange={(e) => setFormDateLost(e.target.value)}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="add-notes">{t("ملاحظات", "Notes")}</Label>
                  <Textarea
                    id="add-notes"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    rows={3}
                    dir="auto"
                  />
                </div>
              </div>
              <DialogFooter className={cn(!isRTL && "sm:justify-end")}>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending
                    ? t("جاري الإضافة...", "Adding...")
                    : t("إضافة", "Add")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
            )}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-[160px]"
              placeholder={t("من تاريخ", "From date")}
            />
            <span className="text-muted-foreground">{t("إلى", "to")}</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-[160px]"
              placeholder={t("إلى تاريخ", "To date")}
            />
            {(dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setDateFrom(""); setDateTo(""); }}
              >
                {t("إلغاء الفلتر", "Clear filter")}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("المنتج", "Product")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("البائع", "Seller")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("الكمية", "Qty")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("التكلفة", "Cost")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("البيع", "Sale")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("تاريخ الفقدان", "Date Lost")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("ملاحظات", "Notes")}
              </TableHead>
              <TableHead className={cn("w-[130px]", isRTL ? "text-right" : "text-left")}>
                {t("الحالة", "Status")}
              </TableHead>
              <TableHead className={cn("w-[100px]", isRTL ? "text-right" : "text-left")}>
                {t("إجراءات", "Actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {t("جاري التحميل...", "Loading...")}
                </TableCell>
              </TableRow>
            ) : filteredItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  {searchTerm
                    ? t("لا توجد نتائج للبحث", "No search results")
                    : t("لا توجد عناصر مفقودة", "No lost items found")}
                </TableCell>
              </TableRow>
            ) : (
              filteredItems.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.productName}</TableCell>
                  <TableCell>
                    {item.employeeName ||
                      employees.find((e) => String(e.id) === String(item.employeeId))?.name ||
                      (String(item.employeeId) === String(user?.id) ? lockedSellerName : "") ||
                      "-"}
                  </TableCell>
                  <TableCell>{item.quantity}</TableCell>
                  <TableCell className="text-destructive font-medium">
                    {item.costPrice != null ? `${(item.costPrice * item.quantity).toFixed(2)}` : "-"}
                  </TableCell>
                  <TableCell className="text-primary font-medium">
                    {item.salePrice != null ? `${(item.salePrice * item.quantity).toFixed(2)}` : "-"}
                  </TableCell>
                  <TableCell>
                    {item.dateLost
                      ? new Date(item.dateLost).toLocaleDateString()
                      : "-"}
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate">
                    {item.notes || "-"}
                  </TableCell>
                  <TableCell>
                    <Select
                      value={item.status || "missing"}
                      onValueChange={(v) => handleStatusChange(item, v)}
                      disabled={statusMutation.isPending || !canEdit}
                    >
                      <SelectTrigger className="w-[130px] h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="missing">{t("مفقود", "Missing")}</SelectItem>
                        <SelectItem value="found">{t("وجدته", "Found")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(item)}
                          title={t("تعديل", "Edit")}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          onClick={() => confirmDelete(item)}
                          title={t("حذف", "Delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {isLoading ? (
          <p className="text-center py-8 text-muted-foreground">{t("جاري التحميل...", "Loading...")}</p>
        ) : filteredItems.length === 0 ? (
          <p className="text-center py-8 text-muted-foreground">
            {searchTerm ? t("لا توجد نتائج للبحث", "No search results") : t("لا توجد عناصر مفقودة", "No lost items found")}
          </p>
        ) : (
          filteredItems.map((item) => (
            <div key={item.id} className="rounded-xl border bg-card p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{item.productName}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {item.employeeName ||
                      employees.find((e) => String(e.id) === String(item.employeeId))?.name ||
                      (String(item.employeeId) === String(user?.id) ? lockedSellerName : "") ||
                      "-"}
                  </p>
                </div>
                <Select
                  value={item.status || "missing"}
                  onValueChange={(v) => handleStatusChange(item, v)}
                  disabled={statusMutation.isPending || !canEdit}
                >
                  <SelectTrigger className="w-[110px] h-8 text-xs shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="missing">{t("مفقود", "Missing")}</SelectItem>
                    <SelectItem value="found">{t("وجدته", "Found")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-xs text-muted-foreground">{t("الكمية", "Qty")}</p>
                  <p className="font-semibold">{item.quantity}</p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <p className="text-xs text-muted-foreground">{t("تاريخ الفقدان", "Date")}</p>
                  <p className="font-semibold text-xs">
                    {item.dateLost ? new Date(item.dateLost).toLocaleDateString() : "-"}
                  </p>
                </div>
                <div className="rounded-lg bg-destructive/5 p-2">
                  <p className="text-xs text-muted-foreground">{t("التكلفة", "Cost")}</p>
                  <p className="font-semibold text-destructive">
                    {item.costPrice != null ? `${(item.costPrice * item.quantity).toFixed(2)}` : "-"}
                  </p>
                </div>
                <div className="rounded-lg bg-primary/5 p-2">
                  <p className="text-xs text-muted-foreground">{t("البيع", "Sale")}</p>
                  <p className="font-semibold text-primary">
                    {item.salePrice != null ? `${(item.salePrice * item.quantity).toFixed(2)}` : "-"}
                  </p>
                </div>
              </div>
              {item.notes && (
                <p className="text-sm text-muted-foreground border-t pt-2">{item.notes}</p>
              )}
              <div className="flex items-center gap-2 border-t pt-2">
                {canEdit && (
                  <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={() => openEdit(item)}>
                    <Pencil className="h-4 w-4" />
                    {t("تعديل", "Edit")}
                  </Button>
                )}
                {canDelete && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => confirmDelete(item)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Dialog open={statusConfirmOpen} onOpenChange={setStatusConfirmOpen}>
        <DialogContent dir={isRTL ? "rtl" : "ltr"} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("تأكيد العثور على العنصر", "Confirm Item Found")}</DialogTitle>
          </DialogHeader>
          <div className="py-4 text-center space-y-2">
            <p className="text-muted-foreground">
              {t("تم العثور على هذا العنصر. اختر الإجراء المناسب:", "Item found. Choose the appropriate action:")}
            </p>
            <p className="font-semibold text-lg">{statusConfirmItem?.productName}</p>
            {!statusConfirmItem?.employeeId && (
              <div className="text-start space-y-2 pt-2">
                <Label>{t("اختر البائع لإرجاع المنتج", "Select seller to return item")}</Label>
                <Select value={restockSellerId} onValueChange={setRestockSellerId}>
                  <SelectTrigger dir={isRTL ? "rtl" : "ltr"}>
                    <SelectValue placeholder={t("اختر البائع...", "Select seller...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((emp) => (
                      <SelectItem key={emp.id} value={String(emp.id)}>
                        {emp.name} ({emp.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {statusConfirmItem && (statusConfirmItem.costPrice != null || statusConfirmItem.salePrice != null) && (
              <div className="text-sm text-muted-foreground space-y-1">
                {statusConfirmItem.employeeName && (
                  <p>{t("البائع", "Seller")}: {statusConfirmItem.employeeName}</p>
                )}
                {statusConfirmItem.costPrice != null && (
                  <p className="text-destructive font-medium">
                    {t("التكلفة المطلوبة", "Cost owed")}: {(statusConfirmItem.costPrice * statusConfirmItem.quantity).toFixed(2)} {t("د.أ", "JD")}
                  </p>
                )}
                {statusConfirmItem.salePrice != null && (
                  <p>{t("سعر البيع", "Sale price")}: {(statusConfirmItem.salePrice * statusConfirmItem.quantity).toFixed(2)} {t("د.أ", "JD")}</p>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3 pb-2">
            <Button
              onClick={handleRestockFromModal}
              className="h-12 text-base gap-2"
              disabled={statusMutation.isPending}
            >
              <span>{t("إرجاع إلى مستودع البائع", "Return to Seller Warehouse")}</span>
              <span className="text-xs opacity-70">
                ({statusConfirmItem?.employeeName || t("البائع", "seller")})
              </span>
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteFromModal}
              className="h-12 text-base gap-2"
              disabled={deleteMutation.isPending}
            >
              <span>{t("حذف من قائمة المفقودات", "Delete from Lost Items List")}</span>
              <span className="text-xs opacity-70">
                ({t("لن تتأثر كمية المخزون", "stock will not be affected")})
              </span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent dir={isRTL ? "rtl" : "ltr"} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("تعديل العنصر المفقود", "Edit Lost Item")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdate}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label>{t("البائع", "Seller")}</Label>
                <Select value={formSellerId} onValueChange={setFormSellerId}>
                  <SelectTrigger dir={isRTL ? "rtl" : "ltr"}>
                    <SelectValue placeholder={t("اختر البائع...", "Select seller...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((emp) => (
                      <SelectItem key={emp.id} value={String(emp.id)}>
                        {emp.name} ({emp.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-product-name">{t("اسم المنتج", "Product Name")}</Label>
                <Input
                  id="edit-product-name"
                  value={formProductName}
                  onChange={(e) => setFormProductName(e.target.value)}
                  dir="auto"
                  required
                />
              </div>
              {(formCostPrice > 0 || formSalePrice > 0) && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("سعر التكلفة", "Cost")}</p>
                    <p className="font-semibold">{formCostPrice.toFixed(2)} × {formQuantity} = {(formCostPrice * formQuantity).toFixed(2)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("سعر البيع", "Sale")}</p>
                    <p className="font-semibold">{formSalePrice.toFixed(2)} × {formQuantity} = {(formSalePrice * formQuantity).toFixed(2)}</p>
                  </div>
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="edit-quantity">{t("الكمية", "Quantity")}</Label>
                <Input
                  id="edit-quantity"
                  type="number"
                  min={1}
                  value={formQuantity}
                  onChange={(e) => setFormQuantity(Number(e.target.value))}
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-date">{t("تاريخ الفقدان", "Date Lost")}</Label>
                <Input
                  id="edit-date"
                  type="date"
                  value={formDateLost}
                  onChange={(e) => setFormDateLost(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-notes">{t("ملاحظات", "Notes")}</Label>
                <Textarea
                  id="edit-notes"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  rows={3}
                  dir="auto"
                />
              </div>
            </div>
            <DialogFooter className={cn(!isRTL && "sm:justify-end")}>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending
                  ? t("جاري الحفظ...", "Saving...")
                  : t("حفظ", "Save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageWrapper>
  );
};

export default LostItemsPage;
