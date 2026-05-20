import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { ProductVersionsPopover, ColoredVersionsList } from "@/components/ProductVersionsPopover";
import { Plus, Search, User, ShoppingCart, CreditCard, Banknote, Receipt, Wallet, Crown, Minus, Printer, Eye, Filter, AlertCircle, Check, X, Tag, Trash2, Edit, Users, ChevronDown } from "lucide-react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts, Product as ApiProduct } from "@/api/products";
import { getEmployees, Employee } from "@/api/employees";
import { useAuth } from "@/contexts/AuthContext";
import { getSales, getSale, createSale, updateSale, deleteSale, Sale as ApiSale } from "@/api/sales";
import { getCustomers, createCustomer, updateCustomer, deleteCustomer, Customer as ApiCustomer } from "@/api/customers";
import { getEmployeeExternalInventory, ExternalInventoryItem } from "@/api/externalInventory";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { getReturns } from "@/api/returns";
import {
  adjustedSaleTotals,
  getReturnedQtyForInvoice,
  returnedQtyByInvoiceFromReturns,
} from "@/lib/saleReturnsAdjust";
import { formatPaymentBreakdownDisplay, payMethodLabelAr } from "@/lib/splitPaymentDisplay";

/** حقول ربط فاتورة بمرتجع — قد تصل من SQL Server بأحرف مختلفة */
function pickSaleReissueField(
  sale: Record<string, unknown> | undefined,
  canonical: "reissuedFromInvoiceId" | "reissueSourceReturnId"
): string | null {
  if (!sale || typeof sale !== "object") return null;
  const want = canonical.toLowerCase();
  const direct = sale[canonical];
  if (direct != null && String(direct).trim() !== "") return String(direct).trim();
  for (const key of Object.keys(sale)) {
    if (String(key).toLowerCase() === want) {
      const v = sale[key];
      if (v != null && String(v).trim() !== "") return String(v).trim();
    }
  }
  return null;
}

interface Customer {
  id: string;
  name: string;
  phone: string;
}

interface SaleItem {
  productId: string;
  productName: string;
  quantity: number;
  originalPrice: number;
  sellingPrice: number;
  costPrice: number;
  minSellPrice: number;
  pricingMode: 'vip' | 'mid' | 'low' | 'custom';
}

interface Sale {
  id: string;
  customer: Customer;
  items: SaleItem[];
  total: number;
  paymentType: "كاش" | "تقسيط ذمة" | "فيزا" | "محفظة" | "مقسّم" | "كليك";
  priceLevel: "VIP" | "متوسط" | "منخفض";
  paidAmount: number;
  remainingAmount: number;
  employeeId: string;
  employeeName: string;
  date: string;
  dueDate?: string | null;
  lastPaymentDate?: string | null;
  payments?: { id: string; amount: number; date: string; dueAfterPayment?: string | null; payMethod?: string | null }[];
  /** فاتورة قديمة أُلغيت بعد مرتجع جزئي */
  reissuedFromInvoiceId?: string | null;
  /** المرتجع الذي أدى لإنشاء هذه الفاتورة */
  reissueSourceReturnId?: string | null;
}

