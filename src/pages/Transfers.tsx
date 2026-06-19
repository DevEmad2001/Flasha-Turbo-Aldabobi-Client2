import { useState, useMemo, useCallback } from "react";
import { ProductVersionsPopover, ColoredVersionsList } from "@/components/ProductVersionsPopover";
import { Plus, Search, ArrowLeftRight, ArrowRight, Package, User, Check, X, Eye, AlertCircle, Tag, Trash2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts } from "@/api/products";
import { getEmployees } from "@/api/employees";
import { getTransfers, createTransfer, updateTransferStatus, deleteTransfer } from "@/api/transfers";
import { getEmployeeWarehouses, getEmployeeWithdrawnSummary } from "@/api/employeeWarehouses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SimpleModal } from "@/components/ui/SimpleModal";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { translations } from "@/lib/translations";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface TransferProduct {
  productId: string;
  name: string;
  quantity: number;
  availableStock: number;
}

interface Transfer {
  id: string;
  fromEmployeeId: string;
  fromEmployeeName: string;
  toEmployeeId: string;
  toEmployeeName: string;
  products: TransferProduct[];
  date: string;
  status: "طلب" | "مكتمل" | "مرفوض";
}

// Simulated current logged-in user (for demo purposes) removed
// const CURRENT_USER_ID = "1"; 

