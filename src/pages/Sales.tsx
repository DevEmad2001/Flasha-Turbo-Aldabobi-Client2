import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { ProductVersionsPopover, ColoredVersionsList } from "@/components/ProductVersionsPopover";
import ErrorBoundary from "@/components/ErrorBoundary";
import { Plus, Search, User, ShoppingCart, CreditCard, Banknote, Receipt, Wallet, Crown, Minus, Printer, Eye, Filter, AlertCircle, Check, X, Tag, Trash2, Edit, Users, ChevronDown, RotateCcw } from "lucide-react";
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
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getSales,
  getSale,
  createSale,
  updateSale,
  deleteSale,
  cancelSuspendedSale,
  getSaleExchangeEligibility,
  createSaleExchange,
  type SaleExchangeLine,
  Sale as ApiSale,
} from "@/api/sales";

type ExchangeRowDraft = { productId: string; quantity: string };
import { getCustomers } from "@/api/customers";
import { getEmployeeExternalInventory, ExternalInventoryItem } from "@/api/externalInventory";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { getReturns } from "@/api/returns";
import { getSellerAvailableProducts } from "@/api/lostItems";
import {
  adjustedSaleTotals,
  getReturnedQtyForInvoice,
  returnedQtyByInvoiceFromReturns,
} from "@/lib/saleReturnsAdjust";
import { formatPaymentBreakdownDisplay, payMethodLabelAr } from "@/lib/splitPaymentDisplay";
import { printSaleInvoice, mapApiSaleToPrint } from "@/lib/printSaleInvoice";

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
  paymentType: "كاش" | "تقسيط ذمة" | "فيزا" | "محفظة" | "مقسّم" | "كليك" | "فاتورة معلقة";
  priceLevel: "VIP" | "متوسط" | "منخفض";
  status?: string;
  notes?: string;
  paidAmount: number;
  remainingAmount: number;
  employeeId: string;
  employeeName: string;
  date: string;
  dueDate?: string | null;
  lastPaymentDate?: string | null;
  payments?: { id: string; amount: number; date: string; dueAfterPayment?: string | null; payMethod?: string | null }[];
  discount_percentage?: number;
  discount?: number;
  final_total?: number;
  /** فاتورة قديمة أُلغيت بعد مرتجع جزئي */
  reissuedFromInvoiceId?: string | null;
  /** المرتجع الذي أدى لإنشاء هذه الفاتورة */
  reissueSourceReturnId?: string | null;
}

