import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { ProductVersionsPopover, ColoredVersionsList } from "@/components/ProductVersionsPopover";
import { Plus, Search, RotateCcw, User, Package, AlertCircle, CheckCircle, XCircle, Trash2, Eye, X, Tag, ChevronDown, PackageX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { translations } from "@/lib/translations";
import { toast } from "sonner";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts } from "@/api/products";
import { getEmployees } from "@/api/employees";
import { getSales } from "@/api/sales";
import { getReturns, createReturn, updateReturn, updateReturnStatus, deleteReturn, Return, ReturnProduct } from "@/api/returns";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { useLocation } from "react-router-dom";

// Types
// Return and ReturnProduct interfaces are imported from API

const warehouseReasons = [
  "منتج تالف",
  "خطأ في التخزين",
  "منتج منتهي",
  "سبب آخر",
];

const customerReasons = [
  "استبدال",
  "منتج تالف",
  "عيب مصنعي",
  "غير مطابق",
  "تغيير رأي العميل",
  "سبب آخر",
];

/** يطابق القيمة الافتراضية في customerSales لمبيعات POS (عميل نقدي بدون customerId) */
const POS_CASH_CUSTOMER_ID = "unknown";

export default function Returns() {
  const { language } = useLanguage();
  const location = useLocation();
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreateReturns = isAdmin || hasPermission('manage_returns') || hasPermission('create_returns');
  const canEditReturns = isAdmin || hasPermission('manage_returns') || hasPermission('edit_returns');
  const canDeleteReturns = isAdmin || hasPermission('manage_returns') || hasPermission('delete_returns');
  const queryClient = useQueryClient();
  
  // Fetch data
  const { data: apiProducts = [] } = useQuery({ queryKey: ['products'], queryFn: getProducts });
  const { data: apiEmployees = [] } = useQuery({ queryKey: ['employees'], queryFn: getEmployees });
  const { data: apiSales = [] } = useQuery({ queryKey: ['sales', isAdmin ? 'all' : user?.id], queryFn: () => getSales(isAdmin ? undefined : user?.id || undefined) });
  const { data: returns = [] } = useQuery({ 
    queryKey: ['returns', isAdmin ? 'all' : user?.id], 
    queryFn: () => getReturns(isAdmin ? undefined : user?.id || undefined)
  });
  const { data: employeeWarehouses = [] } = useQuery({
    queryKey: ['employeeWarehouses', isAdmin ? 'all' : 'employee', user?.id],
    queryFn: () => getEmployeeWarehouses(isAdmin ? undefined : user?.id || undefined),
    enabled: isAdmin || !!user?.id,
  });

  // Mutations
  const createReturnMutation = useMutation({
    mutationFn: createReturn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      setIsAddDialogOpen(false);
      resetForm();
      toast.success("تم تسجيل طلب الإرجاع بنجاح");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "فشل تسجيل طلب الإرجاع");
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Return> }) => updateReturn(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      setIsAddDialogOpen(false);
      resetForm();
      toast.success("تم تحديث طلب الإرجاع بنجاح");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "فشل تحديث طلب الإرجاع");
    }
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status, adminAction }: { id: string; status: string; adminAction?: string }) => 
      updateReturnStatus(id, status, adminAction),
    onMutate: ({ id }) => {
      setProcessingReturnId(String(id));
    },
    onSuccess: (data, variables) => {
      const updateCachedReturns = (items: Return[] = []) =>
        items.map((item) =>
          String(item.id) === String(variables.id)
            ? {
                ...item,
                status: (data?.status || variables.status) as Return["status"],
                adminAction: (data?.adminAction || variables.adminAction || item.adminAction) as Return["adminAction"],
              }
            : item
        );

      queryClient.setQueriesData<Return[]>(
        { queryKey: ['returns'] },
        (old) => (Array.isArray(old) ? updateCachedReturns(old) : old)
      );

      setSelectedReturn((current) =>
        current && String(current.id) === String(variables.id)
          ? {
              ...current,
              status: (data?.status || variables.status) as Return["status"],
              adminAction: (data?.adminAction || variables.adminAction || current.adminAction) as Return["adminAction"],
            }
          : current
      );

      setFilterStatus("pending");
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      queryClient.refetchQueries({ queryKey: ['returns'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'employeeRecord' });
      queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'withdrawnSummary' });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['externalInventory'] });
      queryClient.invalidateQueries({ queryKey: ['monthlyPerformance'] });
      queryClient.invalidateQueries({ queryKey: ['accountingDashboard'] });

      if (data?.adminAction === 'warehouse' || data?.adminAction === 'damage_warehouse') {
        queryClient.invalidateQueries({ queryKey: ['products'] });
        queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'productHistory' });
      }
      if (data?.adminAction === 'damage_warehouse') {
        queryClient.invalidateQueries({ queryKey: ['damage-records'] });
      }
      // setAdminActionDialog({ isOpen: false, returnId: "", status: "" });
      
      if (data.adminAction === "warehouse") {
        toast.success("تم إرجاع المنتجات إلى المستودع الرئيسي");
      } else if (data.adminAction === "discard") {
        toast.success("تم إخراج المنتجات من المخزون");
      } else if (data.adminAction === "damage_warehouse") {
        toast.success("تم نقل المنتجات إلى مستودع الإتلاف — لم تُعاد للمخزون القابل للبيع");
      } else if (data.status === "مرفوض") {
        toast.success("تم رفض طلب الإرجاع");
      } else {
        toast.success("تم تحديث حالة الطلب بنجاح");
      }
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "فشل تحديث حالة الطلب");
    },
    onSettled: () => {
      setProcessingReturnId(null);
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteReturn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      queryClient.refetchQueries({ queryKey: ['returns'] });
      setIsDetailsOpen(false);
      setIsDeleteDialogOpen(false);
      setReturnToDelete(null);
      toast.success(language === "ar" ? "تم حذف الإرجاع بنجاح" : "Return deleted successfully");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (language === "ar" ? "فشل حذف الإرجاع" : "Failed to delete return"));
    }
  });

  const handleDelete = (id: string) => {
    setReturnToDelete(id);
    setIsDeleteDialogOpen(true);
  };

  const products = useMemo(() => {
    // للموظف (غير الأدمن): كل ما في مستودعه المتاح (مسحوب أو وارد تحويل — نفس منطق صفحة التحويلات)
    if (!isAdmin && user?.id) {
      const empWarehouse =
        employeeWarehouses.find((w: any) => String(w.id) === String(user.id)) ||
        (employeeWarehouses.length === 1 ? employeeWarehouses[0] : null);
      if (empWarehouse && empWarehouse.products && empWarehouse.products.length > 0) {
        return empWarehouse.products
          .filter(
            (p: any) =>
              (p.status === 'withdrawn' || p.status == null || p.status === '') &&
              (Number(p.quantity) || 0) > 0
          )
          .map((p: any) => {
            const rawPid = String(p.productId || '');
            const isExt = rawPid.startsWith('ext:');
            const productId = isExt ? rawPid : rawPid.replace(/^ext:/, '');
            const baseProduct = apiProducts.find(
              (bp) => String(bp.id) === productId || bp.id == productId
            );
            const price = baseProduct?.priceMid || Number(p.priceMid) || 0;
            const category =
              baseProduct?.category ||
              (isExt ? 'مشتريات خارجية' : 'مسحوب');
            return {
              id: productId,
              name: p.nameAr || p.nameEn || p.name || p.productName,
              category,
              stock: Number(p.quantity) || 0,
              price,
              versions: baseProduct?.versions || p.versions || [],
            };
          });
      }
      return [];
    }

    // للأدمن: يستخدم مخزون المستودع الرئيسي
    return apiProducts.map(p => ({
      id: p.id,
      name: p.name,
      category: p.category,
      stock: p.stock,
      price: p.priceMid,
      versions: p.versions
    }));
  }, [apiProducts, isAdmin, user?.id, employeeWarehouses]);

  const categories = useMemo(() => [...new Set(products.map(p => p.category))], [products]);

  // New Return Form State - يجب تعريفه قبل productsWithAdjustedStock
  const [step, setStep] = useState<number>(1);
  const [returnType, setReturnType] = useState<"مستودعي" | "عميل" | "">("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedProducts, setSelectedProducts] = useState<ReturnProduct[]>([]);
  const [reason, setReason] = useState("");
  const [customReason, setCustomReason] = useState("");

  // كميات المعلقة من إرجاع مستودعي - لخصمها من المتاح عند إنشاء إرجاع جديد
  const pendingWarehouseReturnQty = useMemo(() => {
    const map = new Map<string, number>();
    returns
      .filter(r => r.returnType === "مستودعي" && r.status === "معلق" && String(r.employeeId) === String(user?.id))
      .forEach(ret => {
        ret.products.forEach(p => {
          const id = String(p.productId).replace('ext:', '');
          map.set(id, (map.get(id) || 0) + (p.quantity || 0));
        });
      });
    return map;
  }, [returns, user?.id]);

  // منتجات المستودع مع خصم المعلقة - المنتجات المقبولة مخزونها محدث مسبقاً
  const productsWithAdjustedStock = useMemo(() => {
    if (returnType !== "مستودعي" || !user?.id) return products;
    return products.map(p => {
      const pid = String(p.id).replace('ext:', '');
      const pending = pendingWarehouseReturnQty.get(pid) || 0;
      const adjusted = Math.max(0, (p.stock || 0) - pending);
      return { ...p, stock: adjusted };
    }).filter(p => p.stock > 0);
  }, [products, returnType, user?.id, pendingWarehouseReturnQty]);

  const presetSaleAppliedRef = useRef<string | null>(null);
  const pendingPresetSaleRef = useRef<{ saleId?: string; customerId?: string } | null>(null);

  useEffect(() => {
    const preset = (location.state as {
      presetReturn?: {
        returnType?: "مستودعي" | "عميل";
        customerId?: string;
        reason?: string;
        saleId?: string;
      };
    })?.presetReturn;
    if (!preset?.returnType) return;
    setReturnType(preset.returnType);
    setStep(2);
    setIsAddDialogOpen(true);
    if (preset.customerId) setSelectedCustomerId(preset.customerId);
    if (preset.reason) setReason(preset.reason);
    presetSaleAppliedRef.current = null;
    pendingPresetSaleRef.current = preset.saleId
      ? { saleId: String(preset.saleId), customerId: preset.customerId }
      : null;
    window.history.replaceState({}, document.title);
  }, [location.state]);

  // عند إرجاع مستودعي: اختيار كل الفئات تلقائياً (وعند وصول بيانات المستودع لاحقاً) حتى لا تبقى القائمة فارغة
  useEffect(() => {
    if (returnType !== "مستودعي" || step !== 2) return;
    if (categories.length === 0) return;
    setSelectedCategories((prev) => {
      if (prev.length === 0) return [...categories];
      return prev;
    });
  }, [returnType, step, categories]);

  const currentEmployee = { 
    id: user?.id || "1", 
    name: user?.name || user?.username || "Unknown" 
  };

  const activeSales = useMemo(
    () =>
      (apiSales || []).filter(
        (s: any) => String(s?.status || "").trim() !== "cancelled" && String(s?.status || "").trim() !== "ملغي"
      ),
    [apiSales]
  );

  const customers = useMemo(() => {
    const customersMap = new Map<string, { id: string; name: string; phone: string }>();
    let hasWalkIn = false;
    activeSales.forEach((s) => {
      const cid = String(s.customerId ?? "").trim();
      if (cid) {
        customersMap.set(cid, { id: cid, name: s.customerName || cid, phone: "" });
      } else {
        hasWalkIn = true;
      }
    });
    if (hasWalkIn) {
      const walkName =
        activeSales.find((s) => !String(s.customerId ?? "").trim())?.customerName || "عميل نقدي";
      customersMap.set(POS_CASH_CUSTOMER_ID, { id: POS_CASH_CUSTOMER_ID, name: walkName, phone: "" });
    }
    return Array.from(customersMap.values());
  }, [activeSales]);

  const customerSales = useMemo(
    () =>
      activeSales.flatMap((sale) =>
        (sale.products || []).map((p: any) => ({
      customerId: String(sale.customerId ?? "").trim() || POS_CASH_CUSTOMER_ID,
      productId: p.productId,
      productName: p.productName,
      invoiceId: sale.id,
      saleDate: sale.createdAt.split('T')[0],
      soldQuantity: p.quantity,
      employeeId: sale.employeeId,
      employeeName: sale.employeeName
    }))
      ),
    [activeSales]
  );

  // كميات المرتجعات المقبولة والمعلقة لكل (عميل، منتج، فاتورة) - لاستبعاد المنتجات المرتجعة مسبقاً
  const returnedQuantitiesMap = useMemo(() => {
    const map = new Map<string, number>();
    const relevantReturns = returns.filter(r => 
      r.status === "مقبول" || r.status === "مقبول – تم الإخراج" || r.status === "معلق"
    );
    relevantReturns.forEach((ret) => {
      if (ret.returnType !== "عميل") return;
      const cid = String(ret.customerId ?? "").trim() || POS_CASH_CUSTOMER_ID;
      ret.products.forEach((p) => {
        const key = `${cid}-${String(p.productId)}-${String(p.invoiceId || "")}`;
        map.set(key, (map.get(key) || 0) + (p.quantity || 0));
      });
    });
    return map;
  }, [returns]);

  useEffect(() => {
    const pending = pendingPresetSaleRef.current;
    const saleId = pending?.saleId ? String(pending.saleId) : "";
    if (!saleId || returnType !== "عميل" || presetSaleAppliedRef.current === saleId) return;

    const sale = activeSales.find((s: { id: string }) => String(s.id) === saleId);
    if (!sale) return;

    const customerId =
      pending?.customerId ||
      (String(sale.customerId ?? "").trim() || POS_CASH_CUSTOMER_ID);
    setSelectedCustomerId(customerId);

    const initialProducts: ReturnProduct[] = [];
    for (const p of sale.products || []) {
      const cid = customerId;
      const key = `${cid}-${String(p.productId)}-${saleId}`;
      const returnedQty = returnedQuantitiesMap.get(key) || 0;
      const remainingQty = Math.max(0, (Number(p.quantity) || 0) - returnedQty);
      if (remainingQty <= 0) continue;
      initialProducts.push({
        productId: String(p.productId),
        productName: p.productName,
        quantity: 1,
        invoiceId: saleId,
        saleDate: String(sale.createdAt || "").split("T")[0],
        soldQuantity: remainingQty,
        employeeId: sale.employeeId,
        employeeName: sale.employeeName,
      });
    }

    if (initialProducts.length > 0) {
      setSelectedProducts(initialProducts);
      presetSaleAppliedRef.current = saleId;
      pendingPresetSaleRef.current = null;
    }
  }, [activeSales, returnType, returnedQuantitiesMap]);

  // Removed local state for returns
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("pending");
  const [processingReturnId, setProcessingReturnId] = useState<string | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedReturn, setSelectedReturn] = useState<Return | null>(null);
  const [editingReturn, setEditingReturn] = useState<Return | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [returnToDelete, setReturnToDelete] = useState<string | null>(null);
  
  // Product search within modal
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [displayCount, setDisplayCount] = useState(50);

  // Filter returns
  const filteredReturns = returns.filter(r => {
    const matchesSearch = r.id.includes(searchQuery) || 
      r.products.some(p => p.productName.includes(searchQuery)) ||
      r.employeeName.includes(searchQuery) ||
      (r.customerName && r.customerName.includes(searchQuery));
    
    if (filterStatus === "all") return matchesSearch;
    if (filterStatus === "warehouse") return matchesSearch && r.status === "مقبول" && r.adminAction === "warehouse";
    if (filterStatus === "discarded") return matchesSearch && (r.status === "مقبول – تم الإخراج" || r.adminAction === "discard");
    if (filterStatus === "pending") return matchesSearch && r.status === "معلق";
    return matchesSearch;
  });

  // Get products for customer - تستبعد المنتجات المرتجعة بالكامل وتعرض الكمية المتبقية
  const getCustomerProducts = (customerId: string) => {
    let result = customerSales
      .filter((s) => String(s.customerId) === String(customerId))
      .map(sale => {
        const key = `${String(sale.customerId)}-${String(sale.productId)}-${String(sale.invoiceId || '')}`;
        const returnedQty = returnedQuantitiesMap.get(key) || 0;
        const remainingQty = Math.max(0, (sale.soldQuantity || 0) - returnedQty);
        return { ...sale, soldQuantity: remainingQty, originalSoldQuantity: sale.soldQuantity };
      })
      .filter(s => s.soldQuantity > 0); // استبعاد المنتجات المرتجعة بالكامل
    if (productSearchQuery.trim()) {
      const query = productSearchQuery.toLowerCase();
      result = result.filter(p => p.productName.toLowerCase().includes(query));
    }
    return result.slice(0, displayCount);
  };

  // Get products by categories with search - للمستودعي نستخدم المنتجات بعد خصم المرتجعات المعلقة
  const getProductsByCategories = useCallback((categories: string[]) => {
    if (categories.length === 0) return [];
    const source = returnType === "مستودعي" ? productsWithAdjustedStock : products;
    let result = source.filter(p => categories.includes(p.category));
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
  }, [productSearchQuery, products, productsWithAdjustedStock, returnType]);
  
  const filteredCategoryProducts = useMemo(
    () => getProductsByCategories(selectedCategories),
    [getProductsByCategories, selectedCategories]
  );
  const displayedCategoryProducts = useMemo(() => filteredCategoryProducts.slice(0, displayCount), [filteredCategoryProducts, displayCount]);
  const hasMoreProducts = displayCount < filteredCategoryProducts.length;

  // Validate quantity

  const toggleProductSelection = (product: any, isCustomerProduct: boolean = false) => {
    const productId = String(isCustomerProduct ? product.productId : product.id);
    if (isCustomerProduct) {
      const invId = product.invoiceId;
      const exists = selectedProducts.find(
        p => String(p.productId) === productId && String(p.invoiceId || '') === String(invId || '')
      );
      if (exists) {
        setSelectedProducts(
          selectedProducts.filter(
            p => !(String(p.productId) === productId && String(p.invoiceId || '') === String(invId || ''))
          )
        );
      } else {
        const newProduct: ReturnProduct = {
          productId: productId,
          productName: product.productName || product.name,
          quantity: 1,
          invoiceId: product.invoiceId,
          saleDate: product.saleDate,
          soldQuantity: product.soldQuantity,
          employeeId: product.employeeId,
          employeeName: product.employeeName,
        };
        setSelectedProducts([...selectedProducts, newProduct]);
      }
    } else {
      const exists = selectedProducts.find(p => String(p.productId) === productId);
      if (exists) {
        setSelectedProducts(selectedProducts.filter(p => String(p.productId) !== productId));
      } else {
        const newProduct: ReturnProduct = {
          productId: productId,
          productName: product.name,
          quantity: 1,
          availableStock: product.stock,
        };
        setSelectedProducts([...selectedProducts, newProduct]);
      }
    }
  };

  const updateProductQuantity = (productId: string, quantity: number, invoiceId?: string) => {
    setSelectedProducts(
      selectedProducts.map(p =>
        String(p.productId) === String(productId) && (invoiceId ? p.invoiceId === invoiceId : true)
          ? { ...p, quantity }
          : p
      )
    );
  };

  // Validate quantity - للعميل نستخدم الكمية المتبقية بعد المرتجعات السابقة
  const validateQuantity = (productId: string, quantity: number, invoiceId?: string): { valid: boolean; message?: string } => {
    if (returnType === "مستودعي") {
      const source = productsWithAdjustedStock.length > 0 ? productsWithAdjustedStock : products;
      const product = source.find(p => String(p.id) === String(productId) || String(p.id).replace('ext:', '') === String(productId));
      if (product && quantity > (product.stock ?? 0)) {
        return { valid: false, message: "الكمية المدخلة أكبر من المتوفر في المستودع" };
      }
    } else if (returnType === "عميل") {
      const sale = customerSales.find(
        (s) =>
          String(s.customerId) === String(selectedCustomerId) &&
          s.productId === productId &&
          (!invoiceId || s.invoiceId === invoiceId)
      );
      if (sale) {
        const key = `${sale.customerId}-${sale.productId}-${sale.invoiceId || ""}`;
        const returnedQty = returnedQuantitiesMap.get(key) || 0;
        const remainingQty = Math.max(0, sale.soldQuantity - returnedQty);
        if (quantity > remainingQty) {
          return { valid: false, message: `الكمية المدخلة أكبر من المتاح للإرجاع (${remainingQty})` };
        }
      }
    }
    return { valid: true };
  };

  // Check if form is valid
  const isFormValid = () => {
    if (!returnType || selectedProducts.length === 0 || !reason) return false;
    if (reason === "سبب آخر" && !customReason) return false;
    if (returnType === "عميل" && !selectedCustomerId) return false;
    
    // Check all quantities are valid
    for (const product of selectedProducts) {
      const validation = validateQuantity(product.productId, product.quantity, product.invoiceId);
      if (!validation.valid) return false;
    }
    
    return true;
  };

  // Reset form
  const resetForm = () => {
    setStep(1);
    setReturnType("");
    setSelectedCategories([]);
    setSelectedCustomerId("");
    setSelectedProducts([]);
    setReason("");
    setCustomReason("");
    setEditingReturn(null);
  };

  const handleEdit = (ret: Return) => {
    setEditingReturn(ret);
    setReturnType(ret.returnType);
    setStep(2);
    setReason(ret.reason);
    setSelectedCustomerId(
      ret.customerId || (ret.returnType === "عميل" ? POS_CASH_CUSTOMER_ID : "")
    );
    setSelectedProducts(ret.products);
    // Note: populating categories is harder as it's UI state not saved in Return object directly, 
    // but we can infer or leave empty as it's for filtering products.
    // For simplicity, we won't pre-select categories in edit mode unless we deduce them.
    
    setIsDetailsOpen(false);
    setIsAddDialogOpen(true);
  };

  // Handle add/update return
  const handleAddReturn = () => {
    if (createReturnMutation.isPending || updateMutation.isPending) return;
    const customer = customers.find(c => c.id === selectedCustomerId);
    const selectedEmployeeIds = Array.from(
      new Set(
        selectedProducts
          .map((product) => String(product.employeeId || ""))
          .filter(Boolean)
      )
    );

    if (returnType === "عميل" && selectedEmployeeIds.length > 1) {
      toast.error("لا يمكن جمع منتجات مباعة من أكثر من موظف في طلب إرجاع عميل واحد. أنشئ طلبًا منفصلًا لكل موظف.");
      return;
    }

    const resolvedEmployeeId =
      returnType === "عميل" ? (selectedEmployeeIds[0] || currentEmployee.id) : currentEmployee.id;
    const resolvedEmployeeName =
      returnType === "عميل"
        ? (selectedProducts.find((product) => String(product.employeeId || "") === String(resolvedEmployeeId))?.employeeName || currentEmployee.name)
        : currentEmployee.name;
    
    const returnData: Omit<Return, 'id'> = {
      returnType: returnType as "مستودعي" | "عميل",
      products: selectedProducts,
      reason: reason === "سبب آخر" ? customReason : reason,
      employeeId: resolvedEmployeeId,
      employeeName: resolvedEmployeeName,
      customerId: selectedCustomerId || undefined,
      customerName: customer?.name || undefined,
      date: new Date().toLocaleString('ar-JO'),
      status: editingReturn ? editingReturn.status : "معلق",
    };

    if (editingReturn) {
      updateMutation.mutate({ id: editingReturn.id, data: returnData });
    } else {
      createReturnMutation.mutate(returnData);
    }
  };

  // Handle admin decision
  const handleAdminDecision = (
    returnId: string,
    action: "warehouse" | "discard" | "damage_warehouse" | "reject"
  ) => {
    if (updateStatusMutation.isPending) return;
    if (action === "reject") {
      updateStatusMutation.mutate({ id: returnId, status: "مرفوض" });
    } else if (action === "warehouse") {
      updateStatusMutation.mutate({ id: returnId, status: "مقبول", adminAction: "warehouse" });
    } else if (action === "damage_warehouse") {
      updateStatusMutation.mutate({
        id: returnId,
        status: "مقبول – تم الإخراج",
        adminAction: "damage_warehouse",
      });
    } else {
      updateStatusMutation.mutate({ id: returnId, status: "مقبول – تم الإخراج", adminAction: "discard" });
    }
  };

  const statusColors: Record<string, string> = {
    "معلق": "bg-warning/10 text-warning border-warning/20",
    "مقبول": "bg-success/10 text-success border-success/20",
    "مقبول – تم الإخراج": "bg-orange-500/10 text-orange-500 border-orange-500/20",
    "مرفوض": "bg-destructive/10 text-destructive border-destructive/20",
  };

  const typeColors: Record<string, string> = {
    "مستودعي": "bg-primary/10 text-primary border-primary/20",
    "عميل": "bg-accent/10 text-accent border-accent/20",
  };

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-red-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-rose-400/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-red-500 to-rose-400 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <RotateCcw size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-red-500 to-rose-400 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">{translations.returnsPage.title[language]}</h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">{translations.returnsPage.subtitle[language]}</p>
            </div>
          </div>
        
          <Dialog open={isAddDialogOpen} onOpenChange={(open) => { setIsAddDialogOpen(open); if (!open) resetForm(); }}>
            {canCreateReturns && (
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus size={20} />
                {translations.returnsPage.newReturn[language]}
              </Button>
            </DialogTrigger>
            )}
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{translations.returnsPage.registerReturn[language]}</DialogTitle>
              </DialogHeader>
              
              <div className="space-y-4 mt-4">
                {/* Step 1: Return Type Selection */}
                {step === 1 && (
                  <div className="space-y-4">
                    <Label className="text-base font-semibold">نوع الإرجاع</Label>
                    <div className="grid grid-cols-2 gap-4">
                      <button
                        onClick={() => { setReturnType("مستودعي"); setStep(2); }}
                        className={`p-6 rounded-xl border-2 transition-all hover:border-primary hover:bg-primary/5 ${
                          returnType === "مستودعي" ? "border-primary bg-primary/10" : "border-border"
                        }`}
                      >
                        <Package size={32} className="mx-auto mb-2 text-primary" />
                        <p className="font-medium">إرجاع من مستودعي</p>
                      </button>
                      <button
                        onClick={() => { setReturnType("عميل"); setStep(2); }}
                        className={`p-6 rounded-xl border-2 transition-all hover:border-accent hover:bg-accent/5 ${
                          returnType === "عميل" ? "border-accent bg-accent/10" : "border-border"
                        }`}
                      >
                        <User size={32} className="mx-auto mb-2 text-accent" />
                        <p className="font-medium">إرجاع من عميل</p>
                      </button>
                    </div>
                  </div>
                )}

                {/* Step 2: Details based on return type */}
                {step === 2 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between mb-4">
                      <Badge variant="outline" className={typeColors[returnType]}>
                        {returnType === "مستودعي" ? "إرجاع من المستودع" : "إرجاع من عميل"}
                      </Badge>
                      <Button variant="ghost" size="sm" onClick={() => { setStep(1); setReturnType(""); setSelectedProducts([]); setSelectedCategories([]); setSelectedCustomerId(""); }}>
                        تغيير النوع
                      </Button>
                    </div>

                    {/* Warehouse Return Flow */}
                    {returnType === "مستودعي" && (
                      <>
                        {/* Category Multi-Select - Dropdown */}
                        <div>
                          <Label>اختر الفئة</Label>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="outline"
                                role="combobox"
                                className="w-full justify-between mt-2 h-9 text-sm font-normal"
                              >
                                <span className="truncate">
                                  {selectedCategories.length === 0
                                    ? "اختر الفئة"
                                    : selectedCategories.length === categories.length
                                    ? "كل الفئات"
                                    : `${selectedCategories.length} فئة مختارة`}
                                </span>
                                <ChevronDown size={16} className="opacity-50 shrink-0" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                              <ScrollArea className="max-h-60">
                                <div className="p-1 space-y-0.5">
                                  {categories.map(cat => {
                                    const isSelected = selectedCategories.includes(cat);
                                    return (
                                      <div
                                        key={cat}
                                        className={`flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer text-sm hover:bg-muted/50 ${
                                          isSelected ? "bg-muted" : ""
                                        }`}
                                        onClick={() => {
                                          if (isSelected) {
                                            setSelectedCategories(selectedCategories.filter(c => c !== cat));
                                          } else {
                                            setSelectedCategories([...selectedCategories, cat]);
                                          }
                                          setSelectedProducts([]);
                                        }}
                                      >
                                        <Checkbox
                                          checked={isSelected}
                                          className="pointer-events-none h-4 w-4"
                                        />
                                        <span>{cat}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </ScrollArea>
                              {selectedCategories.length > 0 && (
                                <div className="border-t p-1">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="w-full h-7 text-xs"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      setSelectedCategories([]);
                                      setSelectedProducts([]);
                                    }}
                                  >
                                    <X size={12} className="ml-1" />
                                    مسح الكل
                                  </Button>
                                </div>
                              )}
                            </PopoverContent>
                          </Popover>
                        </div>

                        {/* Products Selection */}
                        {selectedCategories.length > 0 && (
                          <div className="space-y-3">
                            {/* Product Search */}
                            <div className="relative">
                              <Search size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                              <Input
                                value={productSearchQuery}
                                onChange={(e) => {
                                  setProductSearchQuery(e.target.value);
                                  setDisplayCount(50);
                                }}
                                placeholder="ابحث عن منتج أو إصدار"
                                className="pr-10"
                              />
                              {productSearchQuery && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="absolute left-2 top-1/2 -translate-y-1/2 h-6 w-6"
                                  onClick={() => setProductSearchQuery("")}
                                >
                                  <X size={14} />
                                </Button>
                              )}
                            </div>
                            
                            <div className="flex items-center justify-between">
                              <Label>المنتجات ({filteredCategoryProducts.length})</Label>
                              {selectedProducts.length > 0 && (
                                <Badge variant="secondary">{selectedProducts.length} منتج مختار</Badge>
                              )}
                            </div>
                            
                            <ScrollArea className="h-48 rounded-lg border border-border">
                              <div className="p-2 space-y-2">
                                {displayedCategoryProducts.length === 0 ? (
                                  <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                                    <Package size={40} className="mb-2 opacity-50" />
                                    <p>لا توجد منتجات مطابقة</p>
                                  </div>
                                ) : (
                                  <>
                                    {displayedCategoryProducts.map(product => {
                                      const productId = String(product.id);
                                      const isSelected = selectedProducts.find(p => String(p.productId) === productId);
                                      const selectedProduct = selectedProducts.find(p => String(p.productId) === productId);
                                      const validation = selectedProduct ? validateQuantity(productId, selectedProduct.quantity) : { valid: true };
                                      
                                      return (
                                        <div 
                                          key={product.id} 
                                          role="button"
                                          tabIndex={0}
                                          onClick={() => toggleProductSelection(product)}
                                          onKeyDown={(e) => e.key === 'Enter' && toggleProductSelection(product)}
                                          className={`p-3 rounded-lg border-2 transition-all cursor-pointer select-none ${
                                            isSelected 
                                              ? "border-primary bg-primary/15 ring-2 ring-primary/30 shadow-sm" 
                                              : "border-border hover:border-primary/50 hover:bg-muted/50"
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                              <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <Checkbox
                                                  checked={!!isSelected}
                                                  onCheckedChange={() => toggleProductSelection(product)}
                                                  className="w-6 h-6 rounded-md border-2 border-primary data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                                                />
                                              </div>
                                              <div className="flex-1 min-w-0">
                                                <ProductVersionsPopover
                                                  productName={product.name}
                                                  versions={product.versions || []}
                                                >
                                                  <div className="cursor-pointer" onClick={(e) => e.stopPropagation()}>
                                                    <p className="font-medium truncate">{product.name}</p>
                                                    {product.versions && product.versions.length > 0 && (
                                                      <div className="mt-1">
                                                        <ColoredVersionsList versions={product.versions} maxShow={3} />
                                                      </div>
                                                    )}
                                                    <p className="text-xs text-muted-foreground mt-0.5">المتوفر: {product.stock}</p>
                                                  </div>
                                                </ProductVersionsPopover>
                                              </div>
                                            </div>
                                            {isSelected && (
                                              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                <div className="flex flex-col items-center gap-0.5">
                                                  <Label className="text-[10px] text-muted-foreground font-medium">الكمية</Label>
                                                  <Input
                                                    type="number"
                                                    min="1"
                                                    max={product.stock}
                                                    value={selectedProduct?.quantity || 1}
                                                    onChange={(e) =>
                                                      updateProductQuantity(
                                                        product.id,
                                                        Math.max(1, Math.min(product.stock ?? 999, parseInt(e.target.value) || 1))
                                                      )
                                                    }
                                                    className="w-16 h-9 text-center font-medium"
                                                    onClick={(e) => e.stopPropagation()}
                                                  />
                                                </div>
                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="icon"
                                                  className="h-9 w-9 text-destructive hover:bg-destructive/10"
                                                  onClick={() => toggleProductSelection(product)}
                                                >
                                                  <X size={16} />
                                                </Button>
                                              </div>
                                            )}
                                          </div>
                                          {isSelected && !validation.valid && (
                                            <p className="text-xs text-destructive mt-2 flex items-center gap-1">
                                              <AlertCircle size={12} />
                                              {validation.message}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })}
                                    
                                    {/* Load More Button */}
                                    {hasMoreProducts && (
                                      <Button
                                        variant="outline"
                                        className="w-full mt-2"
                                        onClick={() => setDisplayCount(prev => prev + 50)}
                                      >
                                        عرض المزيد ({filteredCategoryProducts.length - displayCount} متبقي)
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </ScrollArea>
                          </div>
                        )}

                        {/* Warehouse Reasons */}
                        <div>
                          <Label>سبب الإرجاع</Label>
                          <Select value={reason} onValueChange={setReason}>
                            <SelectTrigger>
                              <SelectValue placeholder="اختر السبب" />
                            </SelectTrigger>
                            <SelectContent>
                              {warehouseReasons.map(r => (
                                <SelectItem key={r} value={r}>{r}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </>
                    )}

                    {/* Customer Return Flow */}
                    {returnType === "عميل" && (
                      <>
                        {/* Customer Selection */}
                        <div>
                          <Label>اختر العميل</Label>
                          <Select value={selectedCustomerId} onValueChange={(v) => { setSelectedCustomerId(v); setSelectedProducts([]); }}>
                            <SelectTrigger>
                              <SelectValue placeholder="ابحث عن العميل" />
                            </SelectTrigger>
                            <SelectContent>
                              {customers.map((customer) => (
                                <SelectItem key={customer.id} value={customer.id}>
                                  {customer.name}
                                  {customer.phone ? ` — ${customer.phone}` : ""}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Customer Products */}
                        {selectedCustomerId && (
                          <div>
                            <Label>المنتجات المباعة للعميل</Label>
                            <div className="space-y-2 mt-2 max-h-48 overflow-y-auto">
                              {getCustomerProducts(selectedCustomerId).map((sale, idx) => {
                                const isSelected = selectedProducts.find(
                                  p => String(p.productId) === String(sale.productId) && String(p.invoiceId || '') === String(sale.invoiceId || '')
                                );
                                const selectedProduct = selectedProducts.find(
                                  p => String(p.productId) === String(sale.productId) && String(p.invoiceId || '') === String(sale.invoiceId || '')
                                );
                                const validation = selectedProduct ? validateQuantity(sale.productId, selectedProduct.quantity, sale.invoiceId) : { valid: true };
                                const productInfo = products.find(p => p.id === sale.productId);
                                
                                return (
                                  <div 
                                    key={`${sale.productId}-${idx}`} 
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => toggleProductSelection(sale, true)}
                                    onKeyDown={(e) => e.key === 'Enter' && toggleProductSelection(sale, true)}
                                    className={`p-3 rounded-lg border-2 transition-all cursor-pointer select-none ${
                                      isSelected 
                                        ? "border-primary bg-primary/15 ring-2 ring-primary/30 shadow-sm" 
                                        : "border-border hover:border-primary/50 hover:bg-muted/50"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-3 flex-1 min-w-0">
                                        <div 
                                          className="shrink-0" 
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <Checkbox
                                            checked={!!isSelected}
                                            onCheckedChange={() => toggleProductSelection(sale, true)}
                                            className="w-6 h-6 rounded-md border-2 border-primary data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                                          />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <ProductVersionsPopover
                                            productName={sale.productName}
                                            versions={productInfo?.versions || []}
                                          >
                                            <div className="cursor-pointer" onClick={(e) => e.stopPropagation()}>
                                              <p className="font-medium truncate">{sale.productName}</p>
                                              {productInfo?.versions && productInfo.versions.length > 0 && (
                                                <div className="mt-1">
                                                  <ColoredVersionsList versions={productInfo.versions} maxShow={3} />
                                                </div>
                                              )}
                                              <p className="text-xs text-muted-foreground mt-0.5">
                                                فاتورة: {sale.invoiceId} | تاريخ: {sale.saleDate} | المتاح للإرجاع: {sale.soldQuantity}
                                              </p>
                                            </div>
                                          </ProductVersionsPopover>
                                        </div>
                                      </div>
                                      {isSelected ? (
                                        <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                                          <div className="flex flex-col gap-0.5">
                                            <Label className="text-[10px] text-muted-foreground text-center font-medium">الكمية المراد إرجاعها</Label>
                                            <Input
                                              type="number"
                                              min="1"
                                              max={sale.soldQuantity}
                                              value={selectedProduct?.quantity ?? 1}
                                              onChange={(e) => {
                                                const val = Math.max(1, Math.min(sale.soldQuantity, parseInt(e.target.value) || 1));
                                                updateProductQuantity(sale.productId, val, sale.invoiceId);
                                              }}
                                              className="w-20 h-10 text-center font-bold text-lg"
                                              onClick={(e) => e.stopPropagation()}
                                            />
                                          </div>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-9 w-9 text-destructive hover:bg-destructive/10"
                                            onClick={() => toggleProductSelection(sale, true)}
                                          >
                                            <X size={16} />
                                          </Button>
                                        </div>
                                      ) : (
                                        <span className="text-xs text-muted-foreground shrink-0">انقر للتحديد</span>
                                      )}
                                    </div>
                                    {isSelected && (
                                      <p className="text-xs text-muted-foreground mt-2">
                                        يمكنك تعديل الكمية من 1 إلى {sale.soldQuantity}
                                      </p>
                                    )}
                                    {isSelected && !validation.valid && (
                                      <p className="text-xs text-destructive mt-2 flex items-center gap-1">
                                        <AlertCircle size={12} />
                                        {validation.message}
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                              {getCustomerProducts(selectedCustomerId).length === 0 && (
                                <p className="text-sm text-muted-foreground text-center py-4">لا توجد منتجات مباعة لهذا العميل</p>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Customer Reasons */}
                        <div>
                          <Label>سبب الإرجاع</Label>
                          <Select value={reason} onValueChange={setReason}>
                            <SelectTrigger>
                              <SelectValue placeholder="اختر السبب" />
                            </SelectTrigger>
                            <SelectContent>
                              {customerReasons.map(r => (
                                <SelectItem key={r} value={r}>{r}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </>
                    )}

                    {/* Custom Reason */}
                    {reason === "سبب آخر" && (
                      <div>
                        <Label>تفاصيل السبب</Label>
                        <Textarea
                          value={customReason}
                          onChange={(e) => setCustomReason(e.target.value)}
                          placeholder="اذكر سبب الإرجاع بالتفصيل"
                        />
                      </div>
                    )}

                    {/* Selected Products Summary */}
                    {selectedProducts.length > 0 && (
                      <div className="p-3 rounded-lg bg-muted/50 border border-border">
                        <p className="text-sm font-medium mb-2">المنتجات المختارة ({selectedProducts.length})</p>
                        <div className="space-y-1">
                          {selectedProducts.map(p => {
                            const isExt = String(p.productId).startsWith("ext:");
                            return (
                            <div
                              key={p.productId}
                              className={`flex justify-between text-sm gap-2 rounded px-1 py-0.5 ${isExt ? "bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/50" : ""}`}
                            >
                              <span className="flex flex-col gap-0.5 min-w-0">
                                {isExt && (
                                  <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                    {language === "ar" ? "منتج خارجي" : "External"}
                                  </span>
                                )}
                                <span>{p.productName}</span>
                              </span>
                              <span className="text-muted-foreground shrink-0">×{p.quantity}</span>
                            </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <Button 
                      onClick={handleAddReturn} 
                      className="w-full"
                      disabled={!isFormValid() || createReturnMutation.isPending || updateMutation.isPending}
                    >
                      {createReturnMutation.isPending || updateMutation.isPending ? "جاري التسجيل..." : "تسجيل الإرجاع"}
                    </Button>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="البحث برقم الإرجاع أو اسم المنتج..."
              className="pr-10"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {[
              { value: "all", label: "الكل" },
              { value: "pending", label: "معلقة" },
              { value: "warehouse", label: "تم إرجاعها للمستودع" },
              { value: "discarded", label: "تم إخراجها" },
            ].map(filter => (
              <button
                key={filter.value}
                onClick={() => setFilterStatus(filter.value)}
                className={`px-4 py-2 rounded-lg text-sm transition-all ${
                  filterStatus === filter.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted hover:bg-muted/80"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">إجمالي المرتجعات</p>
                <p className="text-2xl font-bold mt-1">{returns.length}</p>
              </div>
              <div className="p-3 rounded-xl bg-primary/10 text-primary">
                <RotateCcw size={24} />
              </div>
            </div>
          </div>
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">معلقة</p>
                <p className="text-2xl font-bold mt-1">
                  {returns.filter(r => r.status === "معلق").length}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-warning/10 text-warning">
                <AlertCircle size={24} />
              </div>
            </div>
          </div>
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">تم إرجاعها</p>
                <p className="text-2xl font-bold mt-1">
                  {returns.filter(r => r.status === "مقبول" && r.adminAction === "warehouse").length}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-success/10 text-success">
                <CheckCircle size={24} />
              </div>
            </div>
          </div>
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">تم إخراجها</p>
                <p className="text-2xl font-bold mt-1">
                  {returns.filter(r => r.status === "مقبول – تم الإخراج" || r.adminAction === "discard").length}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-orange-500/10 text-orange-500">
                <Trash2 size={24} />
              </div>
            </div>
          </div>
        </div>

        {/* Returns List */}
        <div className="space-y-4">
          {filteredReturns.map((returnItem) => (
            <div 
              key={returnItem.id} 
              className="glass-card rounded-xl p-6 cursor-pointer hover:border-primary/30 transition-all"
              onClick={() => { setSelectedReturn(returnItem); setIsDetailsOpen(true); }}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-destructive/10 flex items-center justify-center text-destructive">
                    <RotateCcw size={24} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-lg">{returnItem.id}</h3>
                      <Badge variant="outline" className={typeColors[returnItem.returnType]}>
                        {returnItem.returnType}
                      </Badge>
                      <Badge variant="outline" className={statusColors[returnItem.status]}>
                        {returnItem.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{returnItem.date}</p>
                  </div>
                </div>
                
                {returnItem.status === "معلق" && canEditReturns && (
                  <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {(() => {
                      const isProcessingThisRow =
                        updateStatusMutation.isPending && processingReturnId === String(returnItem.id);
                      return (
                        <>
                    <Button 
                      variant="outline" 
                      size="sm"
                      className="text-success hover:text-success hover:bg-success/10"
                      disabled={isProcessingThisRow}
                      onClick={() => handleAdminDecision(returnItem.id, "warehouse")}
                    >
                      <CheckCircle size={16} className="ml-1" />
                      {isProcessingThisRow ? "جاري المعالجة..." : "إرجاع للمستودع"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-amber-700 hover:text-amber-800 hover:bg-amber-500/10 border-amber-500/30"
                      disabled={isProcessingThisRow}
                      onClick={() => handleAdminDecision(returnItem.id, "damage_warehouse")}
                    >
                      <PackageX size={16} className="ml-1" />
                      {isProcessingThisRow ? "جاري المعالجة..." : "مستودع الإتلاف"}
                    </Button>
                    {returnItem.returnType !== "عميل" && (
                      <Button 
                        variant="outline" 
                        size="sm"
                        className="text-orange-500 hover:text-orange-500 hover:bg-orange-500/10"
                        disabled={isProcessingThisRow}
                        onClick={() => handleAdminDecision(returnItem.id, "discard")}
                      >
                        <Trash2 size={16} className="ml-1" />
                        إخراج من المخزون
                      </Button>
                    )}
                    <Button 
                      variant="outline" 
                      size="sm"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      disabled={isProcessingThisRow}
                      onClick={() => handleAdminDecision(returnItem.id, "reject")}
                    >
                      <XCircle size={16} className="ml-1" />
                      رفض
                    </Button>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-lg bg-muted/30 border border-border/50">
                <div className="flex items-center gap-3">
                  <Package size={18} className="text-muted-foreground" />
                  <div>
                    <p className="text-sm text-muted-foreground">عدد المنتجات</p>
                    <p className="font-medium">{returnItem.products.length} منتج</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <User size={18} className="text-muted-foreground" />
                  <div>
                    <p className="text-sm text-muted-foreground">المسؤول</p>
                    <p className="font-medium">{(isAdmin || returnItem.employeeName === (currentEmployee.name)) ? returnItem.employeeName : "—"}</p>
                  </div>
                </div>
                {returnItem.customerName && (
                  <div className="flex items-center gap-3">
                    <User size={18} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm text-muted-foreground">العميل</p>
                      <p className="font-medium">{returnItem.customerName}</p>
                    </div>
                  </div>
                )}
                <div>
                  <p className="text-sm text-muted-foreground">السبب</p>
                  <p className="font-medium text-sm">{returnItem.reason}</p>
                </div>
              </div>

              {returnItem.products.some((p) => String(p.productId).startsWith("ext:")) && (
                <div className="mt-3 rounded-lg border border-amber-400/70 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-600/60 dark:bg-amber-950/40 dark:text-amber-100">
                  <p className="font-semibold">
                    {language === "ar" ? "ملاحظة:" : "Note:"}{" "}
                    {language === "ar"
                      ? "يتضمن هذا الإرجاع منتجاً خارجياً (مخزون شراء خارجي)."
                      : "This return includes an external purchase product."}
                  </p>
                </div>
              )}
            </div>
          ))}

          {filteredReturns.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              <RotateCcw size={48} className="mx-auto mb-4 opacity-50" />
              <p>لا توجد مرتجعات</p>
            </div>
          )}
        </div>
      </div>

      {/* Details Dialog */}
      <Dialog open={isDetailsOpen} onOpenChange={setIsDetailsOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye size={20} />
              تفاصيل الإرجاع {selectedReturn?.id}
            </DialogTitle>
          </DialogHeader>
          
          {selectedReturn && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">نوع الإرجاع</p>
                  <Badge variant="outline" className={typeColors[selectedReturn.returnType]}>
                    {selectedReturn.returnType}
                  </Badge>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">الحالة</p>
                  <Badge variant="outline" className={statusColors[selectedReturn.status]}>
                    {selectedReturn.status}
                  </Badge>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">الموظف المسؤول</p>
                  <p className="font-medium">{(isAdmin || selectedReturn.employeeName === (currentEmployee.name)) ? selectedReturn.employeeName : "—"}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">التاريخ</p>
                  <p className="font-medium">{selectedReturn.date}</p>
                </div>
                {selectedReturn.customerName && (
                  <div className="col-span-2">
                    <p className="text-sm text-muted-foreground">العميل</p>
                    <p className="font-medium">{selectedReturn.customerName}</p>
                  </div>
                )}
              </div>

              <div>
                <p className="text-sm text-muted-foreground mb-2">سبب الإرجاع</p>
                <p className="p-3 rounded-lg bg-warning/5 border border-warning/10">{selectedReturn.reason}</p>
              </div>

              <div>
                <p className="text-sm text-muted-foreground mb-2">المنتجات ({selectedReturn.products.length})</p>
                <div className="space-y-2">
                  {selectedReturn.products.map((product, idx) => {
                    const isExt = String(product.productId).startsWith("ext:");
                    return (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg border ${
                        isExt
                          ? "bg-amber-50/90 border-amber-400/70 dark:bg-amber-950/40 dark:border-amber-600/50"
                          : "bg-muted/30 border-border/50"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0 space-y-1">
                          {isExt && (
                            <Badge className="text-[10px] px-2 py-0 bg-amber-600 text-white border-0 hover:bg-amber-600">
                              {language === "ar" ? "منتج خارجي" : "External product"}
                            </Badge>
                          )}
                          <p className="font-medium">{product.productName}</p>
                          {isExt && (
                            <p className="text-xs text-amber-900/90 dark:text-amber-200/95">
                              {language === "ar"
                                ? "ملاحظة: بند من مخزون الشراء الخارجي."
                                : "From external purchase inventory."}
                            </p>
                          )}
                        </div>
                        <Badge variant="secondary">×{product.quantity}</Badge>
                      </div>
                      {product.invoiceId && (
                        <p className="text-xs text-muted-foreground mt-1">
                          فاتورة: {product.invoiceId} | تاريخ البيع: {product.saleDate}
                        </p>
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {selectedReturn && (canEditReturns || canDeleteReturns) && (
             <div className="mt-6 flex gap-2">
               {canEditReturns && (
               <Button 
                 variant="outline" 
                 className="flex-1"
                 onClick={() => {
                   if (selectedReturn) {
                     handleEdit(selectedReturn);
                   }
                 }}
               >
                 {language === "ar" ? "تعديل" : "Edit"}
               </Button>
               )}
               {canDeleteReturns && (
               <Button 
                 variant="outline" 
                 className="flex-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                 onClick={() => {
                    setIsDetailsOpen(false);
                    handleDelete(selectedReturn.id);
                 }}
               >
                 <Trash2 size={16} className="mr-2" />
                 {language === "ar" ? "حذف الإرجاع" : "Delete Return"}
               </Button>
               )}
             </div>
           )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {language === "ar" ? "هل أنت متأكد؟" : "Are you sure?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {language === "ar" 
                ? "هذا الإجراء لا يمكن التراجع عنه. سيتم حذف سجل الإرجاع نهائياً." 
                : "This action cannot be undone. The return record will be permanently deleted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {language === "ar" ? "إلغاء" : "Cancel"}
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => returnToDelete && deleteMutation.mutate(returnToDelete)}
              className="bg-destructive hover:bg-destructive/90"
            >
              {language === "ar" ? "حذف" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