export default function Transfers() {
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  /** عرض كل التحويلات من الـ API: أدمن أو «إدارة كاملة» فقط — صلاحيات إنشاء/تعديل/حذف منفردة لا تعني رؤية تحويلات الموظفين الآخرين */
  const seesAllTransfers = isAdmin || hasPermission('manage_transfers');
  const canCreateTransfers = isAdmin || hasPermission('manage_transfers') || hasPermission('create_transfers');
  const canEditTransfers = isAdmin || hasPermission('manage_transfers') || hasPermission('edit_transfers');
  const canDeleteTransfers = isAdmin || hasPermission('manage_transfers') || hasPermission('delete_transfers');
  const canManageTransfers = canCreateTransfers || canEditTransfers || canDeleteTransfers;
  const canCreateTransfer = canCreateTransfers;
  const { language } = useLanguage();
  const isRTL = language === "ar";
  const queryClient = useQueryClient();
  
  // Data Fetching
  const { data: apiProducts = [] } = useQuery({ queryKey: ['products'], queryFn: getProducts });
  const { data: apiEmployees = [] } = useQuery({ queryKey: ['employees'], queryFn: getEmployees });
  const { data: apiTransfers = [] } = useQuery({ 
    queryKey: ['transfers', seesAllTransfers ? 'all' : user?.id],
    queryFn: () =>
      seesAllTransfers
        ? getTransfers({ listAll: true })
        : getTransfers({ employeeId: user?.id ? String(user.id) : undefined }),
  });
// للموظف: جلب مستودعه فقط. للأدمن: جلب كل المستودعات (لاختيار مصدر التحويل).
  const { data: employeeWarehousesRaw = [] } = useQuery({
    queryKey: ['employeeWarehouses', isAdmin ? 'all' : 'employee', user?.id],
    queryFn: () => getEmployeeWarehouses(isAdmin ? undefined : (user?.id ? String(user.id) : undefined)),
    enabled: isAdmin || Boolean(user?.id),
  });

  // مصدر احتياطي للموظف: ملخص المسحوبات (إذا مستودعه رجع فارغ)
  const { data: withdrawnSummary = [] } = useQuery({
    queryKey: ['withdrawnSummary', user?.id],
    queryFn: () => getEmployeeWithdrawnSummary(String(user!.id)),
    enabled: !isAdmin && Boolean(user?.id)
  });

  // تطبيع شكل الاستجابة (دعم id أو employeeId)
  const employeeWarehouses = useMemo(() => (employeeWarehousesRaw || []).map((w: any) => ({
    id: String(w.id ?? w.employeeId ?? ''),
    products: Array.isArray(w.products) ? w.products : []
  })), [employeeWarehousesRaw]);

  const [newTransfer, setNewTransferState] = useState({
    fromEmployeeId: "",
    toEmployeeId: "",
    selectedCategories: [] as string[],
    selectedProducts: [] as { productId: string; quantity: number }[],
  });

  // مصدر التحويل: غير الأدمن دائماً هو المرسل؛ الأدمن يختار من القائمة
  const effectiveFromId = !isAdmin ? (user?.id ?? null) : (newTransfer.fromEmployeeId || null);

  const getSourceEmployeeProducts = useCallback((fromEmployeeId: string | null | undefined) => {
    if (!fromEmployeeId) return [];
    const empWarehouse = employeeWarehouses.find((w: any) => String(w.id) === String(fromEmployeeId));
    const rawWarehouse = (employeeWarehousesRaw as any[]).find((w: any) => String(w.id ?? w.employeeId) === String(fromEmployeeId));
    const prods = (empWarehouse?.products ?? rawWarehouse?.products ?? []) as any[];

    if (prods.length > 0) {
      return prods
        .filter((p: any) => (p.status === 'withdrawn' || !p.status) && (p.quantity ?? 0) > 0)
        .map((p: any) => {
          const productId = String(p.productId || p.id || '').replace('ext:', '');
          const baseProduct = apiProducts.find((bp: any) => String(bp.id) === productId || bp.id == productId);
          return {
            id: productId,
            name: p.nameAr || p.nameEn || p.name || p.productName || baseProduct?.name || '',
            category: baseProduct?.category || p.category || 'عام',
            stock: p.quantity ?? 0,
            price: baseProduct?.price ?? baseProduct?.priceVip ?? 0,
            versions: baseProduct?.versions || p.versions || []
          };
        });
    }

    if (!isAdmin && String(fromEmployeeId) === String(user?.id) && withdrawnSummary.length > 0) {
      return withdrawnSummary
        .filter((s: any) => (s.available ?? 0) > 0)
        .map((s: any) => {
          const productId = String(s.productId || '').replace('ext:', '');
          const baseProduct = apiProducts.find((bp: any) => String(bp.id) === productId || bp.id == productId);
          return {
            id: productId,
            name: s.productName || baseProduct?.name || '',
            category: baseProduct?.category || 'عام',
            stock: s.available ?? 0,
            price: baseProduct?.price ?? baseProduct?.priceVip ?? 0,
            versions: baseProduct?.versions || []
          };
        });
    }
    return [];
  }, [employeeWarehouses, employeeWarehousesRaw, apiProducts, isAdmin, user?.id, withdrawnSummary]);

  const products = useMemo(
    () => getSourceEmployeeProducts(effectiveFromId),
    [getSourceEmployeeProducts, effectiveFromId]
  );

  const employees = useMemo(() => 
    (apiEmployees || []).filter((e: { id?: string }) => e?.id).map((e: { id: string; name?: string; role?: string; username?: string }) => ({
      id: String(e.id),
      name: e.name || "",
      role: e.role || "",
      username: e.username || ""
    })), [apiEmployees]);

  // المستلمون: استبعاد المرسل (للأدمن) والمستخدم الحالي (للموظف)
  const otherEmployees = useMemo(
    () =>
      employees.filter((emp) => {
        if (effectiveFromId && String(emp.id) === String(effectiveFromId)) return false;
        if (!isAdmin && user) {
          if (String(emp.id) === String(user.id)) return false;
          if (user.username && emp.username && emp.username === user.username) return false;
        }
        return true;
      }),
    [employees, user, effectiveFromId, isAdmin]
  );

  const categories = useMemo(() => [...new Set(products.map(p => p.category).filter((c): c is string => Boolean(c)))], [products]);
  
  const transfers = useMemo(() => {
    const list = (apiTransfers as Transfer[]).filter(t => {
      if (seesAllTransfers) return true;
      return String(t.fromEmployeeId) === String(user?.id) || String(t.toEmployeeId) === String(user?.id);
    });
    return list.map(t => ({
      ...t,
      fromEmployeeName: t.fromEmployeeName || employees.find(e => String(e.id) === String(t.fromEmployeeId))?.name || String(t.fromEmployeeId),
      toEmployeeName: t.toEmployeeName || employees.find(e => String(e.id) === String(t.toEmployeeId))?.name || String(t.toEmployeeId),
    }));
  }, [apiTransfers, seesAllTransfers, user?.id, employees]);

  // Mutations
  const createMutation = useMutation({
    mutationFn: createTransfer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      toast.success(language === "ar" ? "تم إنشاء التحويل بنجاح" : "Transfer created successfully");
      setIsAddDialogOpen(false);
      setNewTransfer({
        fromEmployeeId: "",
        toEmployeeId: "",
        selectedCategories: [],
        selectedProducts: []
      });
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (language === "ar" ? "حدث خطأ أثناء إنشاء التحويل" : "Error creating transfer"));
    }
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status, employeeId }: { id: string, status: "طلب" | "مكتمل" | "مرفوض", employeeId?: string }) => updateTransferStatus(id, status, employeeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      toast.success(language === "ar" ? "تم تحديث حالة التحويل" : "Transfer status updated");
    },
    onError: (error) => {
      toast.error(language === "ar" ? "فشل تحديث الحالة" : "Failed to update status");
      console.error(error);
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteTransfer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      queryClient.refetchQueries({ queryKey: ['transfers'] });
      setSelectedTransfer(null);
      setIsDetailsDialogOpen(false);
      toast.success(language === "ar" ? "تم حذف التحويل بنجاح" : "Transfer deleted successfully");
    },
    onError: (error) => {
      toast.error(language === "ar" ? "فشل حذف التحويل" : "Failed to delete transfer");
      console.error(error);
    }
  });

  const handleDelete = (id: string) => {
    if (window.confirm(language === "ar" ? "هل أنت متأكد من حذف هذا التحويل؟" : "Are you sure you want to delete this transfer?")) {
      deleteMutation.mutate(id);
    }
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<Transfer | null>(null);

  const setNewTransfer = setNewTransferState;

  // Product search within modal
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [displayCount, setDisplayCount] = useState(50);

  // Filter products by selected categories and search
  const filteredProducts = useMemo(() => {
    if (newTransfer.selectedCategories.length === 0) {
      return [];
    }
    let result = products.filter(p => newTransfer.selectedCategories.includes(p.category));

    if (productSearchQuery.trim()) {
      const query = productSearchQuery.toLowerCase().trim();
      result = result.filter(p =>
        (p.name && p.name.toLowerCase().includes(query)) ||
        (p.id && String(p.id).toLowerCase().includes(query)) ||
        (p.category && p.category.toLowerCase().includes(query)) ||
        (p.versions && Array.isArray(p.versions) && p.versions.some((v: string) => v && v.toLowerCase().includes(query)))
      );
    }

    return result;
  }, [newTransfer.selectedCategories, productSearchQuery, products]);
  
  const displayedProducts = useMemo(() => filteredProducts.slice(0, displayCount), [filteredProducts, displayCount]);

  const filteredTransfers = transfers.filter(transferItem => 
    transferItem.id.includes(searchQuery) || 
    transferItem.toEmployeeName.includes(searchQuery) ||
    transferItem.fromEmployeeName.includes(searchQuery)
  );

  const handleCategoryToggle = (category: string) => {
    setNewTransfer(prev => {
      const isSelected = prev.selectedCategories.includes(category);
      const newCategories = isSelected
        ? prev.selectedCategories.filter(c => c !== category)
        : [...prev.selectedCategories, category];
      
      // Remove products that are no longer in selected categories
      const newProducts = prev.selectedProducts.filter(sp => {
        const product = products.find(p => p.id === sp.productId);
        return product && newCategories.includes(product.category);
      });

      return {
        ...prev,
        selectedCategories: newCategories,
        selectedProducts: newProducts,
      };
    });
  };

  const handleCreateTransfer = () => {
    if (createMutation.isPending) return;
    const fromId = isAdmin ? newTransfer.fromEmployeeId : (user?.id ?? newTransfer.fromEmployeeId);
    const toEmployee = employees.find(e => e.id === newTransfer.toEmployeeId);
    const fromEmployee = employees.find(e => e.id === fromId);
    
    if (!toEmployee || !fromEmployee) return;

    if (String(fromEmployee.id) === String(toEmployee.id)) {
      toast.error(language === "ar" ? "لا يمكن التحويل إلى نفس الموظف" : "Cannot transfer to the same employee");
      return;
    }

    const transferProducts = newTransfer.selectedProducts.map(sp => {
      const product = products.find(p => p.id === sp.productId);
      return {
        productId: sp.productId,
        name: product?.name || "",
        quantity: sp.quantity,
        availableStock: product?.stock || 0
      };
    });

    createMutation.mutate({
      fromEmployeeId: fromEmployee.id,
      fromEmployeeName: fromEmployee.name,
      toEmployeeId: toEmployee.id,
      toEmployeeName: toEmployee.name,
      products: transferProducts,
      status: "طلب"
    });
  };

  const handleStatusUpdate = (id: string, status: "طلب" | "مكتمل" | "مرفوض") => {
    if (updateStatusMutation.isPending) return;
    updateStatusMutation.mutate({ id, status, employeeId: user?.id });
  };

  const statusColors = {
    "طلب": "bg-warning/10 text-warning border-warning/20",
    "مكتمل": "bg-success/10 text-success border-success/20",
    "مرفوض": "bg-destructive/10 text-destructive border-destructive/20",
  };

   return (
    <div className="app-page-root isolate">
      {/* Background scoped to page content (not viewport-fixed) — avoids extra doc overflow on mobile */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden>
        <div className="absolute top-20 right-2 h-56 w-56 max-w-[min(90vw,18rem)] rounded-full bg-blue-500/5 blur-3xl animate-pulse sm:right-10 sm:h-72 sm:w-72" />
        <div className="absolute bottom-20 left-2 h-64 w-64 max-w-[min(95vw,20rem)] rounded-full bg-indigo-400/5 blur-3xl animate-pulse animation-delay-200 sm:left-10 sm:h-80 sm:w-80" />
      </div>
      
      <div className="relative z-0 mx-auto min-h-0 w-full max-w-6xl min-w-0 space-y-6 overflow-x-hidden animate-fade-in">
        {/* Header */}
        <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-400 p-4 shadow-lg group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
              <ArrowLeftRight size={28} className="relative z-10 text-white" />
              <div className="absolute -inset-1 -z-10 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-400 opacity-30 blur-lg" />
            </div>
            <div className="min-w-0">
              <h1 className="text-3xl font-bold text-foreground animate-fade-in">{translations.transfersPage.title[language]}</h1>
              <p className="mt-1 text-muted-foreground animate-fade-in animation-delay-100">{translations.transfersPage.subtitle[language]}</p>
            </div>
          </div>
        
          {canCreateTransfer && (
          <>
            <Button className="gap-2" onClick={() => {
              setIsAddDialogOpen(true);
              if (!isAdmin && user?.id) {
                setNewTransfer(prev => ({ ...prev, fromEmployeeId: String(user.id) }));
              }
            }}>
              <Plus size={20} />
              {translations.transfersPage.newTransfer[language]}
            </Button>
            <SimpleModal
              open={isAddDialogOpen}
              onClose={() => {
                setIsAddDialogOpen(false);
                setNewTransfer({
                  fromEmployeeId: isAdmin ? "" : (user?.id || ""),
                  toEmployeeId: "",
                  selectedCategories: [],
                  selectedProducts: []
                });
              }}
              title={translations.transfersPage.createTransfer[language]}
              description={language === "ar" ? "قم باختيار الموظف المستلم والمنتجات المراد تحويلها" : "Select the receiving employee and products to transfer"}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCreateTransfer();
                }}
                className="flex flex-col min-h-0"
              >
              <div className="flex-1 overflow-y-auto space-y-2.5 min-h-0">
                {/* From Employee - Admin only can change; Non-admin (e.g. Rama): disabled, always current user */}
                <div>
                  <Label className="text-xs mb-0.5 block">{translations.transfersPage.fromEmployee[language]}</Label>
                  {isAdmin ? (
                    <select
                      value={newTransfer.fromEmployeeId ?? ""}
                      onChange={(e) =>
                        setNewTransfer((prev) => {
                          const fromEmployeeId = e.target.value;
                          const toEmployeeId =
                            String(prev.toEmployeeId) === String(fromEmployeeId) ? "" : prev.toEmployeeId;
                          return { ...prev, fromEmployeeId, toEmployeeId };
                        })
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                    >
                      <option value="">{language === "ar" ? "اختر الموظف المصدر" : "Select source employee"}</option>
                      {employees.filter(e => e.id).map(emp => (
                        <option key={emp.id} value={String(emp.id)}>{emp.name || ""} ({emp.role || ""})</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      readOnly
                      disabled
                      value={(() => {
                        const emp = employees.find(e => String(e.id) === String(user?.id));
                        const name = user?.name || emp?.name || (language === "ar" ? "أنا" : "Me");
                        const role = user?.role || emp?.role || "";
                        return role ? `${name} (${role})` : name;
                      })()}
                      className="flex h-9 w-full rounded-md border border-input bg-muted/70 px-3 py-1 text-sm cursor-not-allowed opacity-90"
                    />
                  )}
                </div>

                {/* To Employee Selection - excludes current user (sender cannot receive) */}
                <div>
                  <Label className="text-xs mb-0.5 block">{translations.transfersPage.receivingEmployee[language]}</Label>
                  <select
                    value={otherEmployees.some(e => String(e.id) === String(newTransfer.toEmployeeId)) ? String(newTransfer.toEmployeeId) : ""}
                    onChange={(e) => setNewTransfer(prev => ({ ...prev, toEmployeeId: e.target.value }))}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                  >
                    <option value="">{translations.transfersPage.receivingEmployee[language]}</option>
                    {otherEmployees.filter(e => e.id).map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>{emp.name || ""} {seesAllTransfers ? `(${emp.role || ""})` : ""}</option>
                    ))}
                  </select>
                </div>

                {/* Category Selection — chip toggles */}
                <div>
                  <Label className="text-xs mb-1.5 flex items-center gap-1">
                    <Tag size={12} />
                    {language === "ar" ? "اختر الفئات (يمكن اختيار أكثر من فئة)" : "Select categories (multi-select)"}
                  </Label>
                  {categories.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-1.5">
                      {language === "ar" 
                        ? "لا توجد فئات. تأكد من وجود منتجات مسحوبة لديك (مستودعات الموظفين) أو اختر موظف مصدر إن كنت أدمن." 
                        : "No categories. Ensure you have withdrawn products (employee warehouses) or select source employee if admin."}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2 p-2 rounded-lg border border-input bg-muted/20 min-h-[44px]">
                      {categories.map((cat) => {
                        const selected = newTransfer.selectedCategories.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => handleCategoryToggle(cat)}
                            className={cn(
                              "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                              selected
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-foreground border-border hover:border-primary/50"
                            )}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {newTransfer.selectedCategories.length > 0 && (
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {language === "ar"
                        ? `مختار: ${newTransfer.selectedCategories.join("، ")}`
                        : `Selected: ${newTransfer.selectedCategories.join(", ")}`}
                    </p>
                  )}
                </div>
                
                {/* Products List */}
                {newTransfer.selectedCategories.length > 0 && (
                  <div className="space-y-1.5">
                    {/* Product Search */}
                    <div className="relative">
                      <Search size={14} className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={productSearchQuery}
                        onChange={(e) => {
                          setProductSearchQuery(e.target.value);
                          setDisplayCount(50);
                        }}
                        placeholder={language === "ar" ? "ابحث عن منتج أو إصدار" : "Search product or version"}
                        className="h-8 ps-8 pe-8 text-sm"
                      />
                      {productSearchQuery && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="absolute start-1 top-1/2 -translate-y-1/2 h-5 w-5"
                          onClick={() => setProductSearchQuery("")}
                        >
                          <X size={12} />
                        </Button>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between text-xs">
                      <Label className="text-xs">{translations.common.products[language]} ({filteredProducts.length})</Label>
                      {newTransfer.selectedProducts.length > 0 && (
                        <Badge variant="secondary" className="text-xs h-5">
                          {newTransfer.selectedProducts.length} {language === "ar" ? "مختار" : "selected"}
                        </Badge>
                      )}
                    </div>
                    
                    <div className="h-40 rounded-md border border-border overflow-y-auto">
                      <div className="p-1 space-y-1">
                        {displayedProducts.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-4 text-muted-foreground">
                            <Package size={22} className="mb-1 opacity-50" />
                            <p className="text-xs">{language === "ar" ? "لا توجد منتجات مطابقة" : "No matching products"}</p>
                          </div>
                        ) : (
                          <>
                            {displayedProducts.map(product => {
                              const productId = String(product.id);
                              const selected = newTransfer.selectedProducts.find(sp => String(sp.productId) === productId);
                              const quantity = selected?.quantity || 0;
                              const availableQty = product.stock ?? 0;
                              
                              return (
                                <div 
                                  key={product.id} 
                                  className={cn(
                                    "flex items-center gap-2 p-1.5 rounded-md border transition-all duration-200",
                                    quantity > 0 
                                      ? "border-primary/50 bg-primary/5" 
                                      : "border-border bg-card"
                                  )}
                                >
                                  <ProductVersionsPopover
                                    productName={product.name}
                                    versions={product.versions || []}
                                  >
                                    <div className="flex-1 min-w-0 cursor-pointer">
                                      <p className="text-sm font-medium truncate">{product.name}</p>
                                      {product.versions && product.versions.length > 0 && (
                                        <ColoredVersionsList versions={product.versions} maxShow={3} />
                                      )}
                                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                                        <span>{product.price} {translations.common.currency[language]}</span>
                                        <span>•</span>
                                        <span>
                                          {language === "ar"
                                            ? `المتوفر: ${availableQty}`
                                            : `Available: ${availableQty}`}
                                        </span>
                                      </div>
                                    </div>
                                  </ProductVersionsPopover>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <div className="flex flex-col items-center gap-0.5">
                                      <Label className="text-[10px] text-muted-foreground font-medium">
                                        {translations.common.quantity[language]}
                                      </Label>
                                      <Input
                                        type="number"
                                        min="0"
                                        max={product.stock}
                                        value={selected?.quantity || ""}
                                        onChange={(e) => {
                                          const qty = Math.min(Math.max(0, parseInt(e.target.value) || 0), product.stock);
                                          const prodId = String(product.id);
                                          setNewTransfer(prev => {
                                            const existing = prev.selectedProducts.find(sp => String(sp.productId) === prodId);
                                            let newProducts;
                                            if (qty <= 0) {
                                              newProducts = prev.selectedProducts.filter(sp => String(sp.productId) !== prodId);
                                            } else {
                                              if (existing) {
                                                newProducts = prev.selectedProducts.map(sp => 
                                                  String(sp.productId) === prodId ? { ...sp, quantity: qty } : sp
                                                );
                                              } else {
                                                newProducts = [...prev.selectedProducts, { productId: prodId, quantity: qty }];
                                              }
                                            }
                                            return { ...prev, selectedProducts: newProducts };
                                          });
                                        }}
                                        className="w-16 h-7 text-center text-xs px-1"
                                      />
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {/* Footer with submit button */}
              <div className="pt-3 mt-3 border-t shrink-0">
                <Button 
                  type="submit"
                  className="w-full" 
                  disabled={
                    !user?.id ||
                    (isAdmin && !newTransfer.fromEmployeeId) ||
                    !newTransfer.toEmployeeId ||
                    newTransfer.selectedProducts.length === 0 ||
                    createMutation.isPending
                  }
                >
                  {createMutation.isPending ? (
                     language === "ar" ? "جاري الإنشاء..." : "Creating..."
                  ) : (
                    translations.transfersPage.createTransfer[language]
                  )}
                </Button>
              </div>
              </form>
            </SimpleModal>
          </>
          )}
        </div>

        {/* Pending transfer notification for recipient */}
        {(() => {
          const pendingIncoming = transfers.filter(t => t.status === "طلب" && String(t.toEmployeeId) === String(user?.id));
          if (pendingIncoming.length === 0) return null;
          return (
            <div className="rounded-xl border-2 border-primary/30 bg-primary/5 p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-primary/10">
                <Package size={24} className="text-primary" />
              </div>
              <div className="flex-1">
                <p className="font-medium text-foreground">
                  {pendingIncoming.length === 1 
                    ? translations.transfersPage.pendingTransferNotification[language]
                    : translations.transfersPage.pendingTransferNotificationPlural[language]}
                </p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {language === "ar" ? "اضغط على أي بطاقة لمراجعة المنتجات وقبول أو رفض الطلب" : "Click any card to review products and accept or reject the request"}
                </p>
              </div>
              <Badge variant="secondary" className="text-base px-3 py-1">{pendingIncoming.length}</Badge>
            </div>
          );
        })()}

        {/* Transfers List */}
        <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredTransfers.map((transfer) => (
            <div 
              key={transfer.id}
              className="group relative bg-card hover:bg-accent/5 border border-border rounded-xl p-5 transition-all duration-300 hover:shadow-lg cursor-pointer overflow-hidden"
              onClick={() => {
                setSelectedTransfer(transfer);
                setIsDetailsDialogOpen(true);
              }}
            >
              <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                <ArrowRight size={40} className="text-primary" />
              </div>

              <div className="flex justify-between items-start mb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-primary bg-primary/10 px-2 py-0.5 rounded">
                      #{transfer.id}
                    </span>
                    <Badge variant="outline" className={statusColors[transfer.status]}>
                      {transfer.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <User size={12} />
                    {transfer.date}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">{translations.common.from[language]}:</span>
                  <span className="font-medium">{transfer.fromEmployeeName || "—"}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">{translations.common.to[language]}:</span>
                  <span className="font-medium">{transfer.toEmployeeName || "—"}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">{translations.common.products[language]}:</span>
                  <span className="font-medium">{transfer.products.length}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Details Dialog */}
        <Dialog open={isDetailsDialogOpen} onOpenChange={setIsDetailsDialogOpen}>
          <DialogContent className="max-w-md" aria-describedby="transfer-details-desc">
            <DialogDescription id="transfer-details-desc" className="sr-only">
              {language === "ar" ? "عرض تفاصيل التحويل والمنتجات" : "View transfer details and products"}
            </DialogDescription>
            <DialogHeader>
              <DialogTitle>تفاصيل التحويل #{selectedTransfer?.id}</DialogTitle>
            </DialogHeader>
            
            {selectedTransfer && (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                  <div>
                    <p className="text-xs text-muted-foreground">{translations.common.from[language]}</p>
                    <p className="font-medium">{selectedTransfer.fromEmployeeName || "—"}</p>
                  </div>
                  <ArrowLeftRight size={16} className="text-muted-foreground" />
                  <div className="text-left">
                    <p className="text-xs text-muted-foreground">{translations.common.to[language]}</p>
                    <p className="font-medium">{selectedTransfer.toEmployeeName || "—"}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-sm font-medium">المنتجات</h4>
                  <div className="h-48 rounded-md border p-2 overflow-y-auto">
                    <div className="space-y-2">
                      {selectedTransfer.products.map((product, idx) => (
                        <div key={idx} className="flex justify-between items-center text-sm p-2 bg-card rounded border">
                          <span>{product.name}</span>
                          <Badge variant="secondary">{product.quantity}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {selectedTransfer.status === "طلب" && String(user?.id) === String(selectedTransfer.toEmployeeId) && (
                  <div className="flex gap-2 pt-2">
                    <Button 
                      className="flex-1 bg-success hover:bg-success/90"
                      disabled={updateStatusMutation.isPending}
                      onClick={() => {
                        handleStatusUpdate(selectedTransfer.id, "مكتمل");
                        setIsDetailsDialogOpen(false);
                      }}
                    >
                      <Check size={16} className="mr-2" />
                      {updateStatusMutation.isPending ? (language === "ar" ? "جاري..." : "Processing...") : "قبول"}
                    </Button>
                    <Button 
                      variant="destructive" 
                      className="flex-1"
                      disabled={updateStatusMutation.isPending}
                      onClick={() => {
                        handleStatusUpdate(selectedTransfer.id, "مرفوض");
                        setIsDetailsDialogOpen(false);
                      }}
                    >
                      <X size={16} className="mr-2" />
                      رفض
                    </Button>
                  </div>
                )}
                
                {canDeleteTransfers && (
                  <Button 
                    variant="outline" 
                    className="w-full mt-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => handleDelete(selectedTransfer.id)}
                  >
                    <Trash2 size={16} className="mr-2" />
                    {language === "ar" ? "حذف التحويل" : "Delete Transfer"}
                  </Button>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