export default function Sales() {
  const { user, hasPermission } = useAuth();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreateSales = isAdmin || hasPermission('manage_sales') || hasPermission('create_sales');
  const canCreateSuspended = isAdmin || hasPermission('manage_sales') || hasPermission('create_suspended_sales');
  const canCancelSuspended = isAdmin || hasPermission('manage_sales') || hasPermission('cancel_suspended_sales') || hasPermission('create_suspended_sales') || hasPermission('delete_sales');
  const canEditSales = isAdmin || hasPermission('manage_sales') || hasPermission('edit_sales');
  const canDeleteSales = isAdmin || hasPermission('manage_sales') || hasPermission('delete_sales');
  const canCreateReturns = isAdmin || hasPermission('manage_returns') || hasPermission('create_returns');
  const canExchangeDamage = isAdmin || hasPermission('manage_damage_warehouse') || hasPermission('create_returns');

  // Fetch data
  const { data: apiProducts = [] } = useQuery({ 
    queryKey: ['products'], 
    queryFn: getProducts 
  });
  
  const { data: apiEmployees = [] } = useQuery({ 
    queryKey: ['employees'], 
    queryFn: getEmployees 
  });
  
  const { data: apiSales = [], isLoading: salesLoading } = useQuery({ 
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

  const cancelSuspendedMutation = useMutation({
    mutationFn: cancelSuspendedSale,
    onSuccess: (data, saleId) => {
      const cancelled = saleToCancel || sales.find((s) => String(s.id) === String(saleId));
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      if (cancelled?.employeeId) {
        queryClient.invalidateQueries({ queryKey: ['employeeWarehouses', 'employee', cancelled.employeeId] });
        queryClient.invalidateQueries({ queryKey: ['employeeRecord', cancelled.employeeId] });
      }
      queryClient.invalidateQueries({ queryKey: ['accountingDashboard'] });
      const restoredToMain = (data as { stockRestoredTo?: string })?.stockRestoredTo === 'main';
      toast({
        title: "تم الإلغاء",
        description: restoredToMain
          ? "أُلغيت الفاتورة المعلقة وعادت المنتجات إلى المخزون الرئيسي (صفحة المنتجات)"
          : "أُلغيت الفاتورة المعلقة وعادت المنتجات إلى مستودع الموظف (يظهر في «مسحوب» / «المتاح»)",
      });
      setIsCancelDialogOpen(false);
      setSaleToCancel(null);
      setIsViewDialogOpen(false);
      setSelectedSale(null);
    },
    onError: (error) => {
      toast({
        title: "خطأ",
        description: error instanceof Error ? error.message : "فشل إلغاء الفاتورة",
        variant: "destructive",
      });
    },
  });

  // Transform API data to local format
  const products = useMemo(() => apiProducts.map(p => {
    const sellPrice = Number(p.price) || Number(p.priceMid) || Number(p.priceLow) || Number(p.priceVip) || 0;
    const discount = Number(p.discount) || 0;
    return {
      id: p.id,
      name: p.name,
      sellPrice: Math.max(0, sellPrice - discount),
      minSellPrice: p.minSellPrice,
      costPrice: p.cost,
      category: p.category,
      stock: p.stock,
      versions: p.versions,
    };
  }), [apiProducts]);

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

  const customerPhoneById = useMemo(() => {
    const map = new Map<string, string>();
    apiCustomers.forEach((c) => map.set(String(c.id), c.phone || ""));
    return map;
  }, [apiCustomers]);

  const existingCustomers = useMemo(() => {
    const normalizeName = (name: string) => String(name || "").trim().toLowerCase();
    const byUniqueName = new Map<string, Customer>();

    apiCustomers.forEach((c) => {
      const name = String(c.name || "").trim();
      if (!name) return;
      const key = normalizeName(name);
      if (!byUniqueName.has(key)) {
        byUniqueName.set(key, { id: c.id, name, phone: c.phone || "" });
      }
    });

    const scopeSales = isAdmin ? apiSales : apiSales.filter((s) => String(s.employeeId) === String(user?.id));
    scopeSales.forEach((s) => {
      const name = String(s.customerName || "").trim();
      if (!name || name === "عميل نقدي") return;
      const key = normalizeName(name);
      if (byUniqueName.has(key)) return;

      const cid = String(s.customerId ?? "").trim();
      byUniqueName.set(key, {
        id: cid && cid !== "unknown" ? cid : `legacy:${key}`,
        name,
        phone: customerPhoneById.get(cid) || "",
      });
    });

    return Array.from(byUniqueName.values()).sort((a, b) =>
      a.name.localeCompare(b.name, "ar")
    );
  }, [apiSales, apiCustomers, customerPhoneById, isAdmin, user?.id]);

  const sales = useMemo(() => apiSales.map(sale => {
    const customerId = sale.customerId || "unknown";
    const customer = { 
      id: customerId, 
      name: sale.customerName || "عميل نقدي", 
      phone: customerPhoneById.get(String(customerId)) || "" 
    };
    
    // Determine payment type and price level (simplified logic or default)
    const paymentType = (
      sale.paymentMethod === "suspended"
        ? "فاتورة معلقة"
        : sale.paymentMethod === "credit"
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
    ) as Sale["paymentType"];
    
    return {
      id: sale.id,
      status: sale.status,
      notes: sale.notes != null ? String(sale.notes) : undefined,
      reissuedFromInvoiceId: pickSaleReissueField(sale as unknown as Record<string, unknown>, "reissuedFromInvoiceId"),
      reissueSourceReturnId: pickSaleReissueField(sale as unknown as Record<string, unknown>, "reissueSourceReturnId"),
      customer,
      items: (sale.products ?? []).map(p => {
        const product = products.find(pr => pr.id === p.productId);
        return {
          productId: p.productId,
          productName: p.productName,
          quantity: p.quantity,
          originalPrice: p.price,
          sellingPrice: p.price,
          costPrice: product?.costPrice || 0,
          minSellPrice: product?.minSellPrice || 0,
          pricingMode: 'mid' as SaleItem["pricingMode"]
        };
      }),
      total: sale.total,
      paymentType,
      priceLevel: "متوسط" as Sale["priceLevel"],
      paidAmount: sale.paidAmount !== undefined ? sale.paidAmount : (sale.paymentMethod === 'credit' ? 0 : sale.total),
      remainingAmount: sale.remainingAmount !== undefined ? sale.remainingAmount : (sale.paymentMethod === 'credit' ? sale.total : 0),
      employeeId: sale.employeeId,
      employeeName: sale.employeeName,
      date: sale.createdAt.replace('T', ' ').slice(0, 16),
      dueDate: sale.dueDate || null,
      lastPaymentDate: sale.lastPaymentDate || null,
      discount_percentage: Number((sale as any).discount_percentage) || 0,
      discount: Number(sale.discount_amount ?? sale.discount) || 0,
      final_total: Number(sale.final_total ?? sale.total) || 0,
      payments: Array.isArray((sale as any).payments) ? (sale as any).payments : []
    };
  }), [apiSales, products, customerPhoneById]);

  const returnedQtyByInvoice = useMemo(() => returnedQtyByInvoiceFromReturns(apiReturns), [apiReturns]);

  const [showUnpaidOnly, setShowUnpaidOnly] = useState(false);
  const [showSuspendedOnly, setShowSuspendedOnly] = useState(false);
  const [showCancelledOnly, setShowCancelledOnly] = useState(false);

  const getReturnedQty = (invoiceId: string, productId: string) =>
    getReturnedQtyForInvoice(returnedQtyByInvoice, invoiceId, productId);

  const canExchangeSale = useCallback(
    (sale: Sale) =>
      canExchangeDamage &&
      (isAdmin || canCreateReturns || String(sale.employeeId) === String(user?.id ?? "")),
    [canExchangeDamage, isAdmin, canCreateReturns, user?.id]
  );

  const invoiceHasAcceptedReturn = (invoiceId: string) =>
    Array.from(returnedQtyByInvoice.get(String(invoiceId))?.values() || []).some((qty) => (Number(qty) || 0) > 0);

  const visibleSales = useMemo(() => {
    let list = sales;
    if (showCancelledOnly) {
      list = list.filter((s) => s.status === 'cancelled' || s.status === 'ملغي');
    } else {
      list = list.filter((s) => s.status !== 'cancelled' && s.status !== 'ملغي');
    }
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
  }, [sales, apiSales, isAdmin, user?.id, returnedQtyByInvoice, showCancelledOnly]);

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
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [exchangeSale, setExchangeSale] = useState<Sale | null>(null);
  const [exchangeReason, setExchangeReason] = useState("");
  const [exchangeRows, setExchangeRows] = useState<ExchangeRowDraft[]>([{ productId: "", quantity: "" }]);

  const {
    data: exchangeEligibility,
    isLoading: isLoadingExchange,
    isError: isExchangeEligibilityError,
  } = useQuery({
    queryKey: ["sale-exchange-eligibility", exchangeSale?.id],
    queryFn: () => getSaleExchangeEligibility(String(exchangeSale!.id)),
    enabled: !!exchangeSale?.id,
    retry: 1,
  });

  const { data: exchangeSellerProducts = [] } = useQuery({
    queryKey: ["seller-available-products", "exchange", user?.id],
    queryFn: () => getSellerAvailableProducts(String(user!.id)),
    enabled: !!exchangeSale?.id && !isAdmin && !!user?.id,
  });

  const exchangeLines = useMemo((): SaleExchangeLine[] => {
    if (!exchangeSale?.items?.length) return [];
    return exchangeSale.items.map((item) => {
      const pid = String(item.productId).trim();
      const apiLine = exchangeEligibility?.items?.find(
        (l) => String(l.productId).trim() === pid
      );
      const sellerStock = exchangeSellerProducts.find(
        (p) => String(p.id).trim() === pid
      )?.availableStock;
      const catalogStock = products.find((p) => String(p.id).trim() === pid)?.stock;
      const sold = apiLine?.soldQuantity ?? item.quantity;
      const exchanged = apiLine?.exchangedQuantity ?? 0;
      const remaining = apiLine?.remainingExchangeable ?? Math.max(0, sold - exchanged);
      const availableStock = isAdmin
        ? (apiLine?.availableStock ?? catalogStock ?? 0)
        : (apiLine?.availableStock ?? sellerStock ?? 0);
      return {
        productId: pid,
        productName: item.productName || pid,
        soldQuantity: sold,
        exchangedQuantity: exchanged,
        remainingExchangeable: remaining,
        availableStock: Number(availableStock) || 0,
      };
    }).filter((l) => l.remainingExchangeable > 0);
  }, [exchangeSale, exchangeEligibility, exchangeSellerProducts, products, isAdmin]);

  const getExchangeLine = useCallback(
    (productId: string) => exchangeLines.find((l) => String(l.productId) === String(productId)),
    [exchangeLines]
  );

  const exchangeMutation = useMutation({
    mutationFn: ({
      saleId,
      body,
    }: {
      saleId: string;
      body: {
        reason: string;
        items: Array<{ productId: string; productName?: string; quantity: number }>;
      };
    }) => createSaleExchange(saleId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["damage-records"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      setExchangeSale(null);
      setExchangeReason("");
      setExchangeRows([{ productId: "", quantity: "" }]);
      toast({
        title: "تم الاستبدال",
        description: "تم تسجيل المنتجات في مستودع الإتلاف وخصم الكمية من المخزن",
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "فشل الاستبدال",
        description: error.message,
      });
    },
  });

  const openExchangeDialog = useCallback((sale: Sale) => {
    setExchangeSale(sale);
    setExchangeReason("");
    setExchangeRows([{ productId: "", quantity: "" }]);
  }, []);

  const updateExchangeRow = (index: number, patch: Partial<ExchangeRowDraft>) => {
    setExchangeRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  };

  const addExchangeRow = () => {
    setExchangeRows((prev) => [...prev, { productId: "", quantity: "" }]);
  };

  const removeExchangeRow = (index: number) => {
    setExchangeRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const handleSubmitExchange = () => {
    if (!exchangeSale) return;

    const parsedRows = exchangeRows
      .map((row) => {
        const line = getExchangeLine(row.productId);
        if (!line || !row.productId) return null;
        const quantity = Number(row.quantity);
        if (!quantity || quantity <= 0) return null;
        return {
          productId: line.productId,
          productName: line.productName,
          quantity,
          maxExchange: line.remainingExchangeable,
          availableStock: line.availableStock,
        };
      })
      .filter(Boolean) as Array<{
      productId: string;
      productName: string;
      quantity: number;
      maxExchange: number;
      availableStock: number;
    }>;

    if (!parsedRows.length) {
      toast({
        variant: "destructive",
        title: "اختر منتجاً وكمية",
        description: "حدد منتجاً من الفاتورة وأدخل كمية الاستبدال",
      });
      return;
    }

    const reason = exchangeReason.trim();
    if (!reason) {
      toast({ variant: "destructive", title: "سبب الاستبدال مطلوب" });
      return;
    }

    for (const item of parsedRows) {
      if (item.quantity > item.maxExchange) {
        toast({
          variant: "destructive",
          title: "كمية غير صالحة",
          description: `الكمية أكبر من المتبقي في الفاتورة (${item.maxExchange})`,
        });
        return;
      }
      if (item.quantity > item.availableStock) {
        toast({
          variant: "destructive",
          title: "غير متوفر في المخزن",
          description: isAdmin
            ? `المتوفر في المخزون الرئيسي: ${item.availableStock}`
            : `المتوفر في مستودعك: ${item.availableStock}`,
        });
        return;
      }
    }

    exchangeMutation.mutate({
      saleId: String(exchangeSale.id),
      body: {
        reason,
        items: parsedRows.map(({ productId, productName, quantity }) => ({
          productId,
          productName,
          quantity,
        })),
      },
    });
  };
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [saleToCancel, setSaleToCancel] = useState<Sale | null>(null);
  const [saleNotes, setSaleNotes] = useState("");
  const [completeSuspendedDialog, setCompleteSuspendedDialog] = useState(false);
  const [completePaymentType, setCompletePaymentType] = useState<"كاش" | "تقسيط ذمة" | "فيزا" | "محفظة">("كاش");
  const [completePaidAmount, setCompletePaidAmount] = useState("");
  const [completeDueDate, setCompleteDueDate] = useState("");
  const [newPaymentAmount, setNewPaymentAmount] = useState("");
  const [nextDueDate, setNextDueDate] = useState("");
  const printRef = useRef<HTMLDivElement>(null);
  
  const [discountPercentage, setDiscountPercentage] = useState(0);
  const [discountAmountJod, setDiscountAmountJod] = useState("0");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  // Admin: choose seller employee
  const [selectedSellerId, setSelectedSellerId] = useState<string>(user?.id || "");
  /** المدير وهو البائع: بيع من المخزون العام (products.stock) دون اشتراط سحب */
  const adminSellingFromMainStock =
    isAdmin && String(selectedSellerId || "") === String(user?.id || "");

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
  const [externalSellPrice, setExternalSellPrice] = useState("");

  // Price validation errors
  const [priceErrors, setPriceErrors] = useState<Record<string, string>>({});
  // Prevent double submit on complete sale
  const [isSaleSubmitting, setIsSaleSubmitting] = useState(false);

  const editingSaleIsSuspended = useMemo(() => {
    if (!editingSaleId) return false;
    const orig = apiSales.find((s) => String(s.id) === String(editingSaleId));
    if (!orig) return paymentType === "فاتورة معلقة";
    const st = String((orig as { status?: string }).status || "").trim().toLowerCase();
    const pm = String((orig as { paymentMethod?: string }).paymentMethod || "").trim().toLowerCase();
    return st === "suspended" || pm === "suspended";
  }, [editingSaleId, apiSales, paymentType]);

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
          const sellPrice = Number(p.price) || Number(p.priceMid) || Number(p.priceLow) || Number(p.priceVip) || 0;
          const discount = Number(p.discount) || 0;
          return {
            id: pid,
            name: p.name,
            sellPrice: Math.max(0, sellPrice - discount),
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

      const shelf = Number(item.priceMid ?? item.priceVip ?? item.priceLow ?? baseProduct?.sellPrice) || 0;
      grouped.set(productId, {
        id: productId,
        name: item.nameAr || item.nameEn || item.productName || baseProduct?.name || `منتج ${productId}`,
        sellPrice: shelf || Number(baseProduct?.sellPrice) || 0,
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
            sellPrice: Number(baseProduct.sellPrice) || 0,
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

  useEffect(() => {
    if (isAddDialogOpen && !editingSaleId && !canCreateSales && canCreateSuspended) {
      setPaymentType("فاتورة معلقة");
    }
  }, [isAddDialogOpen, editingSaleId, canCreateSales, canCreateSuspended]);

  // Ensure seller defaults to current user once available
  useEffect(() => {
    if (!selectedSellerId && user?.id) {
      setSelectedSellerId(user.id);
    }
  }, [selectedSellerId, user?.id]);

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
    
    if (showCancelledOnly) {
      return matchesSearch;
    }
    if (showSuspendedOnly) {
      return matchesSearch && s.status === "suspended";
    }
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

  /** Sum of line items — always reflects qty × price changes */
  const getItemsSubtotalNumeric = () => {
    const raw = selectedItems.reduce((acc, item) => {
      const itemTotal = (Number(item.sellingPrice) || 0) * (Number(item.quantity) || 0);
      return acc + (isNaN(itemTotal) ? 0 : itemTotal);
    }, 0);
    return Math.round(raw * 100) / 100;
  };

  /** Base total before discount: manual override if set, otherwise line items */
  const getBaseTotalBeforeDiscount = () => {
    const manual = manualTotal.trim();
    const manualNum = manual !== "" ? parseFloat(manual) : NaN;
    if (!Number.isNaN(manualNum) && manualNum > 0) {
      return Math.round(manualNum * 100) / 100;
    }
    return getItemsSubtotalNumeric();
  };

  const getEffectiveTotal = () => formatMoney(getBaseTotalBeforeDiscount());

  const getSubtotalNumeric = () => getItemsSubtotalNumeric();

  const applyDiscountPercent = (pct: number) => {
    const subtotal = getBaseTotalBeforeDiscount();
    const p = Math.min(100, Math.max(0, Number(pct) || 0));
    const amt = subtotal > 0 ? Math.round(subtotal * (p / 100) * 100) / 100 : 0;
    setDiscountPercentage(p);
    setDiscountAmountJod(String(amt));
  };

  const applyDiscountAmount = (rawAmount: number) => {
    const subtotal = getBaseTotalBeforeDiscount();
    const capped = Math.min(Math.max(0, Number(rawAmount) || 0), subtotal > 0 ? subtotal : Math.max(0, Number(rawAmount) || 0));
    const pct = subtotal > 0 ? Math.round((capped / subtotal) * 10000) / 100 : 0;
    setDiscountAmountJod(String(capped));
    setDiscountPercentage(pct);
  };

  const getProductPrice = (product: typeof products[0]) => Number(product.sellPrice) || 0;

  // Recalculate discount when line items or manual total change (not when user edits discount fields)
  useEffect(() => {
    const base = getBaseTotalBeforeDiscount();
    const pct = Number(discountPercentage) || 0;
    if (pct > 0) {
      const amt = base > 0 ? Math.round(base * (pct / 100) * 100) / 100 : 0;
      setDiscountAmountJod(String(amt));
      return;
    }
    const amt = Math.round((parseFloat(discountAmountJod) || 0) * 100) / 100;
    if (amt > 0 && base > 0 && amt > base) {
      setDiscountAmountJod(String(base));
      setDiscountPercentage(100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync only on cart/manual-total changes
  }, [selectedItems, manualTotal]);

  const handleAddSale = async () => {
    if (isSaleSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending) return;

    if (!editingSaleId) {
      if (paymentType === "فاتورة معلقة" && !canCreateSuspended) {
        toast({
          title: "صلاحية غير متوفرة",
          description: "ليس لديك صلاحية إنشاء فواتير معلقة",
          variant: "destructive",
        });
        return;
      }
      if (paymentType !== "فاتورة معلقة" && !canCreateSales) {
        toast({
          title: "صلاحية غير متوفرة",
          description: "ليس لديك صلاحية إنشاء مبيعات",
          variant: "destructive",
        });
        return;
      }
    }

    setIsSaleSubmitting(true);
    let customerId = selectedCustomerId;
    let customerName = "";
    
    const customer = existingCustomers.find(c => c.id === selectedCustomerId);
    if (customer) {
      customerId = customer.id;
      customerName = customer.name;
    }

    let total = getBaseTotalBeforeDiscount();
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

    if (
      editingSaleId &&
      !editingSaleIsSuspended &&
      Object.keys(editingSaleOriginalQtyByProduct).length > 0
    ) {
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

    // Apply discount (percentage + fixed JOD amount stay in sync)
    const subtotal = total;
    const discountAmount = Math.round((parseFloat(discountAmountJod) || 0) * 100) / 100;
    const discountPct =
      subtotal > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : Math.min(100, Math.max(0, Number(discountPercentage) || 0));
    const finalTotal = Math.round((subtotal - discountAmount) * 100) / 100;
    total = finalTotal;

    // Fix: Ensure paid amount is total for non-credit payment types
    const paid = paymentType === "فاتورة معلقة"
      ? 0
      : (paymentType === "كاش" || paymentType === "فيزا" || paymentType === "محفظة")
        ? total
        : (parseFloat(paidAmount) || 0);
    const remaining = paymentType === "فاتورة معلقة" ? total : total - paid;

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
    const paymentMethodApi =
      paymentType === "فاتورة معلقة"
        ? "suspended"
        : paymentType === "كاش"
          ? "cash"
          : paymentType === "فيزا"
            ? "card"
            : paymentType === "محفظة"
              ? "wallet"
              : "credit";

    const apiSaleData = {
      products: selectedItems.map(item => ({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        price: item.sellingPrice,
        cost: item.costPrice
      })),
      total: total,
      discount: discountAmount,
      discount_percentage: discountPct,
      discount_amount: discountAmount,
      final_total: total,
      paymentMethod: paymentMethodApi as any,
      paidAmount: paid,
      remainingAmount: remaining,
      employeeId: effectiveSellerId,
      employeeName: seller?.name || user?.name || user?.username || "Unknown",
      customerId: customerId,
      customerName: customerName,
      dueDate: paymentType === "تقسيط ذمة" ? dueDate : null,
      ...(saleNotes.trim() ? { notes: saleNotes.trim() } : {}),
      ...(paymentType === "فاتورة معلقة" ? { status: "suspended" } : {}),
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
    setDiscountPercentage(0);
    setDiscountAmountJod("0");
    setSelectedCustomerId("");
    setSelectedItems([]);
    setPaymentType("كاش");
    setPriceLevel("متوسط");
    setPaidAmount("");
    setDueDate("");
    setManualTotal("");
    setSaleNotes("");
    setSelectedCategories([]);
    setSelectedExternal(null);
    setExternalQuantity("");
    setExternalSellPrice("");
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
    try {
      const product = (saleableProducts ?? []).find(p => p?.id === productId) || (products ?? []).find(p => p?.id === productId);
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

      const price = getProductPrice(product);
      const existing = (selectedItems ?? []).find(item => item?.productId === productId);

      if (existing) {
        if ((existing.quantity ?? 0) >= available) {
          toast({ title: "الحد الأقصى", description: `الكمية المتاحة لهذا المنتج: ${available}`, variant: "destructive" });
          return;
        }
        const newQty = Math.min((existing.quantity ?? 0) + 1, available);
        setSelectedItems(prev => (prev ?? []).map(item =>
          item?.productId === productId
            ? { ...item, quantity: newQty }
            : item
        ));
      } else {
        const newItem: SaleItem = {
          productId: product?.id ?? "",
          productName: product?.name ?? "",
          quantity: Math.min(1, available),
          originalPrice: price,
          sellingPrice: price,
          costPrice: Number(product?.costPrice) || 0,
          minSellPrice: Number(product?.minSellPrice) || 0,
          pricingMode: 'custom',
        };
        setSelectedItems(prev => [...(prev ?? []), newItem]);
      }
    } catch (error) {
      console.error("AddProduct crashed:", error);
      toast({
        title: "خطأ في إضافة المنتج",
        description: "حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    }
  };

  const addExternalProduct = () => {
    try {
      if (!selectedExternal) return;
      const qty = parseInt(externalQuantity || "1");
      if (!qty || qty < 1 || qty > (selectedExternal?.remaining ?? 0)) return;
      const sellPrice = parseFloat(externalSellPrice) || Number(selectedExternal?.priceMid) || Number(selectedExternal?.priceVip) || Number(selectedExternal?.priceLow) || 0;
      const minSell = selectedExternal?.priceMin ?? 0;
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
    setSelectedItems(prev => [...(prev ?? []), newItem]);
    setSelectedExternal(null);
    setExternalQuantity("");
    setExternalSellPrice("");
    } catch (error) {
      console.error("addExternalProduct crashed:", error);
      toast({
        title: "خطأ في إضافة المنتج الخارجي",
        description: "حدث خطأ غير متوقع.",
        variant: "destructive",
      });
    }
  };

  const getExternalRemaining = (productId: string) => {
    const ext = externalInventory.find(i => i.id === productId);
    return ext?.remaining ?? 0;
  };

  const updateQuantity = (productId: string, quantity: number) => {
    try {
      const pid = String(productId ?? "");
      const editFloor =
        editingSaleId && !editingSaleIsSuspended
          ? Number(editingSaleOriginalQtyByProduct?.[pid]) || 0
          : 0;

      if (quantity <= 0) {
        if (editFloor > 0) {
          toast({
            title: "لا يمكن الحذف أو التنقيص",
            description:
              "لا يمكن إزالة منتج كان في الفاتورة أو تقليل كميته عن الأصل. استخدم المرتجع لتنقيص الكمية.",
            variant: "destructive",
          });
          setSelectedItems(prev =>
            (prev ?? []).map((item) =>
              item?.productId === productId ? { ...item, quantity: editFloor } : item
            )
          );
          return;
        }
        setSelectedItems(prev => (prev ?? []).filter((item) => item?.productId !== productId));
        setPriceErrors(prev => {
          const next = { ...(prev ?? {}) };
          delete next[productId];
          return next;
        });
        return;
      }

      const isExternal = String(productId ?? "").startsWith("ext:");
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
      } else if (editingSaleIsSuspended && editingSaleId) {
        cappedQty = Math.min(Math.max(quantity, 0), maxQty);
      } else {
        cappedQty = Math.min(quantity, maxQty);
        if (quantity > maxQty) {
          toast({ title: "الحد الأقصى", description: `الكمية المتاحة: ${maxQty}`, variant: "destructive" });
        }
      }

      setSelectedItems(prev =>
        (prev ?? []).map((item) =>
          item?.productId === productId ? { ...item, quantity: cappedQty } : item
        )
      );
    } catch (error) {
      console.error("updateQuantity crashed:", error);
      toast({
        title: "خطأ في تحديث الكمية",
        description: "حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    }
  };

  const updateSellingPrice = (productId: string, newPrice: number) => {
    try {
      const item = (selectedItems ?? []).find(i => i?.productId === productId);
      if (!item) return;
      newPrice = Math.max(0, newPrice ?? 0);

      if (newPrice < (Number(item?.minSellPrice) || 0)) {
        setPriceErrors(prev => ({
          ...(prev ?? {}),
          [productId]: `السعر أقل من الحد المسموح`
        }));
      } else {
        setPriceErrors(prev => {
          const newErrors = { ...(prev ?? {}) };
          delete newErrors[productId];
          return newErrors;
        });
      }

      setSelectedItems(prev =>
        (prev ?? []).map(item =>
          item?.productId === productId ? { ...item, sellingPrice: newPrice, pricingMode: 'custom' } : item
        )
      );
    } catch (error) {
      console.error("updateSellingPrice crashed:", error);
      toast({
        title: "خطأ في تحديث السعر",
        description: "حدث خطأ غير متوقع.",
        variant: "destructive",
      });
    }
  };

  // Update item pricing mode
  const updateItemPricingMode = (productId: string, mode: 'vip' | 'mid' | 'low' | 'custom') => {
    try {
      const item = (selectedItems ?? []).find(i => i?.productId === productId);
      if (!item) return;

      const product = (saleableProducts ?? []).find(p => p?.id === productId) || (products ?? []).find(p => p?.id === productId);
      if (!product && mode !== 'custom') return;

      let newPrice = item?.sellingPrice ?? 0;
      if (mode !== 'custom' && product) {
        newPrice = getProductPrice(product);
      }

      const minSell = Number(item?.minSellPrice) || 0;
      setPriceErrors(prev => {
        const newErrors = { ...(prev ?? {}) };
        if ((Number(newPrice) || 0) < minSell) {
          newErrors[productId] = "السعر أقل من الحد الأدنى للبيع";
        } else {
          delete newErrors[productId];
        }
        return newErrors;
      });

      setSelectedItems(prev =>
        (prev ?? []).map(i =>
          i?.productId === productId ? { ...i, sellingPrice: newPrice, pricingMode: mode } : i
        )
      );
    } catch (error) {
      console.error("updateItemPricingMode crashed:", error);
      toast({
        title: "خطأ في تحديث السعر",
        description: "حدث خطأ غير متوقع.",
        variant: "destructive",
      });
    }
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
      
      const newPrice = getProductPrice(product);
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
    "فاتورة معلقة": "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
  };

  const priceLevelColors = {
    "VIP": "bg-amber-500/10 text-amber-500 border-amber-500/20",
    "متوسط": "bg-primary/10 text-primary border-primary/20",
    "منخفض": "bg-muted text-muted-foreground border-border",
  };

  const isExternalSaleItem = (productId: string) => String(productId).startsWith("ext:");

  const handlePrintInvoice = (sale: Sale) => {
    const api = apiSales.find((s) => String(s.id) === String(sale.id));
    const printBase = api
      ? { ...api, notes: sale.notes ?? (api as { notes?: string }).notes }
      : {
          id: sale.id,
          customerName: sale.customer.name,
          createdAt: sale.date,
          paymentMethod:
            sale.paymentType === "فاتورة معلقة"
              ? "suspended"
              : sale.paymentType === "تقسيط ذمة"
                ? "credit"
                : sale.paymentType === "فيزا"
                  ? "card"
                  : sale.paymentType === "محفظة"
                    ? "wallet"
                    : "cash",
          discount: sale.discount,
          discount_percentage: sale.discount_percentage,
          discount_amount: sale.discount,
          final_total: sale.final_total ?? sale.total,
          total: sale.total,
          paidAmount: sale.paidAmount,
          remainingAmount: sale.remainingAmount,
          notes: sale.notes,
          products: sale.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            price: it.sellingPrice,
          })),
        };
    const printData = mapApiSaleToPrint(printBase as Record<string, unknown>);
    printData.paymentType = sale.paymentType;
    if (sale.notes) printData.notes = sale.notes;
    printSaleInvoice(printData, sale.employeeName);
  };

  const openCompleteSuspendedDialog = () => {
    if (!selectedSale) return;
    setCompletePaymentType("كاش");
    setCompletePaidAmount(String(selectedSale.total));
    setCompleteDueDate("");
    setCompleteSuspendedDialog(true);
  };

  const handleCompleteSuspendedSale = () => {
    if (!selectedSale || updateSaleMutation.isPending) return;

    const total = selectedSale.total;
    const paid =
      completePaymentType === "كاش" || completePaymentType === "فيزا" || completePaymentType === "محفظة"
        ? total
        : parseFloat(completePaidAmount) || 0;

    if (paid < 0 || paid > total) {
      toast({
        title: "خطأ في المبلغ",
        description: "يرجى إدخال مبلغ صحيح",
        variant: "destructive",
      });
      return;
    }

    if (completePaymentType === "تقسيط ذمة" && paid < total && !completeDueDate) {
      toast({
        title: "بيانات ناقصة",
        description: "يجب إدخال تاريخ الاستحقاق لمبيعات الذمة",
        variant: "destructive",
      });
      return;
    }

    const remaining = total - paid;
    const paymentMethod =
      completePaymentType === "كاش"
        ? "cash"
        : completePaymentType === "فيزا"
          ? "card"
          : completePaymentType === "محفظة"
            ? "wallet"
            : "credit";
    const newPaymentType: Sale["paymentType"] =
      completePaymentType === "كاش"
        ? "كاش"
        : completePaymentType === "فيزا"
          ? "فيزا"
          : completePaymentType === "محفظة"
            ? "محفظة"
            : "تقسيط ذمة";
    const newStatus = remaining === 0 ? "completed" : "pending";

    updateSaleMutation.mutate({
      id: selectedSale.id,
      data: {
        paymentMethod,
        paidAmount: paid,
        remainingAmount: remaining,
        status: newStatus,
        lastPaymentDate: paid > 0 ? new Date().toISOString() : undefined,
        dueDate:
          completePaymentType === "تقسيط ذمة" && remaining > 0
            ? completeDueDate
            : remaining === 0
              ? null
              : undefined,
      },
    });

    setCompleteSuspendedDialog(false);
    setSelectedSale({
      ...selectedSale,
      paymentType: remaining === 0 ? "كاش" : newPaymentType,
      paidAmount: paid,
      remainingAmount: remaining,
      status: newStatus,
      dueDate:
        completePaymentType === "تقسيط ذمة" && remaining > 0
          ? completeDueDate
          : remaining === 0
            ? null
            : selectedSale.dueDate,
      lastPaymentDate: paid > 0 ? new Date().toISOString() : selectedSale.lastPaymentDate,
    });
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
    setSelectedCustomerId(sale.customer.id);
    setDiscountPercentage(sale.discount_percentage ?? 0);
    setDiscountAmountJod(String(Number(sale.discount) || 0));
    setSaleNotes(sale.notes ?? "");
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
    setManualTotal("");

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

  const handleCancelSuspendedSale = (sale: Sale) => {
    if (sale.status !== "suspended") return;
    setSaleToCancel(sale);
    setIsCancelDialogOpen(true);
  };

  const confirmCancelSuspendedSale = () => {
    if (saleToCancel) {
      cancelSuspendedMutation.mutate(saleToCancel.id);
    }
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

  const [searchParams, setSearchParams] = useSearchParams();
  const pendingOpenSaleId = searchParams.get("saleId");
  const pendingSuspendedFilter = searchParams.get("suspended") === "1";
  const openedSaleFromUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (pendingSuspendedFilter) {
      setShowSuspendedOnly(true);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete("suspended");
        return next;
      }, { replace: true });
    }
  }, [pendingSuspendedFilter, setSearchParams]);

  useEffect(() => {
    if (!pendingOpenSaleId || salesLoading) return;
    if (openedSaleFromUrlRef.current === pendingOpenSaleId) return;

    openedSaleFromUrlRef.current = pendingOpenSaleId;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("saleId");
      return next;
    }, { replace: true });

    const sale = sales.find((s) => String(s.id) === String(pendingOpenSaleId));
    if (!sale) {
      toast({
        title: "فاتورة غير موجودة",
        description: "لم يتم العثور على الفاتورة المطلوبة أو ليس لديك صلاحية عرضها.",
        variant: "destructive",
      });
      return;
    }

    if (sale.status === "suspended") {
      setShowSuspendedOnly(true);
    }
    setSelectedSale(sale);
    setNewPaymentAmount("");
    setNextDueDate("");
    setIsViewDialogOpen(true);
  }, [pendingOpenSaleId, sales, salesLoading, setSearchParams]);

  const hasValidationErrors = Object.keys(priceErrors).length > 0;

  return (
    <ErrorBoundary>
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-green-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-emerald-400/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-4 sm:space-y-6 animate-fade-in">
        {/* Header */}
        <div className="mobile-page-header">
          <div className="mobile-page-header-row">
            <div className="mobile-page-header-brand">
              <div className="mobile-page-icon group bg-gradient-to-br from-green-500 to-emerald-400">
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                <ShoppingCart size={22} className="text-white relative z-10 sm:hidden" />
                <ShoppingCart size={28} className="text-white relative z-10 hidden sm:block" />
                <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-400 opacity-30 blur-lg -z-10" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground animate-slide-in-right">المبيعات</h1>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 sm:mt-1 animate-slide-in-right animation-delay-100">إدارة عمليات البيع والفواتير</p>
              </div>
            </div>
        
        <Dialog open={isAddDialogOpen} onOpenChange={(open) => {
          setIsAddDialogOpen(open);
          if (!open) resetForm();
          else if (!editingSaleId && user?.id) setSelectedSellerId(user.id);
        }}>
          {canCreateSales || canCreateSuspended ? (
          <DialogTrigger asChild>
            <Button className="gap-2 w-full sm:w-auto shrink-0">
              <Plus size={20} />
              عملية بيع جديدة
            </Button>
          </DialogTrigger>
          ) : null}
          <DialogContent className="max-w-lg overflow-hidden">
            <DialogHeader>
              <DialogTitle className="text-lg">{editingSaleId ? "تعديل عملية بيع" : "إنشاء عملية بيع"}</DialogTitle>
            </DialogHeader>
            <ScrollArea className="max-h-[80vh] pr-2">
              <div className="space-y-4 mt-3">
              {/* الموظف البائع: للأدمن قائمة قابلة للتعديل، للموظف العادي يثبت اسمه والمعطل */}
              {canCreateSales || canCreateSuspended ? (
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
              ) : null}
              {/* Customer Selection - Compact */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">العميل</Label>
                <Select value={selectedCustomerId} onValueChange={setSelectedCustomerId}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="اختر العميل" />
                  </SelectTrigger>
                  <SelectContent>
                    {existingCustomers.map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                                    price={getProductPrice(product)}
                                    onAdd={() => addProduct(product.id)}
                                  >
                                    <div className="p-2 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-primary/5 transition-all duration-200 cursor-pointer mb-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-medium flex-1 break-words leading-snug" title={product.name}>{product.name}</span>
                                        <span className="text-primary font-semibold text-sm shrink-0">
                                          {getProductPrice(product)} د.أ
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
                            const defaultPrice = Number(item?.priceMid) || Number(item?.priceVip) || Number(item?.priceLow) || Number(item?.priceMin) || 0;
                            setExternalSellPrice(defaultPrice > 0 ? String(defaultPrice) : "");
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
                              <Label className="text-xs">سعر البيع (الحد الأدنى: {selectedExternal.priceMin ?? "—"})</Label>
                              <Input
                                type="number"
                                min={0}
                                value={externalSellPrice}
                                onChange={(e) => setExternalSellPrice(clampNonNegative(e.target.value))}
                                className="h-8 text-sm"
                              />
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
                        editingSaleId && !editingSaleIsSuspended
                          ? Number(editingSaleOriginalQtyByProduct[String(item.productId)]) || 0
                          : 0;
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
                              <span className="font-medium break-words leading-snug" title={item.productName}>{item.productName}</span>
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
                          
                          {!isExternal && product && (
                            <div className="text-xs text-muted-foreground">
                              سعر الكتالوج: <span className="font-medium text-foreground">{product.sellPrice} د.أ</span>
                              {product.minSellPrice ? (
                                <span className="mr-2"> — الحد الأدنى: {product.minSellPrice} د.أ</span>
                              ) : null}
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
                                disabled={false}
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
                    {(() => {
                      try {
                        const effTotal = getItemsSubtotalNumeric();
                        const baseTotal = getBaseTotalBeforeDiscount();
                        const pct = Math.min(100, Math.max(0, Number(discountPercentage)));
                        const discAmt = Math.round((parseFloat(discountAmountJod) || 0) * 100) / 100;
                        const finalT = Math.round((baseTotal - discAmt) * 100) / 100;
                        return (
                          <div className="pt-3 mt-3 border-t border-border space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-lg">{t("الإجمالي قبل الخصم", "Subtotal")}</span>
                              <span className="font-bold text-xl text-primary">{formatMoney(effTotal)} د.أ</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Label className="text-sm whitespace-nowrap">{t("الخصم (%)", "Discount %")}</Label>
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                step={0.01}
                                value={discountPercentage}
                                onChange={(e) => applyDiscountPercent(Number(clampNonNegative(e.target.value, false, 0)))}
                                placeholder="0"
                                className="w-20 text-center"
                              />
                              <span className="text-sm">%</span>
                              <Label className="text-sm whitespace-nowrap">{t("الخصم (د.أ)", "Discount (JOD)")}</Label>
                              <Input
                                type="number"
                                min={0}
                                step={0.01}
                                value={discountAmountJod}
                                onChange={(e) => applyDiscountAmount(parseFloat(clampNonNegative(e.target.value)) || 0)}
                                placeholder="0"
                                className="w-24 text-center"
                              />
                              <span className="text-sm text-muted-foreground">د.أ</span>
                            </div>
                            {(pct > 0 || discAmt > 0) && (
                              <p className="text-xs text-muted-foreground">
                                {t("الخصم المطبّق", "Applied discount")}: {formatMoney(pct)}% — {formatMoney(discAmt)} د.أ
                              </p>
                            )}
                            <div className="flex items-center justify-between pt-1 border-t border-dashed border-border">
                              <span className="font-bold text-lg">{t("المجموع النهائي", "Grand Total")}</span>
                              <span className="font-bold text-xl text-success">{formatMoney(finalT)} د.أ</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Label className="text-sm">{t("الإجمالي النهائي (يدوي)", "Manual Total")}:</Label>
                              <Input
                                type="number"
                                min={0}
                                value={manualTotal}
                                onChange={(e) => setManualTotal(clampNonNegative(e.target.value))}
                                placeholder={effTotal.toString()}
                                className="w-32"
                              />
                              <span className="text-sm text-muted-foreground">د.أ</span>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {t("الحد الأدنى المسموح للإجمالي", "Min allowed total")}:{" "}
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
                        );
                      } catch (err) {
                        console.error("Discount section crashed:", err);
                        return <div className="pt-3 mt-3 border-t border-border text-destructive text-sm">{t("حدث خطأ في حساب الخصم", "Error calculating discount")}</div>;
                      }
                    })()}
                  </div>
                )}
              </div>

              {/* Invoice notes */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">تعليق الفاتورة</Label>
                <Textarea
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="ملاحظات اختيارية على الفاتورة..."
                  className="min-h-[72px] text-sm"
                />
              </div>

              {/* Payment Type - Compact */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">طريقة الدفع</Label>
                <div className={`grid gap-1 ${canCreateSuspended ? "grid-cols-5" : "grid-cols-4"}`}>
                  {canCreateSales && (
                  <Button
                    variant={paymentType === "كاش" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("كاش")}
                  >
                    <Banknote size={14} />
                    <span className="text-[10px]">كاش</span>
                  </Button>
                  )}
                  {canCreateSales && (
                  <Button
                    variant={paymentType === "تقسيط ذمة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("تقسيط ذمة")}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">ذمة</span>
                  </Button>
                  )}
                  {canCreateSales && (
                  <Button
                    variant={paymentType === "فيزا" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("فيزا")}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">فيزا</span>
                  </Button>
                  )}
                  {canCreateSales && (
                  <Button
                    variant={paymentType === "محفظة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("محفظة")}
                  >
                    <Wallet size={14} />
                    <span className="text-[10px]">محفظة</span>
                  </Button>
                  )}
                  {canCreateSuspended && (
                  <Button
                    variant={paymentType === "فاتورة معلقة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => setPaymentType("فاتورة معلقة")}
                  >
                    <AlertCircle size={14} />
                    <span className="text-[10px]">معلقة</span>
                  </Button>
                  )}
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
                      {paidAmount && (() => {
                        try {
                          const effTotal = getItemsSubtotalNumeric();
                          const baseTotal = getBaseTotalBeforeDiscount();
                          const discAmt = Math.round((parseFloat(discountAmountJod) || 0) * 100) / 100;
                          const finalTotalVal = Math.round((baseTotal - discAmt) * 100) / 100;
                          return (
                            <p className="text-xs text-muted-foreground mt-1">
                              المتبقي: <span className="font-semibold text-warning">{finalTotalVal - parseFloat(paidAmount)} د.أ</span>
                            </p>
                          );
                        } catch (err) {
                          console.error("Remaining calc crashed:", err);
                          return null;
                        }
                      })()}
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
                  !selectedCustomerId ||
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
        </div>


      {/* Search & Filter */}
      <div className="flex flex-col gap-3">
        <div className="relative flex-1 w-full max-w-none sm:max-w-md">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="البحث برقم الفاتورة أو اسم العميل..."
            className="pr-10"
          />
        </div>
        <div className="mobile-filter-scroll">
        <Button
          variant={showUnpaidOnly ? "default" : "outline"}
          className="gap-2"
          onClick={() => {
            setShowUnpaidOnly(!showUnpaidOnly);
            if (!showUnpaidOnly) {
              setShowSuspendedOnly(false);
              setShowCancelledOnly(false);
            }
          }}
        >
          <Filter size={18} />
          {showUnpaidOnly ? "عرض الكل" : "غير المسددة"}
        </Button>
        <Button
          variant={showSuspendedOnly ? "default" : "outline"}
          className="gap-2"
          onClick={() => {
            setShowSuspendedOnly(!showSuspendedOnly);
            if (!showSuspendedOnly) {
              setShowUnpaidOnly(false);
              setShowCancelledOnly(false);
            }
          }}
        >
          <AlertCircle size={18} />
          {showSuspendedOnly ? "عرض الكل" : "معلقة"}
        </Button>
        <Button
          variant={showCancelledOnly ? "default" : "outline"}
          className="gap-2"
          onClick={() => {
            setShowCancelledOnly(!showCancelledOnly);
            if (!showCancelledOnly) {
              setShowUnpaidOnly(false);
              setShowSuspendedOnly(false);
            }
          }}
        >
          <X size={18} />
          {showCancelledOnly ? "عرض الكل" : "ملغاة"}
        </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="mobile-stat-grid-4">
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
            className={`glass-card rounded-xl p-4 sm:p-6 cursor-pointer hover:shadow-lg transition-all ${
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
            <div className="flex flex-col gap-4 mb-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                  <Receipt size={22} className="sm:hidden" />
                  <Receipt size={24} className="hidden sm:block" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-base sm:text-lg break-all">{sale.id}</h3>
                    <Badge variant="outline" className={paymentColors[sale.paymentType]}>
                      {sale.paymentType}
                    </Badge>
                    {sale.status === "suspended" && (
                      <Badge variant="outline" className="border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-600">
                        <AlertCircle size={12} className="ml-1" />
                        معلقة
                      </Badge>
                    )}
                    {(sale.status === "cancelled" || sale.status === "ملغي") && (
                      <Badge variant="outline" className="border-red-400 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300 dark:border-red-600">
                        <X size={12} className="ml-1" />
                        ملغاة
                      </Badge>
                    )}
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
              
              <div className="grid grid-cols-3 gap-2 sm:gap-4 sm:flex sm:items-center sm:justify-between">
                <div className="rounded-lg bg-muted/30 p-2 sm:p-0 sm:bg-transparent text-center sm:text-start">
                  <p className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">الإجمالي</p>
                  <p className="text-base sm:text-xl font-bold text-primary whitespace-nowrap">{sale.total} د.أ</p>
                </div>
                <div className="rounded-lg bg-muted/30 p-2 sm:p-0 sm:bg-transparent text-center sm:text-start">
                  <p className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">المدفوع</p>
                  <p className="text-base sm:text-xl font-bold text-success whitespace-nowrap">{sale.paidAmount} د.أ</p>
                </div>
                {sale.remainingAmount > 0 ? (
                  <div className="rounded-lg bg-muted/30 p-2 sm:p-0 sm:bg-transparent text-center sm:text-start">
                    <p className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">المتبقي</p>
                    <p className="text-base sm:text-xl font-bold text-warning whitespace-nowrap">{sale.remainingAmount} د.أ</p>
                  </div>
                ) : (
                  <div className="hidden sm:block" />
                )}
                <div className="col-span-3 flex flex-wrap gap-2 sm:col-span-1 sm:ms-auto">
                  {canExchangeSale(sale) && !isReadOnly && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 shrink-0"
                    title="استبدال — تسجيل إتلاف وخصم من المخزن"
                    onClick={(e) => {
                      e.stopPropagation();
                      openExchangeDialog(sale);
                    }}
                  >
                    <RotateCcw size={16} />
                    استبدال
                  </Button>
                  )}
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
                  {canDeleteSales && !isReadOnly && sale.status !== "suspended" && (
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
                  {(sale.status === "suspended" && canCancelSuspended && !isReadOnly) && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive gap-1"
                    title="إلغاء الفاتورة المعلقة"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancelSuspendedSale(sale);
                    }}
                  >
                    <X size={16} />
                    إلغاء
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
            
            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 flex-wrap">
              <User size={18} className="text-muted-foreground shrink-0" />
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
                    <span className="font-medium break-words leading-snug" title={item.productName}>{item.productName}</span>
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
        <DialogContent className="w-[calc(100vw-0.5rem)] max-w-[calc(100vw-0.5rem)] sm:w-full sm:max-w-3xl max-h-[min(94dvh,100%)] overflow-y-auto overflow-x-hidden p-3 sm:p-6 gap-3 sm:gap-4">
          <DialogHeader className="text-start pe-10 sm:pe-8 space-y-2">
            <DialogTitle className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="text-sm sm:text-lg leading-snug break-all min-w-0">
                تفاصيل الفاتورة {selectedSale?.id}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 w-full sm:w-auto shrink-0"
                onClick={() => selectedSale && handlePrintInvoice(selectedSale)}
              >
                <Printer size={16} />
                طباعة
              </Button>
            </DialogTitle>
          </DialogHeader>
          
          {selectedSale && (
            <div className="space-y-4 sm:space-y-6 mt-2 sm:mt-4" ref={printRef}>
              {/* Customer & Sale Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-1.5 text-xs sm:text-sm text-muted-foreground">معلومات العميل</h4>
                  <p className="font-medium text-sm sm:text-base">{selectedSale.customer.name}</p>
                  <p className="text-sm text-muted-foreground" dir="ltr">{selectedSale.customer.phone}</p>
                </div>
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-1.5 text-xs sm:text-sm text-muted-foreground">معلومات الفاتورة</h4>
                  <p className="text-sm">التاريخ: {selectedSale.date}</p>
                  <p className="text-sm">الموظف: {isAdmin ? selectedSale.employeeName : (user?.username || (user?.name ? "أنت" : "—"))}</p>
                </div>
              </div>

              {(selectedSale.reissueSourceReturnId || selectedSale.reissuedFromInvoiceId) && (
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <p className="font-semibold">تقيد من أصل مرتجع</p>
                  <p className="mt-1 text-muted-foreground">
                    {selectedSale.reissueSourceReturnId && (
                      <>مرتجع #{selectedSale.reissueSourceReturnId}</>
                    )}
                    {selectedSale.reissuedFromInvoiceId && (
                      <>{selectedSale.reissueSourceReturnId ? " · " : ""}الفاتورة الأصلية الملغاة #{selectedSale.reissuedFromInvoiceId}</>
                    )}
                  </p>
                </div>
              )}

              {selectedSale.notes && (
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-1.5 text-xs sm:text-sm text-muted-foreground">تعليق الفاتورة</h4>
                  <p className="text-sm leading-relaxed">{selectedSale.notes}</p>
                </div>
              )}

              {/* Badges */}
              <div className="flex gap-1.5 sm:gap-2 flex-wrap">
                <Badge variant="outline" className={paymentColors[selectedSale.paymentType]}>
                  {selectedSale.paymentType}
                </Badge>
                {selectedSale.paymentType === "مقسّم" &&
                  selectedSale.payments &&
                  selectedSale.payments.length > 0 && (
                    <span className="w-full text-sm text-foreground basis-full border border-border rounded-lg px-3 py-2 bg-muted/20">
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
                {selectedSale.status === "suspended" && (
                  <Badge variant="outline" className="border-amber-400/60 bg-amber-500/5 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-600/50">
                    <AlertCircle size={12} className="ml-1" />
                    فاتورة معلقة
                  </Badge>
                )}
                {selectedSale.items.some((it) => isExternalSaleItem(it.productId)) && (
                  <Badge variant="outline" className="text-xs font-normal border-amber-500/25 text-amber-800 bg-amber-500/5 dark:text-amber-200 dark:border-amber-600/30">
                    يتضمن منتجاً خارجياً
                  </Badge>
                )}
              </div>

              {/* Products — desktop table */}
              <div>
                <h4 className="font-semibold mb-2 sm:mb-3 text-sm sm:text-base">المنتجات المباعة</h4>
                <div className="hidden md:block border border-border rounded-lg overflow-x-auto">
                  <table className="w-full table-fixed">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-right p-3 text-sm font-medium w-10">#</th>
                        <th className="text-right p-3 text-sm font-medium">المنتج</th>
                        <th className="text-right p-3 text-sm font-medium w-16">الكمية</th>
                        <th className="text-right p-3 text-sm font-medium w-20">المرتجع</th>
                        <th className="text-right p-3 text-sm font-medium w-24">السعر</th>
                        <th className="text-right p-3 text-sm font-medium w-24">الإجمالي</th>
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
                          className={`border-t border-border align-middle ${extLine ? "bg-amber-500/5" : ""}`}
                        >
                          <td className={`p-3 text-sm ${extLine ? "border-s-2 border-s-amber-500/45" : ""}`}>{idx + 1}</td>
                          <td className="p-3 text-sm">
                            <div className="flex items-center gap-2">
                              <span className="font-medium break-words min-w-0 leading-snug" title={item.productName}>{item.productName}</span>
                              {extLine && (
                                <span className="text-[11px] font-normal text-amber-700 dark:text-amber-400 tabular-nums shrink-0">
                                  خارجي
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-sm">{item.quantity}</td>
                          <td className="p-3 text-sm">
                            {ret > 0 ? (
                              <div className="flex items-center gap-1">
                                <span className="text-amber-700 dark:text-amber-400 font-medium">{ret}</span>
                                {fullyReturned && (
                                  <Badge variant="outline" className="border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400 text-[10px] px-1.5 py-0">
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

                {/* Products — mobile cards */}
                <div className="md:hidden space-y-2">
                  {selectedSale.items.map((item, idx) => {
                    const ret = getReturnedQty(selectedSale.id, item.productId);
                    const fullyReturned = ret >= item.quantity && item.quantity > 0;
                    const extLine = isExternalSaleItem(item.productId);
                    const lineTotal = formatMoney(item.quantity * item.sellingPrice);
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border bg-card p-3 space-y-2 ${extLine ? "border-amber-500/25 bg-amber-500/[0.03]" : "border-border"}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-sm leading-snug break-words">{item.productName}</p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="text-xs text-muted-foreground">#{idx + 1}</span>
                              {extLine && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/30 text-amber-700 dark:text-amber-400">
                                  خارجي
                                </Badge>
                              )}
                              {fullyReturned && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-rose-300 text-rose-700 dark:text-rose-400">
                                  ملغاة
                                </Badge>
                              )}
                            </div>
                          </div>
                          <p className="text-sm font-bold shrink-0 tabular-nums">{lineTotal} د.أ</p>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-md bg-muted/40 px-2 py-1.5">
                            <p className="text-[10px] text-muted-foreground">الكمية</p>
                            <p className="text-sm font-semibold tabular-nums">{item.quantity}</p>
                          </div>
                          <div className="rounded-md bg-muted/40 px-2 py-1.5">
                            <p className="text-[10px] text-muted-foreground">المرتجع</p>
                            <p className={`text-sm font-semibold tabular-nums ${ret > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>
                              {ret > 0 ? ret : "—"}
                            </p>
                          </div>
                          <div className="rounded-md bg-muted/40 px-2 py-1.5">
                            <p className="text-[10px] text-muted-foreground">السعر</p>
                            <p className="text-sm font-semibold tabular-nums">{item.sellingPrice}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Totals */}
              <div className="rounded-xl border border-border bg-muted/20 p-3 sm:p-4 space-y-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-0 sm:flex sm:flex-col sm:space-y-2">
                  <div className="flex items-center justify-between rounded-lg bg-background/70 sm:bg-transparent p-2.5 sm:p-0 sm:block">
                    <span className="text-xs sm:text-sm text-muted-foreground">الإجمالي</span>
                    <span className="text-lg sm:text-2xl font-bold text-foreground sm:text-primary tabular-nums">
                      {selectedSale.total} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-background/70 sm:bg-transparent p-2.5 sm:p-0 sm:block">
                    <span className="text-xs sm:text-sm text-muted-foreground">المدفوع</span>
                    <span className="text-base sm:text-sm font-semibold text-success tabular-nums">
                      {selectedSale.paidAmount} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-background/70 sm:bg-transparent p-2.5 sm:p-0 sm:block">
                    <span className="text-xs sm:text-sm text-muted-foreground">المتبقي</span>
                    <span className="text-base sm:text-sm font-semibold text-warning tabular-nums">
                      {selectedSale.remainingAmount} د.أ
                    </span>
                  </div>
                </div>
                {selectedSale.dueDate && (
                  <div className="flex justify-between items-center text-sm pt-2 border-t border-border/50">
                    <span className="text-muted-foreground">تاريخ الاستحقاق</span>
                    <span className="font-medium tabular-nums">{String(selectedSale.dueDate).slice(0, 10)}</span>
                  </div>
                )}
                {selectedSale.lastPaymentDate &&
                  (selectedSale.remainingAmount > 0 || selectedSale.paidAmount > 0) && (
                  <div className="flex justify-between items-center text-sm pt-2 border-t border-border/50">
                    <span className="text-muted-foreground">آخر تاريخ تسديد</span>
                    <span className="font-medium tabular-nums">{selectedSale.lastPaymentDate.slice(0, 10)}</span>
                  </div>
                )}
              </div>

              {/* Payments History */}
              {Array.isArray(selectedSale.payments) && selectedSale.payments.length > 0 && (
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-2 sm:mb-3 flex items-center gap-2 text-sm sm:text-base">
                    <Banknote size={18} />
                    سجل التسديدات
                  </h4>
                  <div className="space-y-2 text-sm">
                    {selectedSale.payments.map((p) => (
                      <div key={p.id} className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between border-b border-border/40 pb-2 last:border-0">
                        <span className="text-muted-foreground text-xs sm:text-sm">{String(p.date).replace('T', ' ').slice(0, 16)}</span>
                        <span className="font-semibold text-success tabular-nums">{p.amount} د.أ</span>
                        {p.dueAfterPayment ? (
                          <span className="text-xs text-muted-foreground sm:w-full">
                            استحقاق بعدها: {String(p.dueAfterPayment).slice(0, 10)}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Add Payment Section — suspended */}
              {selectedSale.status === "suspended" && (
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-2 sm:mb-3 flex items-center gap-2 text-sm sm:text-base">
                    <AlertCircle size={18} />
                    فاتورة معلقة
                  </h4>
                  <p className="text-sm text-muted-foreground mb-3">
                    يمكنك إتمام الفاتورة باختيار طريقة الدفع وتسجيل المبلغ المدفوع، أو إلغاء الفاتورة لإرجاع المنتجات إلى المستودع.
                  </p>
                  <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                    <Button onClick={openCompleteSuspendedDialog} className="gap-2 w-full sm:w-auto">
                      <Check size={16} />
                      إتمام الفاتورة
                    </Button>
                    {canCancelSuspended && (
                      <Button
                        variant="outline"
                        className="gap-2 w-full sm:w-auto text-destructive border-destructive/30 hover:bg-destructive/10"
                        onClick={() => handleCancelSuspendedSale(selectedSale)}
                        disabled={cancelSuspendedMutation.isPending}
                      >
                        <X size={16} />
                        إلغاء الفاتورة
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {selectedSale.remainingAmount > 0 && selectedSale.status !== "suspended" && (
                <div className="p-3 sm:p-4 rounded-lg bg-muted/20 border border-border">
                  <h4 className="font-semibold mb-2 sm:mb-3 flex items-center gap-2 text-sm sm:text-base">
                    <Banknote size={18} />
                    تسجيل دفعة جديدة
                  </h4>
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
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
                        className="w-full sm:w-auto shrink-0"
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
          )}
        </DialogContent>
      </Dialog>

      {/* Complete Suspended Invoice Dialog */}
      <Dialog open={completeSuspendedDialog} onOpenChange={setCompleteSuspendedDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>إتمام الفاتورة المعلقة</DialogTitle>
          </DialogHeader>
          {selectedSale && (
            <div className="space-y-4 mt-2">
              <p className="text-sm text-muted-foreground">
                إجمالي الفاتورة: <span className="font-semibold text-foreground">{selectedSale.total} د.أ</span>
              </p>
              <div>
                <Label className="text-sm font-semibold mb-2 block">طريقة الدفع</Label>
                <div className="grid grid-cols-4 gap-1">
                  <Button
                    variant={completePaymentType === "كاش" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => {
                      setCompletePaymentType("كاش");
                      setCompletePaidAmount(String(selectedSale.total));
                    }}
                  >
                    <Banknote size={14} />
                    <span className="text-[10px]">كاش</span>
                  </Button>
                  <Button
                    variant={completePaymentType === "تقسيط ذمة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => {
                      setCompletePaymentType("تقسيط ذمة");
                      setCompletePaidAmount("");
                    }}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">ذمة</span>
                  </Button>
                  <Button
                    variant={completePaymentType === "فيزا" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => {
                      setCompletePaymentType("فيزا");
                      setCompletePaidAmount(String(selectedSale.total));
                    }}
                  >
                    <CreditCard size={14} />
                    <span className="text-[10px]">فيزا</span>
                  </Button>
                  <Button
                    variant={completePaymentType === "محفظة" ? "default" : "outline"}
                    className="h-9 flex-col gap-0.5 px-1"
                    onClick={() => {
                      setCompletePaymentType("محفظة");
                      setCompletePaidAmount(String(selectedSale.total));
                    }}
                  >
                    <Wallet size={14} />
                    <span className="text-[10px]">محفظة</span>
                  </Button>
                </div>
              </div>
              {completePaymentType === "تقسيط ذمة" && (
                <div className="space-y-2">
                  <div>
                    <Label className="text-xs">المبلغ المدفوع</Label>
                    <Input
                      type="number"
                      min={0}
                      max={selectedSale.total}
                      value={completePaidAmount}
                      onChange={(e) => setCompletePaidAmount(clampNonNegative(e.target.value))}
                      placeholder="المبلغ المدفوع"
                      className="h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">تاريخ الاستحقاق</Label>
                    <Input
                      type="date"
                      value={completeDueDate}
                      onChange={(e) => setCompleteDueDate(e.target.value)}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
              )}
              <Button
                className="w-full"
                onClick={handleCompleteSuspendedSale}
                disabled={updateSaleMutation.isPending}
              >
                {updateSaleMutation.isPending ? "جاري الإتمام..." : "تأكيد إتمام الفاتورة"}
              </Button>
            </div>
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
      {/* Exchange Dialog */}
      <Dialog
        open={!!exchangeSale}
        onOpenChange={(open) => {
          if (!open && !exchangeMutation.isPending) {
            setExchangeSale(null);
            setExchangeRows([{ productId: "", quantity: "" }]);
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>استبدال — فاتورة #{exchangeSale?.id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-3">
              <Label>اختر المنتجات وكميات الاستبدال من الفاتورة</Label>
              {isLoadingExchange && (
                <p className="text-xs text-muted-foreground">جاري تحميل بيانات المخزون...</p>
              )}
              {isExchangeEligibilityError && (
                <p className="text-xs text-amber-600">
                  تعذر تحميل رصيد المخزون — يمكنك اختيار المنتجات من الفاتورة وسيتم التحقق عند التأكيد.
                </p>
              )}
              {exchangeLines.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  لا توجد منتجات متبقية للاستبدال في هذه الفاتورة.
                </p>
              ) : (
                <div className="space-y-3">
                  {exchangeRows.map((row, index) => {
                    const line = getExchangeLine(row.productId);
                    const maxQty = line?.remainingExchangeable;
                    const usedElsewhere = new Set(
                      exchangeRows
                        .filter((_, i) => i !== index)
                        .map((r) => r.productId)
                        .filter(Boolean)
                    );
                    const productOptions = exchangeLines.filter(
                      (l) => !usedElsewhere.has(l.productId) || l.productId === row.productId
                    );
                    return (
                      <div key={index} className="rounded-lg border p-3 space-y-2">
                        <div className="flex gap-2 items-start">
                          <div className="flex-1 space-y-2">
                            <Select
                              value={row.productId || undefined}
                              onValueChange={(v) => updateExchangeRow(index, { productId: v, quantity: "" })}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="اختر منتجاً من الفاتورة..." />
                              </SelectTrigger>
                              <SelectContent>
                                {productOptions.map((opt) => (
                                  <SelectItem key={opt.productId} value={opt.productId}>
                                    {opt.productName} — مباع: {opt.soldQuantity}
                                    {opt.exchangedQuantity > 0 ? ` (مستبدل: ${opt.exchangedQuantity})` : ""}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {line && (
                              <p className="text-xs text-muted-foreground">
                                متبقي للاستبدال: {line.remainingExchangeable}
                                {line.availableStock >= 0
                                  ? ` | متوفر في ${isAdmin ? "المخزون الرئيسي" : "مستودعك"}: ${line.availableStock}`
                                  : ""}
                              </p>
                            )}
                            <Input
                              type="number"
                              min={1}
                              max={maxQty}
                              disabled={!row.productId}
                              value={row.quantity}
                              onChange={(e) => updateExchangeRow(index, { quantity: e.target.value })}
                              placeholder={line ? `الكمية (حد أقصى ${line.remainingExchangeable})` : "الكمية"}
                            />
                          </div>
                          {exchangeRows.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="shrink-0 text-destructive"
                              onClick={() => removeExchangeRow(index)}
                            >
                              <X size={16} />
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1"
                    onClick={addExchangeRow}
                    disabled={exchangeRows.length >= exchangeLines.length}
                  >
                    <Plus size={14} />
                    إضافة منتج آخر
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>سبب الاستبدال</Label>
              <Textarea
                value={exchangeReason}
                onChange={(e) => setExchangeReason(e.target.value)}
                placeholder="مثال: عيب مصنع، كسر، غير مطابق..."
                rows={2}
              />
            </div>

            <p className="text-xs text-muted-foreground">
              {isAdmin
                ? "عند التأكيد: تُسجَّل الكمية في مستودع الإتلاف ويُخصم من المخزون الرئيسي."
                : "عند التأكيد: تُسجَّل الكمية في مستودع الإتلاف ويُخصم من مستودعك."}
            </p>
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                onClick={() => setExchangeSale(null)}
                disabled={exchangeMutation.isPending}
              >
                إلغاء
              </Button>
              <Button onClick={handleSubmitExchange} disabled={exchangeMutation.isPending}>
                {exchangeMutation.isPending ? "جاري التنفيذ..." : "تأكيد الاستبدال"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel Suspended Invoice Dialog */}
      <Dialog open={isCancelDialogOpen} onOpenChange={setIsCancelDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>إلغاء الفاتورة المعلقة</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p>سيتم إلغاء الفاتورة وإرجاع جميع المنتجات إلى المستودع الذي خُصمت منه (رئيسي للأدمن، مستودع الموظف للبيع من الموظف).</p>
            {saleToCancel && (
              <div className="mt-2 p-3 bg-muted rounded-md text-sm">
                <p>رقم الفاتورة: {saleToCancel.id}</p>
                <p>العميل: {saleToCancel.customer.name}</p>
                <p>الإجمالي: {saleToCancel.total} د.أ</p>
                <p>عدد الأصناف: {saleToCancel.items.length}</p>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsCancelDialogOpen(false)}>تراجع</Button>
            <Button
              variant="destructive"
              onClick={confirmCancelSuspendedSale}
              disabled={cancelSuspendedMutation.isPending}
            >
              {cancelSuspendedMutation.isPending ? "جاري الإلغاء..." : "تأكيد الإلغاء"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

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
    </ErrorBoundary>
  );
}