export default function Sales() {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreateSales = isAdmin || hasPermission('manage_sales') || hasPermission('create_sales');
  const canEditSales = isAdmin || hasPermission('manage_sales') || hasPermission('edit_sales');
  const canDeleteSales = isAdmin || hasPermission('manage_sales') || hasPermission('delete_sales');

  // Fetch data
  const { data: apiProducts = [] } = useQuery({ 
    queryKey: ['products'], 
    queryFn: getProducts 
  });
  
  const { data: apiEmployees = [] } = useQuery({ 
    queryKey: ['employees'], 
    queryFn: getEmployees 
  });
  
  const { data: apiSales = [] } = useQuery({ 
    queryKey: ['sales', isAdmin ? 'all' : user?.id], 
    queryFn: () => getSales(isAdmin ? undefined : user?.id || undefined)
  });

  const { data: apiReturns = [] } = useQuery({
    queryKey: ['returns', isAdmin ? 'all' : user?.id],
    queryFn: () => getReturns(isAdmin ? undefined : user?.id || undefined),
  });

  const { data: apiCustomers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: getCustomers
  });

  const createCustomerMutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: "تمت العملية", description: "تم إضافة العميل بنجاح" });
      setNewCustomerForm({ name: "", phone: "", email: "", address: "", notes: "" });
      setIsAddCustomerOpen(false);
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل إضافة العميل", variant: "destructive" });
    }
  });

  const updateCustomerMutation = useMutation({
    mutationFn: ({ id, data }: { id: string, data: Partial<ApiCustomer> }) => updateCustomer(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: "تم التحديث", description: "تم تحديث بيانات العميل بنجاح" });
      setEditingCustomer(null);
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل تحديث بيانات العميل", variant: "destructive" });
    }
  });

  const deleteCustomerMutation = useMutation({
    mutationFn: deleteCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: "تم الحذف", description: "تم حذف العميل بنجاح" });
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل حذف العميل", variant: "destructive" });
    }
  });

  const createSaleMutation = useMutation({
    mutationFn: createSale,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['externalInventory'] });
      queryClient.invalidateQueries({ queryKey: ['monthlyPerformance'] });
      queryClient.invalidateQueries({ queryKey: ['accountingDashboard'] });
      toast({ title: "تمت العملية", description: "تم إضافة المبيعة بنجاح" });
      setIsAddDialogOpen(false);
      resetForm();
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل إضافة المبيعة", variant: "destructive" });
    },
    onSettled: () => setIsSaleSubmitting(false),
  });

  const updateSaleMutation = useMutation({
    mutationFn: ({ id, data }: { id: string, data: Partial<ApiSale> }) => updateSale(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['externalInventory'] });
      queryClient.invalidateQueries({ queryKey: ['monthlyPerformance'] });
      queryClient.invalidateQueries({ queryKey: ['accountingDashboard'] });
      toast({ title: "تم التحديث", description: "تم تحديث المبيعة بنجاح" });
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل تحديث المبيعة", variant: "destructive" });
    },
    onSettled: () => setIsSaleSubmitting(false),
  });

  const deleteSaleMutation = useMutation({
    mutationFn: deleteSale,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['externalInventory'] });
      queryClient.invalidateQueries({ queryKey: ['monthlyPerformance'] });
      queryClient.invalidateQueries({ queryKey: ['accountingDashboard'] });
      toast({ title: "تم الحذف", description: "تم حذف المبيعة بنجاح" });
      setIsDeleteDialogOpen(false);
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل حذف المبيعة", variant: "destructive" });
    }
  });

  // Transform API data to local format
  const products = useMemo(() => apiProducts.map(p => ({
    id: p.id,
    name: p.name,
    vipPrice: p.priceVip,
    mediumPrice: p.priceMid,
    lowPrice: p.priceLow,
    minSellPrice: p.minSellPrice,
    costPrice: p.cost,
    category: p.category,
    stock: p.stock,
    versions: p.versions
  })), [apiProducts]);

  /** بنود تحرير الفاتورة من استجابة API عند تعذُّر ملء القائمة من بطاقة المبيعات */
  const mapFetchedProductsToSaleItems = useCallback(
    (prods: NonNullable<ApiSale["products"]>): SaleItem[] =>
      (prods || []).map((p) => {
        const catalog = products.find((pr) => String(pr.id) === String(p.productId));
        return {
          productId: String(p.productId),
          productName: p.productName || catalog?.name || String(p.productId),
          quantity: Number(p.quantity) || 0,
          originalPrice: Number(p.price) || 0,
          sellingPrice: Number(p.price) || 0,
          costPrice: Number(p.cost ?? catalog?.costPrice) || 0,
          minSellPrice: Number(catalog?.minSellPrice) || 0,
          pricingMode: "mid" as SaleItem["pricingMode"],
        };
      }),
    [products]
  );

  const existingCustomers = useMemo(() => {
    // Extract customers from sales history + employees + registered customers
    const customers = new Map<string, Customer>();

    if (isAdmin) {
      // Admin: show all registered customers and all employees
      apiCustomers.forEach(c => customers.set(c.id, { id: c.id, name: c.name, phone: c.phone || "" }));
      apiEmployees.forEach(e => {
        if (!customers.has(e.id)) {
          customers.set(e.id, { id: e.id, name: e.name, phone: e.phone });
        }
      });
    } else {
      // موظف: عرض عملاء هذا الموظف فقط (من مبيعاته + العملاء المسجلين اللي باع لهم)
      const myCustomerIds = new Set(apiSales.map(s => s.customerId).filter(Boolean));
      apiCustomers.forEach(c => {
        if (myCustomerIds.has(c.id)) {
          customers.set(c.id, { id: c.id, name: c.name, phone: c.phone || "" });
        }
      });
    }

    // Add customers from sales history (if not already present)
    apiSales.forEach(s => {
      if (s.customerId && s.customerName && !customers.has(s.customerId)) {
        customers.set(s.customerId, { id: s.customerId, name: s.customerName, phone: "" });
      }
    });

    return Array.from(customers.values());
  }, [apiEmployees, apiSales, apiCustomers, isAdmin]);

  const sales = useMemo(() => apiSales.map(sale => {
    const customer = { 
      id: sale.customerId || "unknown", 
      name: sale.customerName || "عميل نقدي", 
      phone: "" 
    };
    
    // Determine payment type and price level (simplified logic or default)
    const paymentType = (
      sale.paymentMethod === "credit"
        ? "تقسيط ذمة"
        : sale.paymentMethod === "card"
          ? "فيزا"
          : sale.paymentMethod === "wallet"
            ? "محفظة"
            : sale.paymentMethod === "split"
              ? "مقسّم"
              : sale.paymentMethod === "click"
                ? "كليك"
                : "كاش"
    ) as any;
    
    return {
      id: sale.id,
      status: (sale as any).status,
      reissuedFromInvoiceId: pickSaleReissueField(sale as Record<string, unknown>, "reissuedFromInvoiceId"),
      reissueSourceReturnId: pickSaleReissueField(sale as Record<string, unknown>, "reissueSourceReturnId"),
      customer,
      items: (sale.products ?? []).map(p => {
        const product = products.find(pr => pr.id === p.productId);
        return {
          productId: p.productId,
          productName: p.productName,
          quantity: p.quantity,
          originalPrice: p.price,
          sellingPrice: p.price,
          costPrice: product?.cost || 0,
          minSellPrice: product?.minSellPrice || 0,
          pricingMode: 'mid' // Default
        };
      }),
      total: sale.total,
      paymentType,
      priceLevel: "متوسط", // Default
      paidAmount: sale.paidAmount !== undefined ? sale.paidAmount : (sale.paymentMethod === 'credit' ? 0 : sale.total),
      remainingAmount: sale.remainingAmount !== undefined ? sale.remainingAmount : (sale.paymentMethod === 'credit' ? sale.total : 0),
      employeeId: sale.employeeId,
      employeeName: sale.employeeName,
      date: sale.createdAt.replace('T', ' ').slice(0, 16),
      dueDate: sale.dueDate || null,
      lastPaymentDate: sale.lastPaymentDate || null,
      payments: Array.isArray((sale as any).payments) ? (sale as any).payments : []
    };
  }), [apiSales, products]);

  const returnedQtyByInvoice = useMemo(() => returnedQtyByInvoiceFromReturns(apiReturns), [apiReturns]);

  const getReturnedQty = (invoiceId: string, productId: string) =>
    getReturnedQtyForInvoice(returnedQtyByInvoice, invoiceId, productId);

  const invoiceHasAcceptedReturn = (invoiceId: string) =>
    Array.from(returnedQtyByInvoice.get(String(invoiceId))?.values() || []).some((qty) => (Number(qty) || 0) > 0);

  const visibleSales = useMemo(() => {
    let list = sales.filter(s => s.status !== 'cancelled' && s.status !== 'ملغي');
    if (!isAdmin) {
      const uid = user?.id;
      if (!uid) return [];
      list = list.filter(s => String(s.employeeId) === String(uid));
    }
    
    return list.map((sale) => {
      const api = apiSales.find((s) => String(s.id) === String(sale.id));
      if (!api) return sale;
      const adj = adjustedSaleTotals(
        {
          id: api.id,
          status: (api as { status?: string }).status,
          total: api.total,
          paidAmount: api.paidAmount,
          products: (api.products || []).map((p) => ({
            productId: String(p.productId),
            quantity: p.quantity,
            price: p.price,
          })),
        },
        returnedQtyByInvoice
      );
      return { ...sale, total: adj.total, remainingAmount: adj.remainingAmount, paidAmount: adj.paidAmount };
    });
  }, [sales, apiSales, isAdmin, user?.id, returnedQtyByInvoice]);

  const categories = useMemo(() => [...new Set(products.map(p => p.category))], [products]);

  // const [sales, setSales] = useState<Sale[]>(initialSales); // Removed local state for sales
  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);
  /** أثناء التعديل: مجموع الكميات لكل منتج في الفاتورة الأصلية (يُضاف للمتاح في الواجهة) */
  const [editingSaleOriginalQtyByProduct, setEditingSaleOriginalQtyByProduct] = useState<Record<string, number>>({});
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [showUnpaidOnly, setShowUnpaidOnly] = useState(false);
  const [newPaymentAmount, setNewPaymentAmount] = useState("");
  const [nextDueDate, setNextDueDate] = useState("");
  const printRef = useRef<HTMLDivElement>(null);
  
  const [customerType, setCustomerType] = useState<"existing" | "new">("existing");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [newCustomer, setNewCustomer] = useState({ name: "", phone: "" });
  // Admin: choose seller employee
  const [selectedSellerId, setSelectedSellerId] = useState<string>(user?.id || "");
  /** المدير وهو البائع: بيع من المخزون العام (products.stock) دون اشتراط سحب */
  const adminSellingFromMainStock =
    isAdmin && String(selectedSellerId || "") === String(user?.id || "");

  // Customer Management State
  const [isCustomersDialogOpen, setIsCustomersDialogOpen] = useState(false);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<ApiCustomer | null>(null);
  const [newCustomerForm, setNewCustomerForm] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    notes: ""
  });

  const handleAddCustomer = () => {
    createCustomerMutation.mutate({
      name: newCustomerForm.name,
      phone: newCustomerForm.phone,
      email: newCustomerForm.email,
      address: newCustomerForm.address,
      notes: newCustomerForm.notes
    });
  };

  const handleUpdateCustomer = () => {
    if (!editingCustomer) return;
    updateCustomerMutation.mutate({
      id: editingCustomer.id,
      data: {
        name: editingCustomer.name,
        phone: editingCustomer.phone,
        email: editingCustomer.email,
        address: editingCustomer.address,
        notes: editingCustomer.notes
      }
    });
  };
  const [selectedItems, setSelectedItems] = useState<SaleItem[]>([]);
  const [paymentType, setPaymentType] = useState<Sale["paymentType"]>("كاش");
  const [priceLevel, setPriceLevel] = useState<"VIP" | "متوسط" | "منخفض">("متوسط");
  const [paidAmount, setPaidAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [manualTotal, setManualTotal] = useState<string>("");
  
  // Category selection for products
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  
  // Product search within modal
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [displayCount, setDisplayCount] = useState(50);
  
  // External inventory selection
  const [selectedExternal, setSelectedExternal] = useState<ExternalInventoryItem | null>(null);
  const [externalQuantity, setExternalQuantity] = useState<string>("");
  const [externalPriceLevel, setExternalPriceLevel] = useState<"VIP" | "متوسط" | "منخفض" | "الحد الأدنى">("متوسط");

  // Price validation errors
  const [priceErrors, setPriceErrors] = useState<Record<string, string>>({});
  // Prevent double submit on complete sale
  const [isSaleSubmitting, setIsSaleSubmitting] = useState(false);

  // Load employee external inventory
  const { data: externalInventory = [] } = useQuery({
    queryKey: ['externalInventory', selectedSellerId],
    queryFn: () => getEmployeeExternalInventory(selectedSellerId || ""),
    enabled: !!selectedSellerId
  });

  // Load employee warehouse stock from the same source used in the warehouse page
  const { data: sellerWarehouses = [] } = useQuery({
    queryKey: ['employeeWarehouses', 'employee', selectedSellerId],
    queryFn: () => getEmployeeWarehouses(selectedSellerId || ""),
    enabled: !!selectedSellerId && isAddDialogOpen && !adminSellingFromMainStock,
  });

  const availableByProductId = useMemo(() => {
    const map: Record<string, number> = {};

    if (adminSellingFromMainStock) {
      for (const p of apiProducts) {
        const pid = String(p.id);
        if (pid.toLowerCase().startsWith("ext:")) continue;
        const stock = Number(p.stock) || 0;
        const credited =
          editingSaleId ? Number(editingSaleOriginalQtyByProduct[pid]) || 0 : 0;
        const avail = stock + credited;
        if (avail > 0) map[pid] = avail;
      }
      return map;
    }

    const sellerWarehouse =
      sellerWarehouses.find((warehouse: any) => String(warehouse.id) === String(selectedSellerId)) ??
      sellerWarehouses[0];

    (sellerWarehouse?.products || []).forEach((item: any) => {
      if (item.status !== "withdrawn") return;
      const productId = String(item.productId);
      map[productId] = (map[productId] || 0) + (Number(item.quantity) || 0);
    });

    if (editingSaleId) {
      for (const [pid, q] of Object.entries(editingSaleOriginalQtyByProduct)) {
        if (String(pid).toLowerCase().startsWith("ext:")) continue;
        const cred = Number(q) || 0;
        if (cred <= 0) continue;
        map[pid] = (map[pid] || 0) + cred;
      }
    }

    return map;
  }, [
    adminSellingFromMainStock,
    apiProducts,
    editingSaleId,
    editingSaleOriginalQtyByProduct,
    sellerWarehouses,
    selectedSellerId,
  ]);

  const currentSellerWarehouse = useMemo(
    () => sellerWarehouses.find((warehouse: any) => String(warehouse.id) === String(selectedSellerId)) ?? sellerWarehouses[0],
    [sellerWarehouses, selectedSellerId]
  );

  const saleableProducts = useMemo(() => {
    if (adminSellingFromMainStock) {
      return apiProducts
        .filter((p) => {
          const pid = String(p.id);
          if (pid.toLowerCase().startsWith("ext:")) return false;
          const stock = Number(p.stock) || 0;
          const credited =
            editingSaleId ? Number(editingSaleOriginalQtyByProduct[pid]) || 0 : 0;
          return stock + credited > 0;
        })
        .map((p) => {
          const pid = String(p.id);
          const stock = Number(p.stock) || 0;
          const credited =
            editingSaleId ? Number(editingSaleOriginalQtyByProduct[pid]) || 0 : 0;
          return {
            id: pid,
            name: p.name,
            vipPrice: Number(p.priceVip) || 0,
            mediumPrice: Number(p.priceMid) || 0,
            lowPrice: Number(p.priceLow) || 0,
            minSellPrice: Number(p.minSellPrice) || 0,
            costPrice: Number(p.cost) || 0,
            category: p.category || "بدون فئة",
            stock: stock + credited,
            versions: p.versions || [],
          };
        });
    }

    const grouped = new Map<string, typeof products[number]>();

    (currentSellerWarehouse?.products || []).forEach((item: any) => {
      if (item.status !== "withdrawn") return;
      const productId = String(item.productId);
      const baseProduct = products.find((product) => String(product.id) === productId);
      const existing = grouped.get(productId);
      const quantity = Number(item.quantity) || 0;

      if (existing) {
        existing.stock = (Number(existing.stock) || 0) + quantity;
        return;
      }

      grouped.set(productId, {
        id: productId,
        name: item.nameAr || item.nameEn || item.productName || baseProduct?.name || `منتج ${productId}`,
        vipPrice: Number(item.priceVip ?? baseProduct?.vipPrice) || 0,
        mediumPrice: Number(item.priceMid ?? baseProduct?.mediumPrice) || 0,
        lowPrice: Number(item.priceLow ?? baseProduct?.lowPrice) || 0,
        minSellPrice: Number(baseProduct?.minSellPrice) || 0,
        costPrice: Number(item.costPrice ?? item.cost ?? baseProduct?.costPrice) || 0,
        category: baseProduct?.category || "بدون فئة",
        stock: quantity,
        versions: baseProduct?.versions || [],
      });
    });

    if (editingSaleId) {
      for (const [pid, q] of Object.entries(editingSaleOriginalQtyByProduct)) {
        if (String(pid).toLowerCase().startsWith("ext:")) continue;
        const cred = Number(q) || 0;
        if (cred <= 0) continue;
        const productId = String(pid);
        const baseProduct = products.find((product) => String(product.id) === productId);
        const existing = grouped.get(productId);
        if (existing) {
          existing.stock = (Number(existing.stock) || 0) + cred;
        } else if (baseProduct) {
          grouped.set(productId, {
            id: productId,
            name: baseProduct.name,
            vipPrice: Number(baseProduct.vipPrice) || 0,
            mediumPrice: Number(baseProduct.mediumPrice) || 0,
            lowPrice: Number(baseProduct.lowPrice) || 0,
            minSellPrice: Number(baseProduct.minSellPrice) || 0,
            costPrice: Number(baseProduct.costPrice) || 0,
            category: baseProduct.category || "بدون فئة",
            stock: cred,
            versions: baseProduct.versions || [],
          });
        }
      }
    }

    return Array.from(grouped.values());
  }, [
    adminSellingFromMainStock,
    apiProducts,
    currentSellerWarehouse,
    editingSaleId,
    editingSaleOriginalQtyByProduct,
    products,
  ]);

  // Ensure seller defaults to current user once available
  useEffect(() => {
    if (!selectedSellerId && user?.id) {
      setSelectedSellerId(user.id);
    }
  }, [user?.id]);

  // Clear external selection when seller changes
  useEffect(() => {
    setSelectedExternal(null);
    setExternalQuantity("");
  }, [selectedSellerId]);
  
  // Filtered and displayed products with search
  const filteredProducts = useMemo(() => {
    let result = saleableProducts;
    if (selectedCategories.length > 0) {
      result = saleableProducts.filter(p => selectedCategories.includes(p.category));
    }
    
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
  }, [selectedCategories, productSearchQuery, saleableProducts]);
  
  const displayedProducts = useMemo(() => filteredProducts.slice(0, displayCount), [filteredProducts, displayCount]);
  const hasMoreProducts = displayCount < filteredProducts.length;

  const filteredSales = visibleSales.filter(s => {
    const matchesSearch = s.id.includes(searchQuery) || 
      s.customer.name.includes(searchQuery) ||
      s.customer.phone.includes(searchQuery);
    
    if (showUnpaidOnly) {
      return matchesSearch && s.remainingAmount > 0;
    }
    return matchesSearch;
  });

  const formatMoney = (n: number) => Math.round(n * 100) / 100;

  const clampNonNegative = (val: string, isInt = false, minVal = 0): string => {
    if (val === '' || val === '-') return val;
    const num = isInt ? parseInt(val, 10) : parseFloat(val);
    if (!isNaN(num) && num < minVal) return String(minVal);
    return val;
  };

  const calculateTotal = () => {
    const total = selectedItems.reduce((acc, item) => {
      const itemTotal = (Number(item.sellingPrice) || 0) * (Number(item.quantity) || 0);
      return acc + (isNaN(itemTotal) ? 0 : itemTotal);
    }, 0);
    return formatMoney(total);
  };

  const getEffectiveTotal = () => {
    if (manualTotal && parseFloat(manualTotal) > 0) {
      return formatMoney(parseFloat(manualTotal));
    }
    return calculateTotal();
  };

  const getProductPrice = (product: typeof products[0], level: "VIP" | "متوسط" | "منخفض") => {
    let price = 0;
    switch (level) {
      case "VIP": price = Number(product.vipPrice) || Number(product.mediumPrice) || 0; break;
      case "متوسط": price = Number(product.mediumPrice) || Number(product.vipPrice) || 0; break;
      case "منخفض": price = Number(product.lowPrice) || Number(product.mediumPrice) || 0; break;
      default: price = Number(product.mediumPrice) || 0;
    }
    return price;
  };

  const handleAddSale = async () => {
    if (isSaleSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending) return;
    setIsSaleSubmitting(true);
    let customerId = selectedCustomerId;
    let customerName = "";
    
    if (customerType === "existing") {
      const customer = existingCustomers.find(c => c.id === selectedCustomerId);
      if (!customer) return; // Should not happen if validation is correct
      customerId = customer.id;
      customerName = customer.name;
    } else {
      // Create new customer
      try {
        const newCust = await createCustomerMutation.mutateAsync({
          name: newCustomer.name,
          phone: newCustomer.phone,
        });
        customerId = newCust.id;
        customerName = newCust.name;
      } catch (error) {
        toast({
          title: "خطأ",
          description: "فشل إنشاء العميل الجديد",
          variant: "destructive"
        });
        setIsSaleSubmitting(false);
        return;
      }
    }

    let total = getEffectiveTotal();
    const orig = editingSaleId ? apiSales.find((s) => String(s.id) === String(editingSaleId)) : undefined;
    if (editingSaleId && orig && invoiceHasAcceptedReturn(editingSaleId)) {
      total = adjustedSaleTotals(
        {
          id: orig.id,
          status: (orig as { status?: string }).status,
          total: orig.total,
          paidAmount: orig.paidAmount,
          products: orig.products || [],
        },
        returnedQtyByInvoice
      ).total;
    }

    if (editingSaleId && orig && invoiceHasAcceptedReturn(editingSaleId)) {
      const norm = (rows: { productId: string; quantity?: number; price?: number }[]) =>
        [...rows]
          .map((x) => ({
            pid: String(x.productId),
            q: Number(x.quantity) || 0,
            pr: Number(x.price) || 0,
          }))
          .sort((a, b) => a.pid.localeCompare(b.pid));
      if (
        JSON.stringify(norm(orig.products || [])) !==
        JSON.stringify(
          norm(
            selectedItems.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              price: i.sellingPrice,
            }))
          )
        )
      ) {
        toast({
          title: "لا يمكن تغيير بنود الفاتورة",
          description:
            "فاتورة عليها مرتجع مقبول: يُسمح بتعديل الذمة (المدفوع والمتبقي) فقط دون تغيير المنتجات أو الكميات أو الأسعار.",
          variant: "destructive",
        });
        setIsSaleSubmitting(false);
        return;
      }
    }

    if (editingSaleId && Object.keys(editingSaleOriginalQtyByProduct).length > 0) {
      const newQtyByProduct: Record<string, number> = {};
      for (const it of selectedItems) {
        const pid = String(it.productId);
        newQtyByProduct[pid] = (newQtyByProduct[pid] || 0) + (Number(it.quantity) || 0);
      }
      for (const [pid, origQ] of Object.entries(editingSaleOriginalQtyByProduct)) {
        const need = Number(origQ) || 0;
        if (need <= 0) continue;
        const now = newQtyByProduct[pid] ?? 0;
        if (now + 1e-9 < need) {
          toast({
            title: "لا يمكن تنقيص الكمية",
            description:
              "لا يمكن تقليل كمية أي منتج كان في الفاتورة. لإرجاع القطع استخدم المرتجع من صفحة المرتجعات.",
            variant: "destructive",
          });
          setIsSaleSubmitting(false);
          return;
        }
      }
    }

    // Fix: Ensure paid amount is total for non-credit payment types
    const paid = (paymentType === "كاش" || paymentType === "فيزا" || paymentType === "محفظة") 
      ? total 
      : (parseFloat(paidAmount) || 0);
    const remaining = total - paid;

    // Validation: Ensure paid amount doesn't exceed total for credit
    if (paymentType === "تقسيط ذمة" && paid > total) {
      toast({
        title: "خطأ في المبلغ",
        description: "المبلغ المدفوع لا يمكن أن يتجاوز المجموع الكلي",
        variant: "destructive"
      });
      setIsSaleSubmitting(false);
      return;
    }

    if (paymentType === "تقسيط ذمة" && !dueDate) {
      toast({
        title: "بيانات ناقصة",
        description: "يجب إدخال تاريخ الاستحقاق لمبيعات الذمة",
        variant: "destructive"
      });
      setIsSaleSubmitting(false);
      return;
    }

    const sumMinByLine = selectedItems.reduce((acc, item) => {
      if (String(item.productId).startsWith("ext:")) return acc;
      const q = Number(item.quantity) || 0;
      const floor = Number(item.minSellPrice) || 0;
      return acc + floor * q;
    }, 0);
    for (const item of selectedItems) {
      if (String(item.productId).startsWith("ext:")) continue;
      const minSell = Number(item.minSellPrice) || 0;
      const sp = Number(item.sellingPrice) || 0;
      if (sp < minSell) {
        toast({
          title: "سعر أقل من الحد الأدنى",
          description: `المنتج "${item.productName}": الحد الأدنى للبيع ${minSell} د.أ للقطعة، والسعر الحالي ${sp} د.أ.`,
          variant: "destructive",
        });
        setIsSaleSubmitting(false);
        return;
      }
    }
    const manualNum =
      manualTotal.trim() !== "" && !Number.isNaN(parseFloat(manualTotal)) ? parseFloat(manualTotal) : 0;
    if (manualNum > 0 && manualNum + 1e-6 < sumMinByLine) {
      toast({
        title: "إجمالي نهائي غير صالح",
        description: `الإجمالي اليدوي (${formatMoney(manualNum)} د.أ) أقل من الحد المسموح وهو مجموع (الحد الأدنى للبيع × الكمية) لكل صنف: ${formatMoney(sumMinByLine)} د.أ.`,
        variant: "destructive",
      });
      setIsSaleSubmitting(false);
      return;
    }

    // التحقق من عدم تجاوز الكمية المتاحة لأي منتج (من المخزون المسحوب)
    for (const item of selectedItems) {
      if (String(item.productId).startsWith('ext:')) continue;
      const available = getAvailableForProduct(item.productId);
      if (item.quantity > available) {
        toast({
          title: "كمية غير متوفرة",
          description: adminSellingFromMainStock
            ? `المنتج "${item.productName}": المتاح ${available}، المطلوب ${item.quantity}. راجع المخزون العام للمنتج.`
            : `المنتج "${item.productName}": المتاح ${available}، المطلوب ${item.quantity}. قم بتعديل الكمية أو السحب أولاً.`,
          variant: "destructive"
        });
        setIsSaleSubmitting(false);
        return;
      }
    }

    const effectiveSellerId = isAdmin ? (selectedSellerId || user?.id || "1") : (user?.id || "1");
    const seller = apiEmployees.find(e => e.id === effectiveSellerId);
    const apiSaleData = {
      products: selectedItems.map(item => ({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        price: item.sellingPrice,
        cost: item.costPrice
      })),
      total: total,
      discount: 0,
      paymentMethod: (paymentType === "كاش" ? 'cash' : paymentType === "فيزا" ? 'card' : paymentType === "محفظة" ? 'wallet' : 'credit') as any,
      paidAmount: paid,
      remainingAmount: remaining,
      employeeId: effectiveSellerId,
      employeeName: seller?.name || user?.name || user?.username || "Unknown",
      customerId: customerId,
      customerName: customerName,
      dueDate: paymentType === "تقسيط ذمة" ? dueDate : null,
      ...(editingSaleId ? {} : { createdAt: new Date().toISOString() }),
      ...(paid > 0 ? { lastPaymentDate: new Date().toISOString() } : {}),
    };

    if (editingSaleId) {
      updateSaleMutation.mutate({ id: editingSaleId, data: apiSaleData });
    } else {
      createSaleMutation.mutate(apiSaleData as any);
    }
    // Dialog close & reset happen in mutation onSuccess
  };

  const resetForm = () => {
    setEditingSaleId(null);
    setEditingSaleOriginalQtyByProduct({});
    setCustomerType("existing");
    setSelectedCustomerId("");
    setNewCustomer({ name: "", phone: "" });
    setSelectedItems([]);
    setPaymentType("كاش");
    setPriceLevel("متوسط");
    setPaidAmount("");
    setDueDate("");
    setManualTotal("");
    setSelectedCategories([]);
    setSelectedExternal(null);
    setExternalQuantity("");
    setExternalPriceLevel("متوسط");
    setPriceErrors({});
    setSelectedSellerId(user?.id || "");
  };

  const handleCategoryToggle = (category: string) => {
    setSelectedCategories(prev => 
      prev.includes(category) 
        ? prev.filter(c => c !== category)
        : [...prev, category]
    );
  };

  const getAvailableForProduct = (pid: string) => availableByProductId[String(pid)] ?? 0;

  const addProduct = (productId: string) => {
    const product = saleableProducts.find(p => p.id === productId) || products.find(p => p.id === productId);
    if (!product) return;

    const available = getAvailableForProduct(productId);
    if (available <= 0) {
      toast({
        title: "كمية غير متوفرة",
        description: adminSellingFromMainStock
          ? "لا يوجد رصيد كافٍ في المخزون العام لهذا المنتج."
          : "لا يوجد مخزون مسحوب لهذا المنتج لديك. قم بالسحب أولاً من صفحة السحوبات.",
        variant: "destructive"
      });
      return;
    }

    const price = getProductPrice(product, priceLevel);
    const pricingModeMap = { 'VIP': 'vip', 'متوسط': 'mid', 'منخفض': 'low' } as const;
    const existing = selectedItems.find(item => item.productId === productId);
    
    if (existing) {
      if (existing.quantity >= available) {
        toast({ title: "الحد الأقصى", description: `الكمية المتاحة لهذا المنتج: ${available}`, variant: "destructive" });
        return;
      }
      const newQty = Math.min(existing.quantity + 1, available);
      setSelectedItems(selectedItems.map(item => 
        item.productId === productId 
          ? { ...item, quantity: newQty }
          : item
      ));
    } else {
      setSelectedItems([...selectedItems, {
        productId: product.id,
        productName: product.name,
        quantity: Math.min(1, available),
        originalPrice: Number(product.mediumPrice) || 0,
        sellingPrice: price,
        costPrice: product.costPrice || 0,
        minSellPrice: product.minSellPrice || 0,
        pricingMode: pricingModeMap[priceLevel],
      }]);
    }
  };

  const addExternalProduct = () => {
    if (!selectedExternal) return;
    const qty = parseInt(externalQuantity || "1");
    if (!qty || qty < 1 || qty > selectedExternal.remaining) return;
    const priceMap = {
      "VIP": selectedExternal.priceVip ?? selectedExternal.priceMid ?? selectedExternal.priceLow ?? selectedExternal.priceMin ?? 0,
      "متوسط": selectedExternal.priceMid ?? selectedExternal.priceLow ?? selectedExternal.priceMin ?? 0,
      "منخفض": selectedExternal.priceLow ?? selectedExternal.priceMid ?? 0,
      "الحد الأدنى": selectedExternal.priceMin ?? 0
    } as const;
    const sellPrice = priceMap[externalPriceLevel] || 0;
    const minSell = selectedExternal.priceMin ?? 0;
    if (sellPrice < minSell) {
      toast({ title: "خطأ في السعر", description: "السعر أقل من الحد الأدنى", variant: "destructive" });
      return;
    }
    const newItem: SaleItem = {
      productId: selectedExternal.id,
      productName: selectedExternal.name,
      quantity: qty,
      originalPrice: sellPrice,
      sellingPrice: sellPrice,
      costPrice: minSell,
      minSellPrice: minSell,
      pricingMode: 'custom',
    };
    setSelectedItems([...selectedItems, newItem]);
    setSelectedExternal(null);
    setExternalQuantity("");
    setExternalPriceLevel("متوسط");
  };

  const getExternalRemaining = (productId: string) => {
    const ext = externalInventory.find(i => i.id === productId);
    return ext?.remaining ?? 0;
  };

  const updateQuantity = (productId: string, quantity: number) => {
    const pid = String(productId);
    const editFloor =
      editingSaleId ? Number(editingSaleOriginalQtyByProduct[pid]) || 0 : 0;

    if (quantity <= 0) {
      if (editFloor > 0) {
        toast({
          title: "لا يمكن الحذف أو التنقيص",
          description:
            "لا يمكن إزالة منتج كان في الفاتورة أو تقليل كميته عن الأصل. استخدم المرتجع لتنقيص الكمية.",
          variant: "destructive",
        });
        setSelectedItems(
          selectedItems.map((item) =>
            item.productId === productId ? { ...item, quantity: editFloor } : item
          )
        );
        return;
      }
      setSelectedItems(selectedItems.filter((item) => item.productId !== productId));
      const newErrors = { ...priceErrors };
      delete newErrors[productId];
      setPriceErrors(newErrors);
      return;
    }

    const isExternal = pid.startsWith("ext:");
    const maxQty = isExternal ? getExternalRemaining(productId) : getAvailableForProduct(productId);

    if (editFloor > 0 && editFloor > maxQty) {
      toast({
        title: "تنبيه مخزون",
        description: `الرصيد المتاح (${maxQty}) أقل من كمية الفاتورة المحفوظة (${editFloor}) لهذا المنتج. راجع المخزون قبل الحفظ.`,
        variant: "destructive",
      });
    }

    let cappedQty: number;
    if (editFloor > 0) {
      if (quantity < editFloor) {
        toast({
          title: "لا يمكن تنقيص الكمية",
          description:
            "استخدم المرتجع إذا أردت تقليل عدد القطع المباعة في هذه الفاتورة.",
          variant: "destructive",
        });
      }
      cappedQty = Math.min(Math.max(quantity, editFloor), maxQty);
    } else {
      cappedQty = Math.min(quantity, maxQty);
      if (quantity > maxQty) {
        toast({ title: "الحد الأقصى", description: `الكمية المتاحة: ${maxQty}`, variant: "destructive" });
      }
    }

    setSelectedItems(
      selectedItems.map((item) =>
        item.productId === productId ? { ...item, quantity: cappedQty } : item
      )
    );
  };

  const updateSellingPrice = (productId: string, newPrice: number) => {
    const item = selectedItems.find(i => i.productId === productId);
    if (!item) return;
    newPrice = Math.max(0, newPrice);

    // Validate against minSellPrice instead of costPrice
    if (newPrice < (Number(item.minSellPrice) || 0)) {
      setPriceErrors(prev => ({
        ...prev,
        [productId]: `السعر أقل من الحد المسموح`
      }));
    } else {
      setPriceErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[productId];
        return newErrors;
      });
    }

    setSelectedItems(selectedItems.map(item =>
      item.productId === productId ? { ...item, sellingPrice: newPrice, pricingMode: 'custom' } : item
    ));
  };

  // Update item pricing mode
  const updateItemPricingMode = (productId: string, mode: 'vip' | 'mid' | 'low' | 'custom') => {
    const item = selectedItems.find(i => i.productId === productId);
    if (!item) return;

    const product = saleableProducts.find(p => p.id === productId) || products.find(p => p.id === productId);
    if (!product && mode !== 'custom') return;

    let newPrice = item.sellingPrice;
    if (mode !== 'custom' && product) {
      switch (mode) {
        case 'vip': newPrice = Number(product.vipPrice) || Number(product.mediumPrice) || 0; break;
        case 'mid': newPrice = Number(product.mediumPrice) || Number(product.vipPrice) || 0; break;
        case 'low': newPrice = Number(product.lowPrice) || Number(product.mediumPrice) || Number(product.vipPrice) || 0; break;
      }
    }

    const minSell = Number(item.minSellPrice) || 0;
    setPriceErrors(prev => {
      const newErrors = { ...prev };
      if ((Number(newPrice) || 0) < minSell) {
        newErrors[productId] = "السعر أقل من الحد الأدنى للبيع";
      } else {
        delete newErrors[productId];
      }
      return newErrors;
    });

    setSelectedItems(selectedItems.map(i =>
      i.productId === productId ? { ...i, sellingPrice: newPrice, pricingMode: mode } : i
    ));
  };

  // Price level is now FUNCTIONAL - auto-updates all items
  const handlePriceLevelChange = (level: "VIP" | "متوسط" | "منخفض") => {
    setPriceLevel(level);
    
    const pricingModeMap = { 'VIP': 'vip', 'متوسط': 'mid', 'منخفض': 'low' } as const;
    const newMode = pricingModeMap[level];
    
    // Update all existing items to the new price level (except external products)
    const nextItems = selectedItems.map(item => {
      if (String(item.productId).startsWith('ext')) return item; // Skip external products
      
      const product = products.find(p => p.id === item.productId);
      if (!product) return item;
      
      const newPrice = getProductPrice(product, level);
      return { ...item, sellingPrice: newPrice, pricingMode: newMode };
    });
    setSelectedItems(nextItems);

    const nextErrors: Record<string, string> = {};
    for (const item of nextItems) {
      if (String(item.productId).startsWith("ext")) continue;
      const minSell = Number(item.minSellPrice) || 0;
      if ((Number(item.sellingPrice) || 0) < minSell) {
        nextErrors[item.productId] = "السعر أقل من الحد الأدنى للبيع";
      }
    }
    setPriceErrors(nextErrors);
  };

  const handleAddPayment = () => {
    if (!selectedSale || !newPaymentAmount || updateSaleMutation.isPending) return;
    
    const paymentAmount = parseFloat(newPaymentAmount);
    if (paymentAmount <= 0 || paymentAmount > selectedSale.remainingAmount) {
      toast({
        title: "خطأ في المبلغ",
        description: "يرجى إدخال مبلغ صحيح",
        variant: "destructive",
      });
      return;
    }

    const newPaidAmount = selectedSale.paidAmount + paymentAmount;
    const newRemainingAmount = selectedSale.total - newPaidAmount;
    const newStatus = newRemainingAmount === 0 ? "completed" : "pending";

    let updatedDueDate: string | null | undefined = selectedSale.dueDate ?? null;

    if (selectedSale.paymentType === "تقسيط ذمة") {
      if (newRemainingAmount > 0) {
        if (!nextDueDate) {
          toast({
            title: "بيانات ناقصة",
            description: "يجب إدخال تاريخ الاستحقاق القادم لمبيعات الذمة",
            variant: "destructive",
          });
          return;
        }
        updatedDueDate = nextDueDate;
      } else {
        updatedDueDate = null;
      }
    }

    updateSaleMutation.mutate({
      id: selectedSale.id,
      data: {
        paidAmount: newPaidAmount,
        remainingAmount: newRemainingAmount,
        status: newStatus,
        lastPaymentDate: new Date().toISOString(),
        ...(selectedSale.paymentType === "تقسيط ذمة" ? { dueDate: updatedDueDate } : {})
      }
    });

    setNewPaymentAmount("");
    setNextDueDate("");

    setSelectedSale({
      ...selectedSale,
      paidAmount: newPaidAmount,
      remainingAmount: newRemainingAmount,
      paymentType: newRemainingAmount === 0 ? "كاش" as any : selectedSale.paymentType,
      dueDate: updatedDueDate,
      lastPaymentDate: new Date().toISOString()
    });
  };

  /** تاريخ الاستحقاق القادم مطلوب فقط إذا بقي متبقي على الذمة بعد هذه الدفعة (وليس عند إغلاق القسط بالكامل). */
  const parsedPaymentForDueUi = (() => {
    if (!newPaymentAmount || String(newPaymentAmount).trim() === "") return 0;
    const v = parseFloat(String(newPaymentAmount));
    return Number.isFinite(v) && v > 0 ? v : 0;
  })();
  const installmentStillOwedAfterThisPayment =
    !!selectedSale &&
    selectedSale.paymentType === "تقسيط ذمة" &&
    selectedSale.remainingAmount > parsedPaymentForDueUi;

  const paymentColors: Record<Sale["paymentType"], string> = {
    "كاش": "bg-success/10 text-success border-success/20",
    "تقسيط ذمة": "bg-warning/10 text-warning border-warning/20",
    "فيزا": "bg-blue-500/10 text-blue-500 border-blue-500/20",
    "محفظة": "bg-purple-500/10 text-purple-500 border-purple-500/20",
    "مقسّم": "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/25",
    "كليك": "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/25",
  };

  const priceLevelColors = {
    "VIP": "bg-amber-500/10 text-amber-500 border-amber-500/20",
    "متوسط": "bg-primary/10 text-primary border-primary/20",
    "منخفض": "bg-muted text-muted-foreground border-border",
  };

  const isExternalSaleItem = (productId: string) => String(productId).startsWith("ext:");

  const handlePrintInvoice = (sale: Sale) => {
    const employeeNameToShow = isAdmin ? sale.employeeName : (user?.username || (user?.name ? "أنت" : "—"));
    const invoiceEsc = (s: string) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const invoiceDiscount = Number(sale.discount) || 0;
    const subtotalBeforeDiscount = sale.items.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.sellingPrice) || 0),
      0
    );
    const printContent = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <title>فاتورة ${sale.id}</title>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap');
          @page { size: A4; margin: 12mm; }
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body { 
            font-family: 'Tajawal', Arial, sans-serif; 
            padding: 0;
            background: #fff;
            color: #1e293b;
            font-size: 13px;
          }
          .invoice-container {
            max-width: 190mm;
            margin: 0 auto;
            border: 1px solid #cbd5e1;
            overflow: hidden;
          }
          .disclaimer {
            text-align: center;
            padding: 10px 16px;
            background: #fef2f2;
            color: #b91c1c;
            font-weight: 800;
            font-size: 15px;
            border-bottom: 2px solid #fecaca;
            letter-spacing: 0.5px;
          }
          .header { 
            text-align: center; 
            padding: 16px 20px;
            background: #f8fafc;
            color: #0f172a;
            border-bottom: 1px solid #e2e8f0;
          }
          .header h1 { 
            font-size: 22px;
            font-weight: 800;
            margin-bottom: 4px;
          }
          .header p { 
            font-size: 13px;
            color: #64748b;
          }
          .info-section {
            display: flex;
            padding: 20px;
            gap: 20px;
            background: #f8f9fa;
            border-bottom: 1px solid #e9ecef;
          }
          .info-box { 
            flex: 1;
            padding: 15px;
            background: #fff;
            border-radius: 8px;
            border: 1px solid #e9ecef;
          }
          .info-box h4 {
            font-size: 12px;
            color: #666;
            margin-bottom: 10px;
            text-transform: uppercase;
            letter-spacing: 1px;
          }
          .info-box p { 
            margin: 6px 0;
            font-size: 14px;
          }
          .info-box p strong {
            color: #1a1a2e;
          }
          .products-section {
            padding: 20px;
          }
          .products-section h4 {
            font-size: 16px;
            color: #1a1a2e;
            margin-bottom: 15px;
            padding-bottom: 10px;
            border-bottom: 2px solid #1a1a2e;
          }
          table { 
            width: 100%; 
            border-collapse: collapse;
          }
          th { 
            background: #1a1a2e;
            color: #fff;
            padding: 12px 15px;
            text-align: right;
            font-weight: 500;
            font-size: 14px;
          }
          td { 
            padding: 12px 15px;
            text-align: right;
            border-bottom: 1px solid #e9ecef;
            font-size: 14px;
          }
          tr:nth-child(even) {
            background: #f8f9fa;
          }
          .reissue-banner {
            margin: 0 20px 16px;
            padding: 12px 16px;
            background: #eef2ff;
            border: 1px solid #6366f1;
            border-radius: 8px;
            color: #312e81;
            font-size: 14px;
            font-weight: 600;
            text-align: center;
            line-height: 1.5;
          }
          .reissue-banner small {
            display: block;
            font-weight: 500;
            font-size: 12px;
            margin-top: 6px;
            opacity: 0.9;
          }
          .totals-section {
            padding: 20px;
            background: #f8f9fa;
          }
          .totals-box {
            background: #fff;
            border-radius: 8px;
            padding: 20px;
            border: 2px solid #1a1a2e;
          }
          .total-row {
            display: flex;
            justify-content: space-between;
            padding: 10px 0;
            border-bottom: 1px solid #e9ecef;
          }
          .total-row:last-child {
            border-bottom: none;
          }
          .total-row.main {
            font-size: 20px;
            font-weight: 700;
            color: #1a1a2e;
            padding-top: 15px;
            margin-top: 10px;
            border-top: 2px solid #1a1a2e;
          }
          .total-row.paid {
            color: #22c55e;
          }
          .total-row.remaining {
            color: #f59e0b;
            font-weight: 600;
          }
          .footer { 
            text-align: center; 
            padding: 20px;
            background: #1a1a2e;
            color: #fff;
            font-size: 14px;
          }
        </style>
      </head>
      <body>
        <div class="invoice-container">
          <div class="disclaimer">فاتورة غير معتمدة</div>
          <div class="header">
            <h1>فاتورة مبيعات #${sale.id}</h1>
            <p>نظام إدارة المخزون والمبيعات</p>
          </div>
          
          <div class="info-section">
            <div class="info-box">
              <h4>معلومات العميل</h4>
              <p><strong>الاسم:</strong> ${sale.customer.name}</p>
              <p><strong>الهاتف:</strong> ${sale.customer.phone}</p>
            </div>
            <div class="info-box">
              <h4>معلومات الفاتورة</h4>
              <p><strong>رقم الفاتورة:</strong> ${sale.id}</p>
              <p><strong>التاريخ:</strong> ${sale.date}</p>
              <p><strong>الموظف:</strong> ${employeeNameToShow}</p>
              <p><strong>طريقة الدفع:</strong> ${sale.paymentType}</p>
              ${
                sale.paymentType === "مقسّم" && sale.payments?.length
                  ? `<p style="margin-top:10px;"><strong>تفاصيل المقسّم:</strong> ${formatPaymentBreakdownDisplay(sale.payments, "ar")}</p>`
                  : ""
              }
            </div>
          </div>
          
          ${sale.reissueSourceReturnId || sale.reissuedFromInvoiceId ? `
          <div class="reissue-banner">
            تقيد من أصل مرتجع
            <small>مرتجع #${sale.reissueSourceReturnId ?? "—"}${sale.reissuedFromInvoiceId ? ` · الفاتورة الأصلية الملغاة #${sale.reissuedFromInvoiceId}` : ""}</small>
          </div>
          ` : ""}

          <div class="products-section">
            <h4>المنتجات</h4>
            <table>
              <thead>
                <tr>
                  <th>اسم الصنف</th>
                  <th>الكمية</th>
                  <th>سعر الوحدة</th>
                  <th>الخصم</th>
                  <th>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                ${sale.items.map((item) => {
                  const qty = Number(item.quantity) || 0;
                  const unit = Number(item.sellingPrice) || 0;
                  const lineSub = qty * unit;
                  const lineDisc =
                    subtotalBeforeDiscount > 0
                      ? Math.round(invoiceDiscount * (lineSub / subtotalBeforeDiscount) * 100) / 100
                      : 0;
                  const lineTotal = Math.round((lineSub - lineDisc) * 100) / 100;
                  return `
                  <tr>
                    <td>${invoiceEsc(item.productName)}</td>
                    <td>${qty}</td>
                    <td>${formatMoney(unit)} د.أ</td>
                    <td>${formatMoney(lineDisc)} د.أ</td>
                    <td>${formatMoney(lineTotal)} د.أ</td>
                  </tr>
                `;
                }).join("")}
              </tbody>
            </table>
          </div>
          
          <div class="totals-section">
            <div class="totals-box">
              <div class="total-row main">
                <span>الإجمالي</span>
                <span>${sale.total} د.أ</span>
              </div>
              ${sale.remainingAmount > 0 || sale.paidAmount > 0 ? `
                <div class="total-row paid">
                  <span>المدفوع</span>
                  <span>${sale.paidAmount} د.أ</span>
                </div>
                <div class="total-row remaining">
                  <span>المتبقي</span>
                  <span>${sale.remainingAmount} د.أ</span>
                </div>
              ` : ''}
              ${sale.dueDate && (sale.paymentType === "تقسيط ذمة" || sale.remainingAmount > 0) ? `
                <div class="total-row">
                  <span>تاريخ الاستحقاق الحالي</span>
                  <span>${String(sale.dueDate).slice(0, 10)}</span>
                </div>
              ` : ''}
            </div>
          </div>
          ${(sale.payments && sale.payments.length > 0) ? `
          <div class="products-section">
            <h4>سجل التسديدات وتواريخ الاستحقاق</h4>
            <table>
              <thead>
                <tr>
                  <th>تاريخ الدفع</th>
                  <th>المبلغ</th>
                  <th>طريقة السداد</th>
                  <th>استحقاق بعد الدفع</th>
                </tr>
              </thead>
              <tbody>
                ${sale.payments.map((p) => `
                  <tr>
                    <td>${String(p.date).replace('T', ' ').slice(0, 16)}</td>
                    <td>${p.amount} د.أ</td>
                    <td>${p.payMethod ? payMethodLabelAr(p.payMethod) : "—"}</td>
                    <td>${p.dueAfterPayment ? String(p.dueAfterPayment).slice(0, 10) : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          ` : ''}
          <div class="disclaimer" style="border-bottom:none;border-top:2px solid #fecaca;">فاتورة غير معتمدة</div>
          <div class="footer">
            <p>شكراً لتعاملكم معنا</p>
          </div>
        </div>
      </body>
      </html>
    `;
    
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(printContent);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const handleEditSale = async (sale: Sale) => {
    if (invoiceHasAcceptedReturn(sale.id)) {
      toast({
        title: "تعديل محدود",
        description:
          "فاتورة عليها مرتجع مقبول: يمكنك تعديل بيانات الذمة (المدفوع والمتبقي وتاريخ الاستحقاق) فقط دون تغيير المنتجات أو الكميات.",
      });
    }

    let lineItems: SaleItem[] = (sale.items ?? []).map((item) => ({
      productId: String(item.productId),
      productName: item.productName,
      quantity: Number(item.quantity) || 0,
      originalPrice: Number(item.originalPrice) || Number(item.sellingPrice) || 0,
      sellingPrice: Number(item.sellingPrice) || 0,
      costPrice: Number(item.costPrice) || 0,
      minSellPrice: Number(item.minSellPrice) || 0,
      pricingMode: (item.pricingMode || "mid") as SaleItem["pricingMode"],
    }));

    const fillFromProductsIfEmpty = (prods?: ApiSale["products"]) => {
      if (lineItems.length > 0 || !prods?.length) return;
      lineItems = mapFetchedProductsToSaleItems(prods);
    };

    fillFromProductsIfEmpty(apiSales.find((s) => String(s.id) === String(sale.id))?.products);

    if (lineItems.length === 0 && sale.id != null && String(sale.id).trim() !== "") {
      try {
        const fresh = await getSale(String(sale.id));
        fillFromProductsIfEmpty(fresh?.products);
      } catch (e) {
        console.error(e);
        toast({
          title: "تعذر تحميل بنود الفاتورة",
          description: "حدث خطأ أثناء جلب تفاصيل الفاتورة من الخادم.",
          variant: "destructive",
        });
      }
    }

    const origQty: Record<string, number> = {};
    for (const item of lineItems) {
      const pid = String(item.productId);
      origQty[pid] = (origQty[pid] || 0) + (Number(item.quantity) || 0);
    }
    setEditingSaleOriginalQtyByProduct(origQty);

    setEditingSaleId(sale.id);
    setSelectedSellerId(String(sale.employeeId || user?.id || ""));
    setCustomerType("existing");
    setSelectedCustomerId(sale.customer.id);
    setPaymentType(sale.paymentType);
    setPriceLevel(sale.priceLevel);

    if (sale.paymentType === "تقسيط ذمة") {
      setPaidAmount(sale.paidAmount.toString());
      setDueDate(sale.dueDate || "");
    } else {
      setPaidAmount("");
      setDueDate("");
    }

    const catsFromLines = Array.from(
      new Set(
        lineItems
          .map((li) => products.find((p) => String(p.id) === String(li.productId))?.category)
          .filter((c): c is string => !!c && c.trim() !== "")
      )
    );
    setSelectedCategories(catsFromLines);

    setSelectedItems(lineItems);
    setManualTotal(String(sale.total ?? ""));

    if (lineItems.length === 0) {
      toast({
        title: "لا توجد أصناف للعرض",
        description:
          "لم يُعثر على بنود لهذه الفاتورة؛ أعد تحميل الصفحة أو تحقق من حفظ السطور في الخادم.",
        variant: "destructive",
      });
    }

    setIsAddDialogOpen(true);
  };

  const handleDeleteSale = (sale: Sale) => {
    if (invoiceHasAcceptedReturn(sale.id)) {
      toast({ title: "غير قابل للحذف", description: "هذه الفاتورة عليها مرتجع مقبول وأصبحت للعرض فقط.", variant: "destructive" });
      return;
    }
    setSaleToDelete(sale);
    setIsDeleteDialogOpen(true);
  };

  const confirmDeleteSale = () => {
    if (saleToDelete) {
      deleteSaleMutation.mutate(saleToDelete.id);
    }
  };

  const handleViewSale = (sale: Sale) => {
    setSelectedSale(sale);
    setNewPaymentAmount("");
    setNextDueDate("");
    setIsViewDialogOpen(true);
  };

  const hasValidationErrors = Object.keys(priceErrors).length > 0;

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-green-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-emerald-400/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-400 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <ShoppingCart size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-400 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">المبيعات</h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">إدارة عمليات البيع والفواتير</p>
            </div>
          </div>
        
        <Dialog open={isAddDialogOpen} onOpenChange={(open) => {
          setIsAddDialogOpen(open);
          if (!open) resetForm();
          else if (!editingSaleId && user?.id) setSelectedSellerId(user.id);
        }}>
          {canCreateSales && (
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus size={20} />
              عملية بيع جديدة
            </Button>
          </DialogTrigger>
          )}
          <DialogContent className="max-w-lg overflow-hidden">
            <DialogHeader>
              <DialogTitle className="text-lg">{editingSaleId ? "تعديل عملية بيع" : "إنشاء عملية بيع"}</DialogTitle>
            </DialogHeader>
            <ScrollArea className="max-h-[80vh] pr-2">
              <div className="space-y-4 mt-3">
              {/* الموظف البائع: للأدمن قائمة قابلة للتعديل، للموظف العادي يثبت اسمه والمعطل */}
              {canCreateSales && (
                <div>
                  <Label className="text-sm font-semibold mb-2 block">الموظف البائع</Label>
                  {isAdmin ? (
                    <Select value={selectedSellerId || user?.id || ""} onValueChange={setSelectedSellerId}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="اختر الموظف" />
                      </SelectTrigger>
                      <SelectContent>
                        {apiEmployees.map(e => (
                          <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Select value={user?.id || ""} disabled>
                      <SelectTrigger className="h-9 bg-muted">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem key={user?.id} value={user?.id || ""}>
                          {user?.name || user?.username || "—"}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                  {isAdmin && adminSellingFromMainStock && (
                    <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                      البيع من المخزون العام — دون اشتراط سحب عندما تكون أنت البائع. لاستخدام مخزون مسحوب لموظف، اختر الموظف من القائمة.
                    </p>
                  )}
                </div>
              )}
              {/* Customer Selection - Compact */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">العميل</Label>
                <Tabs value={customerType} onValueChange={(v) => setCustomerType(v as "existing" | "new")}>
                  <TabsList className="w-full h-9">
                    <TabsTrigger value="existing" className="flex-1 text-xs">عميل سابق</TabsTrigger>
                    <TabsTrigger value="new" className="flex-1 text-xs">عميل جديد</TabsTrigger>
                  </TabsList>
                  <TabsContent value="existing" className="mt-2">
                    <Select value={selectedCustomerId} onValueChange={setSelectedCustomerId}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="اختر العميل" />
                      </SelectTrigger>
                      <SelectContent>
                        {existingCustomers.map(c => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name} - {c.phone}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TabsContent>
                  <TabsContent value="new" className="mt-2 space-y-2">
                    <Input 
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})}
                      placeholder="اسم العميل"
                      className="h-9"
                    />
                    <Input 
                      value={newCustomer.phone}
                      onChange={(e) => setNewCustomer({...newCustomer, phone: e.target.value})}
                      placeholder="رقم الهاتف"
                      dir="ltr"
                      className="h-9"
                    />
                  </TabsContent>
                </Tabs>
              </div>

              {/* Product Selection - Compact */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">المنتجات</Label>
                <Tabs defaultValue="store">
                  <TabsList className="w-full h-9">
                    <TabsTrigger value="store" className="flex-1 text-xs">من المخزون</TabsTrigger>
                    <TabsTrigger value="external" className="flex-1 text-xs">منتج خارجي</TabsTrigger>
                  </TabsList>
                  <TabsContent value="store" className="mt-2 space-y-2">
                    {/* Category Selection - Dropdown */}
                    <div>
                      <Label className="text-xs text-muted-foreground mb-1 block">اختر الفئة</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            role="combobox"
                            className="w-full justify-between h-8 text-sm font-normal"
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
                              {categories.map(category => (
                                <div
                                  key={category}
                                  className={`flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer text-sm hover:bg-muted/50 ${
                                    selectedCategories.includes(category) ? "bg-muted" : ""
                                  }`}
                                  onClick={() => handleCategoryToggle(category)}
                                >
                                  <Checkbox
                                    checked={selectedCategories.includes(category)}
                                    className="pointer-events-none h-4 w-4"
                                  />
                                  <span>{category}</span>
                                </div>
                              ))}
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

                    {/* Products List - Single Column */}
                    {selectedCategories.length > 0 ? (
                      <div className="space-y-2">
                        {/* Product Search */}
                        <div className="relative">
                          <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            value={productSearchQuery}
                            onChange={(e) => {
                              setProductSearchQuery(e.target.value);
                              setDisplayCount(50);
                            }}
                            placeholder="ابحث عن منتج أو إصدار"
                            className="pr-8 h-8 text-sm"
                          />
                          {productSearchQuery && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="absolute left-1 top-1/2 -translate-y-1/2 h-5 w-5"
                              onClick={() => setProductSearchQuery("")}
                            >
                              <X size={12} />
                            </Button>
                          )}
                        </div>
                        
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>المنتجات ({filteredProducts.length})</span>
                          {selectedItems.length > 0 && (
                            <Badge variant="secondary" className="text-xs h-5">{selectedItems.length} مختار</Badge>
                          )}
                        </div>
                        
                        <ScrollArea className="h-40">
                          <div className="space-y-1 pr-2">
                            {displayedProducts.length === 0 ? (
                              <div className="text-center py-6 text-muted-foreground">
                                <ShoppingCart className="mx-auto mb-1 opacity-50" size={24} />
                                <p className="text-xs">لا توجد منتجات مطابقة</p>
                              </div>
                            ) : (
                              <>
                                {displayedProducts.map(product => {
                                  const available = getAvailableForProduct(product.id);
                                  return (
                                  <ProductVersionsPopover
                                    key={product.id}
                                    productName={product.name}
                                    versions={product.versions || []}
                                    showAddButton={available > 0}
                                    price={getProductPrice(product, priceLevel)}
                                    onAdd={() => addProduct(product.id)}
                                  >
                                    <div className="p-2 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-primary/5 transition-all duration-200 cursor-pointer mb-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-medium truncate flex-1">{product.name}</span>
                                        <span className="text-primary font-semibold text-sm shrink-0">
                                          {getProductPrice(product, priceLevel)} د.أ
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                        <span>متاح: {available}</span>
                                        {product.versions && product.versions.length > 0 && (
                                          <ColoredVersionsList versions={product.versions} maxShow={3} />
                                        )}
                                      </div>
                                    </div>
                                  </ProductVersionsPopover>
                                  );
                                })}
                              </>
                            )}
                          </div>
                          {hasMoreProducts && (
                            <Button
                              variant="outline"
                              className="w-full mt-1 h-8 text-xs"
                              onClick={() => setDisplayCount(prev => prev + 50)}
                            >
                              عرض المزيد ({filteredProducts.length - displayCount} متبقي)
                            </Button>
                          )}
                        </ScrollArea>
                      </div>
                    ) : (
                      <div className="text-center py-4 text-muted-foreground">
                        <ShoppingCart className="mx-auto mb-1 opacity-50" size={24} />
                        <p className="text-xs">اختر فئة لعرض المنتجات</p>
                      </div>
                    )}
                  </TabsContent>
                  <TabsContent value="external" className="mt-2 space-y-2">
                    <div className="space-y-2">
                      <div>
                        <Label className="text-xs">اختر منتج خارجي متاح</Label>
                        <Select
                          value={selectedExternal?.id || ""}
                          onValueChange={(value) => {
                            const item = externalInventory.find(i => i.id === value) || null;
                            setSelectedExternal(item);
                          }}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder="اختر منتجاً" />
                          </SelectTrigger>
                          <SelectContent>
                            {externalInventory.length === 0 && (
                              <div className="px-2 py-1 text-xs text-muted-foreground">
                                لا توجد منتجات خارجية متاحة لهذا الموظف
                              </div>
                            )}
                            {externalInventory.map((i) => (
                              <SelectItem key={i.id} value={i.id}>
                                {i.name} — متبقي: {i.remaining}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {selectedExternal && (
                        <>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <Label className="text-xs">الكمية</Label>
                              <Input
                                type="number"
                                value={externalQuantity}
                                onChange={(e) => setExternalQuantity(clampNonNegative(e.target.value, true, 1))}
                                placeholder={`1 - ${selectedExternal.remaining}`}
                                className="h-8 text-sm"
                                min={1}
                                max={selectedExternal.remaining}
                              />
                            </div>
                            <div className="col-span-2">
                              <Label className="text-xs">مستوى السعر</Label>
                              <Select value={externalPriceLevel} onValueChange={(v) => setExternalPriceLevel(v as "VIP" | "متوسط" | "منخفض" | "الحد الأدنى")}>
                                <SelectTrigger className="h-8 text-sm">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="VIP">VIP {selectedExternal.priceVip ?? "-"}</SelectItem>
                                  <SelectItem value="متوسط">متوسط {selectedExternal.priceMid ?? "-"}</SelectItem>
                                  <SelectItem value="منخفض">عادي {selectedExternal.priceLow ?? "-"}</SelectItem>
                                  <SelectItem value="الحد الأدنى">الحد الأدنى {selectedExternal.priceMin ?? "-"}</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          <Button 
                            variant="outline" 
                            className="w-full h-8 text-sm"
                            onClick={addExternalProduct}
                            disabled={!externalQuantity || parseInt(externalQuantity) < 1 || parseInt(externalQuantity) > selectedExternal.remaining}
                          >
                            <Plus size={14} className="ml-1" />
                            إضافة
                          </Button>
                        </>
                      )}
                    </div>
                  </TabsContent>
                </Tabs>

                {/* Selected Items */}
                {selectedItems.length > 0 && (
                  <div className="space-y-3 p-4 rounded-lg bg-muted/30 border border-border mt-4">
                    {selectedItems.map(item => {
                      const product = products.find(p => p.id === item.productId);
                      const isExternal = String(item.productId).startsWith('ext');
                      const available = isExternal ? getExternalRemaining(item.productId) : getAvailableForProduct(item.productId);
                      const atMax = item.quantity >= available;
                      const editFloorQty =
                        editingSaleId ? Number(editingSaleOriginalQtyByProduct[String(item.productId)]) || 0 : 0;
                      const atEditFloor = editFloorQty > 0 && item.quantity <= editFloorQty;
                      
                      return (
                        <div
                          key={item.productId}
                          className={`space-y-2 pb-3 border-b border-border/50 last:border-0 last:pb-0 rounded-lg p-2 -mx-1 ${
                            isExternal ? "border border-amber-400/60 bg-amber-50/80 dark:bg-amber-950/25 dark:border-amber-600/50" : ""
                          }`}
                        >
                          {/* Product name and quantity controls with remove button */}
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex flex-col gap-1 min-w-0 flex-1">
                              {isExternal && (
                                <Badge className="w-fit text-[10px] px-2 py-0 bg-amber-600 hover:bg-amber-600 text-white border-0">
                                  منتج خارجي · External purchase
                                </Badge>
                              )}
                              <span className="font-medium truncate">{item.productName}</span>
                            </div>
                            {!isExternal && <span className="text-xs text-muted-foreground">متاح: {available}</span>}
                            <div className="flex items-center gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 w-7 p-0"
                                disabled={atMax}
                                onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                              >
                                +
                              </Button>
                              <span className="w-8 text-center font-medium">{item.quantity}</span>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 w-7 p-0"
                                disabled={atEditFloor}
                                onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                              >
                                -
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive mr-2"
                                disabled={editFloorQty > 0}
                                title={
                                  editFloorQty > 0
                                    ? "لا يمكن إزالة صنف كان في الفاتورة — استخدم المرتجع"
                                    : undefined
                                }
                                onClick={() => {
                                  if (editFloorQty > 0) {
                                    toast({
                                      title: "لا يمكن إزالة المنتج",
                                      description:
                                        "هذا الصنف من بنود الفاتورة الأصلية. لإرجاعه استخدم المرتجع.",
                                      variant: "destructive",
                                    });
                                    return;
                                  }
                                  setSelectedItems((prev) => prev.filter((i) => i.productId !== item.productId));
                                }}
                              >
                                <X size={16} />
                              </Button>
                            </div>
                          </div>
                          
                          {/* Pricing mode selector for non-external products */}
                          {!isExternal && product && (
                            <div className="flex items-center gap-2 text-xs flex-wrap">
                              <span className="text-muted-foreground">السعر:</span>
                              <div className="flex gap-1 flex-wrap">
                                <Button
                                  variant={item.pricingMode === 'vip' ? "default" : "outline"}
                                  size="sm"
                                  className={`h-6 px-2 text-xs ${item.pricingMode === 'vip' ? 'bg-amber-500 hover:bg-amber-600' : ''}`}
                                  onClick={() => updateItemPricingMode(item.productId, 'vip')}
                                >
                                  VIP ({product.priceVip})
                                </Button>
                                <Button
                                  variant={item.pricingMode === 'mid' ? "default" : "outline"}
                                  size="sm"
                                  className="h-6 px-2 text-xs"
                                  onClick={() => updateItemPricingMode(item.productId, 'mid')}
                                >
                                  متوسط ({product.priceMid})
                                </Button>
                                <Button
                                  variant={item.pricingMode === 'low' ? "default" : "outline"}
                                  size="sm"
                                  className={`h-6 px-2 text-xs ${item.pricingMode === 'low' ? 'bg-blue-500 hover:bg-blue-600' : ''}`}
                                  onClick={() => updateItemPricingMode(item.productId, 'low')}
                                >
                                  عادي ({product.priceLow})
                                </Button>
                                <Button
                                  variant={item.pricingMode === 'custom' ? "default" : "outline"}
                                  size="sm"
                                  className={`h-6 px-2 text-xs ${item.pricingMode === 'custom' ? 'bg-secondary' : ''}`}
                                  onClick={() => updateItemPricingMode(item.productId, 'custom')}
                                >
                                  مخصص
                                </Button>
                              </div>
                            </div>
                          )}
                          
                          {/* Price input and total */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-muted-foreground">سعر الوحدة:</span>
                              <Input
                                type="number"
                                min={0}
                                value={item.sellingPrice}
                                onChange={(e) => updateSellingPrice(item.productId, Math.max(0, parseFloat(e.target.value) || 0))}
                                className={`w-20 h-8 text-center text-sm ${priceErrors[item.productId] ? 'border-destructive' : ''}`}
                                disabled={item.pricingMode !== 'custom' && !isExternal}
                              />
                              <span className="text-xs text-muted-foreground">د.أ</span>
                            </div>
                            <span className="font-semibold text-primary">
                              {formatMoney(item.sellingPrice * item.quantity)} د.أ
                            </span>
                          </div>
                          
                          {/* Price validation error */}
                          {priceErrors[item.productId] && (
                            <div className="flex items-center gap-1 text-destructive text-xs">
                              <AlertCircle size={12} />
                              <span>{priceErrors[item.productId]}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div className="pt-3 mt-3 border-t border-border space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-lg">إجمالي المنتجات</span>
                        <span className="font-bold text-xl text-primary">{formatMoney(calculateTotal())} د.أ</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Label className="text-sm">الإجمالي النهائي (يدوي):</Label>
                        <Input
                          type="number"
                          min={0}
                          value={manualTotal}
                          onChange={(e) => setManualTotal(clampNonNegative(e.target.value))}
                          placeholder={calculateTotal().toString()}
                          className="w-32"
                        />
                        <span className="text-sm text-muted-foreground">د.أ</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        الحد الأدنى المسموح للإجمالي اليدوي (مجموع الحد الأدنى للبيع × الكمية لكل صنف):{" "}
                        <span className="font-semibold text-foreground">
                          {formatMoney(
                            selectedItems.reduce((acc, item) => {
                              if (String(item.productId).startsWith("ext:")) return acc;
                              const q = Number(item.quantity) || 0;
                              const floor = Number(item.minSellPrice) || 0;
                              return acc + floor * q;
                            }, 0)
                          )}{" "}
                          د.أ
                        </span>
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Payment Type - Compact */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">طريقة الدفع</Label>
                <div className="grid grid-cols-4 gap-1">
                  <Button
                    variant={paymentType === "كاش" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("كاش")}
                  >
                    <Banknote size={14} />
                    <span className="text-[10px]">كاش</span>
                  </Button>
                  <Button
                    variant={paymentType === "تقسيط ذمة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("تقسيط ذمة")}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">ذمة</span>
                  </Button>
                  <Button
                    variant={paymentType === "فيزا" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("فيزا")}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">فيزا</span>
                  </Button>
                  <Button
                    variant={paymentType === "محفظة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("محفظة")}
                  >
                    <Wallet size={14} />
                    <span className="text-[10px]">محفظة</span>
                  </Button>
                </div>

                {paymentType === "تقسيط ذمة" && (
                  <div className="mt-2 space-y-2">
                    <div>
                      <Label className="text-xs">المبلغ المدفوع</Label>
                      <Input
                        type="number"
                        min={0}
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(clampNonNegative(e.target.value))}
                        placeholder="المبلغ المدفوع"
                        className="h-8 text-sm"
                      />
                      {paidAmount && (
                        <p className="text-xs text-muted-foreground mt-1">
                          المتبقي: <span className="font-semibold text-warning">{getEffectiveTotal() - parseFloat(paidAmount)} د.أ</span>
                        </p>
                      )}
                    </div>
                    <div>
                      <Label className="text-xs">تاريخ الاستحقاق</Label>
                      <Input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              <Button 
                onClick={handleAddSale} 
                className="w-full"
                disabled={
                  selectedItems.length === 0 || 
                  hasValidationErrors ||
                  (customerType === "existing" && !selectedCustomerId) ||
                  (customerType === "new" && (!newCustomer.name || !newCustomer.phone)) ||
                  isSaleSubmitting ||
                  createSaleMutation.isPending ||
                  updateSaleMutation.isPending
                }
              >
                <Receipt size={20} className="ml-2" />
                {isSaleSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending
                  ? "جاري الإرسال..."
                  : (editingSaleId ? "حفظ التعديلات" : "إتمام عملية البيع")}
              </Button>
              </div>
            </ScrollArea>
          </DialogContent>
        </Dialog>
        </div>


      {/* Search & Filter */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="البحث برقم الفاتورة أو اسم العميل..."
            className="pr-10"
          />
        </div>
        <Button
          variant={showUnpaidOnly ? "default" : "outline"}
          className="gap-2"
          onClick={() => setShowUnpaidOnly(!showUnpaidOnly)}
        >
          <Filter size={18} />
          {showUnpaidOnly ? "عرض الكل" : "الفواتير غير المسددة"}
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">إجمالي الفواتير</p>
              <p className="text-2xl font-bold mt-1">{visibleSales.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <Receipt size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">إجمالي المبيعات</p>
              <p className="text-2xl font-bold mt-1">
                {visibleSales.reduce((acc, s) => acc + s.total, 0)} د.أ
              </p>
            </div>
            <div className="p-3 rounded-xl bg-success/10 text-success">
              <ShoppingCart size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">المدفوع</p>
              <p className="text-2xl font-bold mt-1">
                {visibleSales.reduce((acc, s) => acc + s.paidAmount, 0)} د.أ
              </p>
            </div>
            <div className="p-3 rounded-xl bg-accent/10 text-accent">
              <Banknote size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">المستحقات</p>
              <p className="text-2xl font-bold mt-1">
                {visibleSales.reduce((acc, s) => acc + s.remainingAmount, 0)} د.أ
              </p>
            </div>
            <div className="p-3 rounded-xl bg-warning/10 text-warning">
              <CreditCard size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Sales List */}
      <div className="space-y-4">
        {filteredSales.map((sale) => (
          <div 
            key={sale.id} 
            className={`glass-card rounded-xl p-6 cursor-pointer hover:shadow-lg transition-all ${
              sale.reissueSourceReturnId || sale.reissuedFromInvoiceId
                ? "border-s-[3px] border-s-indigo-500/85 bg-indigo-500/[0.07] dark:bg-indigo-950/25"
                : ""
            }`}
            onClick={() => handleViewSale(sale)}
          >
            {(() => {
              const isReadOnly = invoiceHasAcceptedReturn(sale.id);
              return (
                <>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <Receipt size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-lg">{sale.id}</h3>
                    <Badge variant="outline" className={paymentColors[sale.paymentType]}>
                      {sale.paymentType}
                    </Badge>
                    <Badge variant="outline" className={priceLevelColors[sale.priceLevel]}>
                      {sale.priceLevel}
                    </Badge>
                    {isReadOnly && (
                      <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400">
                        مرتجعة
                      </Badge>
                    )}
                    {isReadOnly && (
                      <Badge variant="outline" className="border-slate-300 bg-slate-50 text-slate-700 dark:bg-slate-900/40 dark:text-slate-300">
                        للعرض فقط
                      </Badge>
                    )}
                    {(sale.reissueSourceReturnId || sale.reissuedFromInvoiceId) && (
                      <Badge variant="outline" className="border-indigo-400 bg-indigo-500/15 text-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-100 dark:border-indigo-500 font-semibold">
                        تقيد من أصل مرتجع
                      </Badge>
                    )}
                    {sale.remainingAmount === 0 && (
                      <Badge className="bg-success/10 text-success border-success/20">
                        <Check size={12} className="ml-1" />
                        مسدد
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">{sale.date}</p>
                  {(sale.reissueSourceReturnId || sale.reissuedFromInvoiceId) && (
                    <p className="text-xs text-indigo-400 dark:text-indigo-300 mt-1.5 leading-relaxed">
                      تقيد من أصل مرتجع
                      {sale.reissueSourceReturnId && (
                        <span className="ms-1 opacity-90">· مرتجع #{sale.reissueSourceReturnId}</span>
                      )}
                      {sale.reissuedFromInvoiceId && (
                        <span className="ms-1 opacity-90">· فاتورة أصلية #{sale.reissuedFromInvoiceId}</span>
                      )}
                    </p>
                  )}
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="text-left">
                  <p className="text-sm text-muted-foreground">الإجمالي</p>
                  <p className="text-xl font-bold text-primary">{sale.total} د.أ</p>
                </div>
                <div className="text-left">
                  <p className="text-sm text-muted-foreground">المدفوع</p>
                  <p className="text-xl font-bold text-success">{sale.paidAmount} د.أ</p>
                </div>
                {sale.remainingAmount > 0 && (
                  <div className="text-left">
                    <p className="text-sm text-muted-foreground">المتبقي</p>
                    <p className="text-xl font-bold text-warning">{sale.remainingAmount} د.أ</p>
                  </div>
                )}
                <div className="flex gap-2">
                  {canEditSales && !isReadOnly && (
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleEditSale(sale);
                    }}
                  >
                    <Edit size={18} />
                  </Button>
                  )}
                  {canDeleteSales && !isReadOnly && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSale(sale);
                    }}
                  >
                    <Trash2 size={18} />
                  </Button>
                  )}
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleViewSale(sale);
                    }}
                  >
                    <Eye size={18} />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrintInvoice(sale);
                    }}
                  >
                    <Printer size={18} />
                  </Button>
                </div>
              </div>
            </div>
            
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30">
              <User size={18} className="text-muted-foreground" />
              <span className="font-medium">{sale.customer.name}</span>
              <span className="text-muted-foreground">|</span>
              <span className="text-muted-foreground" dir="ltr">{sale.customer.phone}</span>
            </div>
            
            <div className="mt-4 space-y-2">
              {sale.items.slice(0, 2).map((item, idx) => {
                const ret = getReturnedQty(sale.id, item.productId);
                const fullyReturned = ret >= item.quantity && item.quantity > 0;
                const extLine = isExternalSaleItem(item.productId);
                return (
                <div
                  key={idx}
                  className={`flex items-center justify-between text-sm gap-2 flex-wrap rounded-md px-2 py-1.5 ${extLine ? "border-s-2 border-s-amber-500/40 ps-2" : ""}`}
                >
                  <span className="flex items-baseline gap-2 min-w-0">
                    <span className="truncate font-medium">{item.productName}</span>
                    {extLine && (
                      <span className="shrink-0 text-[11px] text-amber-700 dark:text-amber-400">خارجي</span>
                    )}
                  </span>
                  <span className="text-muted-foreground text-left">
                    {item.quantity} × {formatMoney(item.sellingPrice)} د.أ = <span className="font-semibold text-foreground">{formatMoney(item.quantity * item.sellingPrice)} د.أ</span>
                    {ret > 0 && (
                      <Badge variant="outline" className="me-2 mt-1 text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-400">
                        مرتجع: {ret}
                      </Badge>
                    )}
                    {fullyReturned && (
                      <Badge variant="outline" className="me-2 mt-1 border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400">
                        ملغاة
                      </Badge>
                    )}
                  </span>
                </div>
                );
              })}
              {sale.items.length > 2 && (
                <p className="text-sm text-primary">+ {sale.items.length - 2} منتجات أخرى</p>
              )}
            </div>
                </>
              );
            })()}
          </div>
        ))}
      </div>

      {/* View Invoice Dialog */}
      <Dialog open={isViewDialogOpen} onOpenChange={setIsViewDialogOpen}>
        <DialogContent className="max-w-2xl overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>تفاصيل الفاتورة {selectedSale?.id}</span>
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => selectedSale && handlePrintInvoice(selectedSale)}
              >
                <Printer size={16} />
                طباعة
              </Button>
            </DialogTitle>
          </DialogHeader>
          
          {selectedSale && (
            <ScrollArea className="max-h-[80vh] pr-2">
              <div className="space-y-6 mt-4" ref={printRef}>
              {/* Customer & Sale Info */}
              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-muted/30 border border-border">
                  <h4 className="font-semibold mb-2 text-sm text-muted-foreground">معلومات العميل</h4>
                  <p className="font-medium">{selectedSale.customer.name}</p>
                  <p className="text-sm text-muted-foreground" dir="ltr">{selectedSale.customer.phone}</p>
                </div>
                <div className="p-4 rounded-lg bg-muted/30 border border-border">
                  <h4 className="font-semibold mb-2 text-sm text-muted-foreground">معلومات الفاتورة</h4>
                  <p className="text-sm">التاريخ: {selectedSale.date}</p>
              <p className="text-sm">الموظف: {isAdmin ? selectedSale.employeeName : (user?.username || (user?.name ? "أنت" : "—"))}</p>
                </div>
              </div>

              {(selectedSale.reissueSourceReturnId || selectedSale.reissuedFromInvoiceId) && (
                <div className="rounded-lg border border-indigo-300/80 bg-indigo-50/90 dark:bg-indigo-950/40 dark:border-indigo-700 p-3 text-sm text-indigo-900 dark:text-indigo-100">
                  <p className="font-semibold">تقيد من أصل مرتجع</p>
                  <p className="mt-1 opacity-90">
                    {selectedSale.reissueSourceReturnId && (
                      <>مرتجع #{selectedSale.reissueSourceReturnId}</>
                    )}
                    {selectedSale.reissuedFromInvoiceId && (
                      <>{selectedSale.reissueSourceReturnId ? " · " : ""}الفاتورة الأصلية الملغاة #{selectedSale.reissuedFromInvoiceId}</>
                    )}
                  </p>
                </div>
              )}

              {/* Badges */}
              <div className="flex gap-2 flex-wrap">
                <Badge variant="outline" className={paymentColors[selectedSale.paymentType]}>
                  {selectedSale.paymentType}
                </Badge>
                <Badge variant="outline" className={priceLevelColors[selectedSale.priceLevel]}>
                  {selectedSale.priceLevel}
                </Badge>
                {selectedSale.paymentType === "مقسّم" &&
                  selectedSale.payments &&
                  selectedSale.payments.length > 0 && (
                    <span className="w-full text-sm text-foreground basis-full border border-border/80 rounded-lg px-3 py-2 bg-muted/20">
                      <span className="text-muted-foreground">تفاصيل المقسّم: </span>
                      <span className="font-semibold tabular-nums">
                        {formatPaymentBreakdownDisplay(selectedSale.payments, "ar")}
                      </span>
                    </span>
                  )}
                {selectedSale.remainingAmount === 0 && (
                  <Badge className="bg-success/10 text-success border-success/20">
                    <Check size={12} className="ml-1" />
                    مسدد بالكامل
                  </Badge>
                )}
                {selectedSale.items.some((it) => isExternalSaleItem(it.productId)) && (
                  <Badge variant="outline" className="text-xs font-normal border-amber-500/35 text-amber-800 bg-amber-500/5 dark:text-amber-200 dark:border-amber-600/40">
                    يتضمن منتجاً خارجياً
                  </Badge>
                )}
              </div>

              {/* Products Table */}
              <div>
                <h4 className="font-semibold mb-3">المنتجات المباعة</h4>
                <div className="border border-border rounded-lg overflow-hidden">
                  <table className="w-full">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-right p-3 text-sm font-medium">#</th>
                        <th className="text-right p-3 text-sm font-medium">المنتج</th>
                        <th className="text-right p-3 text-sm font-medium">الكمية</th>
                        <th className="text-right p-3 text-sm font-medium">المرتجع</th>
                        <th className="text-right p-3 text-sm font-medium">السعر</th>
                        <th className="text-right p-3 text-sm font-medium">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedSale.items.map((item, idx) => {
                        const ret = getReturnedQty(selectedSale.id, item.productId);
                        const fullyReturned = ret >= item.quantity && item.quantity > 0;
                        const extLine = isExternalSaleItem(item.productId);
                        return (
                        <tr
                          key={idx}
                          className={`border-t border-border align-middle ${extLine ? "border-s-2 border-s-amber-500/45" : ""}`}
                        >
                          <td className="p-3 text-sm">{idx + 1}</td>
                          <td className="p-3 text-sm">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="font-medium">{item.productName}</span>
                              {extLine && (
                                <span className="text-[11px] font-normal text-amber-700 dark:text-amber-400 tabular-nums">
                                  خارجي
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-sm">{item.quantity}</td>
                          <td className="p-3 text-sm">
                            {ret > 0 ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-amber-700 dark:text-amber-400 font-medium">{ret}</span>
                                {fullyReturned && (
                                  <Badge variant="outline" className="border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400">
                                    ملغاة
                                  </Badge>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="p-3 text-sm">{item.sellingPrice} د.أ</td>
                          <td className="p-3 text-sm font-semibold">{formatMoney(item.quantity * item.sellingPrice)} د.أ</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals */}
              <div className="p-4 rounded-lg bg-primary/5 border border-primary/20">
                <div className="flex justify-between items-center mb-2">
                  <span className="font-semibold">الإجمالي</span>
                  <span className="text-2xl font-bold text-primary">{selectedSale.total} د.أ</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">المدفوع</span>
                  <span className="font-medium text-success">{selectedSale.paidAmount} د.أ</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">المتبقي</span>
                  <span className="font-medium text-warning">{selectedSale.remainingAmount} د.أ</span>
                </div>
                {selectedSale.dueDate && (
                  <div className="flex justify-between items-center text-sm pt-1 border-t border-border/50">
                    <span className="text-muted-foreground">تاريخ الاستحقاق</span>
                    <span className="font-medium">{String(selectedSale.dueDate).slice(0, 10)}</span>
                  </div>
                )}
                {selectedSale.lastPaymentDate &&
                  (selectedSale.remainingAmount > 0 || selectedSale.paidAmount > 0) && (
                  <div className="flex justify-between items-center text-sm pt-1 border-t border-border/50">
                    <span className="text-muted-foreground">آخر تاريخ تسديد</span>
                    <span className="font-medium">{selectedSale.lastPaymentDate.slice(0, 10)}</span>
                  </div>
                )}
              </div>

              {/* Payments History */}
              {Array.isArray(selectedSale.payments) && selectedSale.payments.length > 0 && (
                <div className="p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-3 flex items-center gap-2">
                    <Banknote size={18} />
                    سجل التسديدات
                  </h4>
                  <div className="space-y-2 text-sm">
                    {selectedSale.payments.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2 last:border-0">
                        <span className="text-muted-foreground">{String(p.date).replace('T', ' ').slice(0, 16)}</span>
                        <span className="font-semibold text-success">{p.amount} د.أ</span>
                        {p.dueAfterPayment ? (
                          <span className="text-xs text-amber-700 dark:text-amber-400 w-full sm:w-auto">
                            استحقاق بعدها: {String(p.dueAfterPayment).slice(0, 10)}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Add Payment Section */}
              {selectedSale.remainingAmount > 0 && (
                <div className="p-4 rounded-lg bg-warning/5 border border-warning/20">
                  <h4 className="font-semibold mb-3 flex items-center gap-2">
                    <Banknote size={18} />
                    تسجيل دفعة جديدة
                  </h4>
                  <div className="space-y-3">
                    <div className="flex gap-3">
                      <Input
                        type="number"
                        min={0}
                        value={newPaymentAmount}
                        onChange={(e) => setNewPaymentAmount(clampNonNegative(e.target.value))}
                        placeholder={`الحد الأقصى: ${selectedSale.remainingAmount} د.أ`}
                        className="flex-1"
                        max={selectedSale.remainingAmount}
                      />
                      <Button 
                        onClick={handleAddPayment}
                        disabled={
                          !newPaymentAmount ||
                          parseFloat(newPaymentAmount) <= 0 ||
                          parseFloat(newPaymentAmount) > selectedSale.remainingAmount ||
                          (selectedSale.paymentType === "تقسيط ذمة" &&
                            installmentStillOwedAfterThisPayment &&
                            !nextDueDate) ||
                          updateSaleMutation.isPending
                        }
                      >
                        {updateSaleMutation.isPending ? "جاري التسجيل..." : "تسجيل الدفعة"}
                      </Button>
                    </div>

                    {selectedSale.paymentType === "تقسيط ذمة" && installmentStillOwedAfterThisPayment && (
                      <div className="flex flex-col gap-1">
                        <Label className="text-sm font-medium">تاريخ الاستحقاق القادم</Label>
                        <Input
                          type="date"
                          value={nextDueDate}
                          onChange={(e) => setNextDueDate(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>

      {/* Empty State */}
      {filteredSales.length === 0 && (
        <div className="text-center py-16">
          <ShoppingCart className="mx-auto text-muted-foreground mb-4" size={64} />
          <h3 className="text-xl font-semibold text-foreground">لا توجد مبيعات</h3>
          <p className="text-muted-foreground mt-2">لم يتم العثور على مبيعات تطابق البحث</p>
        </div>
      )}
      </div>
      {/* Delete Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تأكيد الحذف</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p>هل أنت متأكد من حذف هذه المبيعة؟ لا يمكن التراجع عن هذا الإجراء.</p>
            {saleToDelete && (
              <div className="mt-2 p-3 bg-muted rounded-md text-sm">
                <p>رقم الفاتورة: {saleToDelete.id}</p>
                <p>العميل: {saleToDelete.customer.name}</p>
                <p>الإجمالي: {saleToDelete.total} د.أ</p>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>إلغاء</Button>
            <Button 
              variant="destructive" 
              onClick={confirmDeleteSale}
              disabled={deleteSaleMutation.isPending}
            >
              {deleteSaleMutation.isPending ? "جاري الحذف..." : "حذف"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
