import { useState, useMemo } from "react";
import { ProductVersionsPopover, ColoredVersionsList } from "@/components/ProductVersionsPopover";
import { Plus, Search, History, Package, User, Calendar, Tag, Filter, X, CalendarDays, Trash2, ChevronDown } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { translations } from "@/lib/translations";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts, getProductStockSummary } from "@/api/products";
import { getEmployees } from "@/api/employees";
import { getWithdrawals, createWithdrawal, deleteWithdrawal, updateWithdrawal } from "@/api/withdrawals";
import { toast } from "sonner";

interface Withdrawal {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeRole: string;
  products: { productId: string; name: string; quantity: number; price: number; minSellPrice: number }[];
  date: string;
  status: "مسحوب" | "مباع جزئياً" | "مباع كلياً";
  totalValue: number;
  soldValue: number;
  /** إجمالي مبيعات هذا الموظف (من الخادم) */
  employeeSoldTotal?: number;
  /** نسبة الكمية المباعة من الكمية المسحوبة (من الخادم) */
  soldPercentage?: number;
}

type DateFilter = "all" | "today" | "week" | "month" | "year" | "custom";

export default function Withdrawals() {
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreateWithdrawals = isAdmin || hasPermission('manage_withdrawals') || hasPermission('create_withdrawals');
  const canEditWithdrawals = isAdmin || hasPermission('manage_withdrawals') || hasPermission('edit_withdrawals');
  const canDeleteWithdrawals = isAdmin || hasPermission('manage_withdrawals') || hasPermission('delete_withdrawals');
  const canManageWithdrawals = canCreateWithdrawals || canEditWithdrawals || canDeleteWithdrawals;
  const { language } = useLanguage();
  const t = translations;
  const isRTL = language === "ar";
  const queryClient = useQueryClient();

  // Data Fetching
  const { data: apiProducts = [] } = useQuery({ queryKey: ['products'], queryFn: getProducts });
  const { data: stockSummary = [] } = useQuery({ queryKey: ['productStockSummary'], queryFn: getProductStockSummary });
  const { data: apiEmployees = [] } = useQuery({ queryKey: ['employees'], queryFn: getEmployees });
  const { data: apiWithdrawals = [] } = useQuery({ 
    queryKey: ['withdrawals', canManageWithdrawals ? 'all' : user?.id],
    queryFn: () => getWithdrawals(canManageWithdrawals ? undefined : user?.id || undefined),
  });

  const stockByProductId = useMemo(() => {
    const map = new Map<string, { total: number; main: number; employee: number }>();
    for (const s of stockSummary) {
      map.set(String(s.productId), {
        total: s.totalStock,
        main: s.mainStock,
        employee: s.employeeStock,
      });
    }
    return map;
  }, [stockSummary]);

  // Transform Data
  const products = useMemo(() => apiProducts.map(p => ({
    id: p.id,
    name: p.name,
    price: (p.price ?? p.priceVip ?? 0),
    minSellPrice: p.minSellPrice ?? 0,
    priceVip: p.priceVip || 0,
    priceMid: p.priceMid || 0,
    priceLow: p.priceLow || 0,
    stock: p.stock,
    category: p.category,
    versions: p.versions
  })), [apiProducts]);

  const employees = useMemo(() => apiEmployees.map(e => ({
    id: e.id,
    name: e.name,
    role: e.role || ""
  })), [apiEmployees]);

  const categories = useMemo(() => [...new Set(products.map(p => p.category))], [products]);

  const withdrawals = useMemo(
    () =>
      (apiWithdrawals as unknown as Withdrawal[]).filter(w => {
        if (canManageWithdrawals) return true;
        return String(w.employeeId) === String(user?.id);
      }),
    [apiWithdrawals, canManageWithdrawals, user?.id]
  );

  // Mutation
  const createMutation = useMutation({
    mutationFn: createWithdrawal,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['productStockSummary'] });
      toast.success(language === "ar" ? "تم إنشاء السحب بنجاح" : "Withdrawal created successfully");
      setIsAddDialogOpen(false);
      resetForm();
    },
    onError: (error) => {
      console.error(error);
      toast.error(language === "ar" ? "حدث خطأ" : "An error occurred");
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Withdrawal> }) => updateWithdrawal(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['productStockSummary'] });
      toast.success(language === "ar" ? "تم تحديث السحب بنجاح" : "Withdrawal updated successfully");
      setIsAddDialogOpen(false);
      resetForm();
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (language === "ar" ? "فشل تحديث السحب" : "Failed to update withdrawal"));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteWithdrawal,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['withdrawals'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      queryClient.invalidateQueries({ queryKey: ['withdrawnSummary'] });
      queryClient.invalidateQueries({ queryKey: ['productStockSummary'] });
      toast.success(language === "ar" ? "تم حذف السحب بنجاح" : "Withdrawal deleted successfully");
      setIsDetailsDialogOpen(false);
      setIsDeleteDialogOpen(false);
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (language === "ar" ? "فشل حذف السحب" : "Failed to delete withdrawal"));
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [selectedWithdrawal, setSelectedWithdrawal] = useState<Withdrawal | null>(null);
  const [editingWithdrawal, setEditingWithdrawal] = useState<Withdrawal | null>(null);
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [customDateRange, setCustomDateRange] = useState<{ start: Date | undefined; end: Date | undefined }>({
    start: undefined,
    end: undefined,
  });
  
  const [newWithdrawal, setNewWithdrawal] = useState({
    employeeId: "",
    selectedCategories: [] as string[],
    selectedProducts: [] as { productId: string; quantity: number }[],
  });

  const resetForm = () => {
    setNewWithdrawal({ employeeId: "", selectedCategories: [], selectedProducts: [] });
    setEditingWithdrawal(null);
  };

  const handleEdit = (withdrawal: Withdrawal) => {
    setEditingWithdrawal(withdrawal);
    setNewWithdrawal({
      employeeId: withdrawal.employeeId,
      selectedCategories: [], // We might need to derive this or leave empty as it's for filtering
      selectedProducts: withdrawal.products.map(p => ({ productId: p.productId, quantity: p.quantity }))
    });
    setIsDetailsDialogOpen(false);
    setIsAddDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    setSelectedWithdrawal(withdrawals.find(w => w.id === id) || null);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (selectedWithdrawal) {
      deleteMutation.mutate(selectedWithdrawal.id);
    }
  };
  
  // Product search within modal
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [displayCount, setDisplayCount] = useState(50);

  // Filter products by selected categories and search
  const filteredProducts = useMemo(() => {
    if (newWithdrawal.selectedCategories.length === 0) {
      return [];
    }
    let result = products.filter(p => newWithdrawal.selectedCategories.includes(p.category));
    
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
  }, [newWithdrawal.selectedCategories, productSearchQuery, products]);
  
  const displayedProducts = useMemo(() => filteredProducts.slice(0, displayCount), [filteredProducts, displayCount]);
  const hasMoreProducts = displayCount < filteredProducts.length;

  const totalWithdrawalPrice = useMemo(() => {
    return newWithdrawal.selectedProducts.reduce((total, sp) => {
      const product = products.find(p => p.id === sp.productId);
      const price = product?.price ?? 0;
      return total + price * sp.quantity;
    }, 0);
  }, [newWithdrawal.selectedProducts, products]);

  // Date filtering logic
  const getDateFilteredWithdrawals = (withdrawalsList: Withdrawal[]) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - today.getDay());
    
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    
    const startOfYear = new Date(today.getFullYear(), 0, 1);

    return withdrawalsList.filter(w => {
      const withdrawalDate = new Date(w.date);
      withdrawalDate.setHours(0, 0, 0, 0);

      switch (dateFilter) {
        case "today":
          return withdrawalDate.getTime() === today.getTime();
        case "week":
          return withdrawalDate >= startOfWeek;
        case "month":
          return withdrawalDate >= startOfMonth;
        case "year":
          return withdrawalDate >= startOfYear;
        case "custom": {
          if (!customDateRange.start && !customDateRange.end) return true;
          const start = customDateRange.start ? new Date(customDateRange.start) : null;
          const end = customDateRange.end ? new Date(customDateRange.end) : null;
          if (start) start.setHours(0, 0, 0, 0);
          if (end) end.setHours(23, 59, 59, 999);
          if (start && end) return withdrawalDate >= start && withdrawalDate <= end;
          if (start) return withdrawalDate >= start;
          if (end) return withdrawalDate <= end;
          return true;
        }
        default:
          return true;
      }
    });
  };

  const handleCardClick = (withdrawal: Withdrawal) => {
    setSelectedWithdrawal(withdrawal);
    setIsDetailsDialogOpen(true);
  };

  const clearCustomDateRange = () => {
    setCustomDateRange({ start: undefined, end: undefined });
  };

  const filteredWithdrawals = getDateFilteredWithdrawals(
    withdrawals.filter(w => 
      w.employeeName.includes(searchQuery) || w.id.includes(searchQuery)
    )
  );

  const handleCategoryToggle = (category: string) => {
    setNewWithdrawal(prev => {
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

  const handleAddWithdrawal = () => {
    if (createMutation.isPending || updateMutation.isPending) return;
    if (editingWithdrawal) {
      if (!canEditWithdrawals) {
        toast.error(language === "ar" ? "ليس لديك صلاحية تعديل السحوبات" : "You do not have permission to edit withdrawals");
        return;
      }
    } else if (!canCreateWithdrawals) {
      toast.error(language === "ar" ? "ليس لديك صلاحية إنشاء سحب جديد" : "You do not have permission to create withdrawals");
      return;
    }
    const targetEmployeeId = (canCreateWithdrawals || canEditWithdrawals) ? newWithdrawal.employeeId : user?.id;
    const employee = employees.find(e => e.id === targetEmployeeId);
    if (!employee) return;

    const withdrawalProducts = newWithdrawal.selectedProducts.map(sp => {
      const product = products.find(p => p.id === sp.productId);
      const price = product?.price ?? 0;
      return {
        productId: sp.productId,
        name: product?.name || "",
        quantity: sp.quantity,
        price,
        minSellPrice: product?.minSellPrice ?? 0,
        priceVip: product?.priceVip ?? 0,
        priceMid: product?.priceMid ?? 0,
        priceLow: product?.priceLow ?? 0,
      };
    });

    const totalValue = withdrawalProducts.reduce((acc, p) => acc + (p.price * p.quantity), 0);

    const withdrawalData: Omit<Withdrawal, 'id'> = {
      employeeId: employee.id,
      employeeName: employee.name,
      employeeRole: employee.role,
      products: withdrawalProducts,
      date: new Date().toISOString().split('T')[0],
      status: editingWithdrawal ? editingWithdrawal.status : "مسحوب",
      totalValue,
      soldValue: editingWithdrawal ? editingWithdrawal.soldValue : 0,
    };

    if (editingWithdrawal) {
      updateMutation.mutate({ id: editingWithdrawal.id, data: withdrawalData });
    } else {
      createMutation.mutate(withdrawalData);
    }
  };

  const statusColors = {
    "مسحوب": "bg-primary/10 text-primary border-primary/20",
    "مباع جزئياً": "bg-warning/10 text-warning border-warning/20",
    "مباع كلياً": "bg-success/10 text-success border-success/20",
  };

  const getStatusText = (status: Withdrawal["status"]) => {
    const statusMap = {
      "مسحوب": t.withdrawalsPage.withdrawn,
      "مباع جزئياً": t.withdrawalsPage.partiallySold,
      "مباع كلياً": t.withdrawalsPage.fullySold,
    };
    return statusMap[status]?.[language] || status;
  };

  const dateFilterLabels: Record<DateFilter, { ar: string; en: string }> = {
    all: { ar: "الكل", en: "All" },
    today: { ar: "اليوم", en: "Today" },
    week: { ar: "هذا الأسبوع", en: "This Week" },
    month: { ar: "هذا الشهر", en: "This Month" },
    year: { ar: "هذه السنة", en: "This Year" },
    custom: { ar: "نطاق مخصص", en: "Custom Range" },
  };

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-orange-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-amber-400/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-400 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <Package size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-400 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">{t.withdrawalsPage.title[language]}</h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">{t.withdrawalsPage.subtitle[language]}</p>
            </div>
          </div>
        
          <Dialog
            open={isAddDialogOpen}
            onOpenChange={(open) => {
              setIsAddDialogOpen(open);
              if (!open) resetForm();
            }}
          >
            {canCreateWithdrawals ? (
              <DialogTrigger asChild>
                <Button className="gap-2">
                  <Plus size={20} />
                  {t.withdrawalsPage.newWithdrawal[language]}
                </Button>
              </DialogTrigger>
            ) : null}
            <DialogContent className="max-w-md max-h-[90vh] flex flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
              <DialogHeader className="shrink-0 border-b border-border px-4 py-3 pb-2">
                <DialogTitle className="text-base">{t.withdrawalsPage.createWithdrawal[language]}</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3 [scrollbar-width:thin]">
                {/* Employee Selection */}
                <div>
                  <Label className="text-xs mb-1 block">{t.withdrawalsPage.selectEmployee[language]}</Label>
                  <Select 
                    value={(canCreateWithdrawals || canEditWithdrawals) ? newWithdrawal.employeeId : user?.id || ""}
                    onValueChange={(value) => setNewWithdrawal({...newWithdrawal, employeeId: value})}
                    disabled={!(canCreateWithdrawals || canEditWithdrawals)}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder={t.withdrawalsPage.selectEmployee[language]} />
                    </SelectTrigger>
                    <SelectContent>
                      {employees.map(emp => (
                        <SelectItem key={emp.id} value={emp.id}>
                          {emp.name} ({emp.role})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Category Selection - Dropdown */}
                <div>
                  <Label className="text-xs mb-1.5 flex items-center gap-1">
                    <Tag size={12} />
                    {language === "ar" ? "اختر الفئة" : "Select Category"}
                  </Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        role="combobox"
                        className="w-full justify-between h-8 text-sm font-normal"
                      >
                        <span className="truncate">
                          {newWithdrawal.selectedCategories.length === 0
                            ? (language === "ar" ? "اختر الفئة" : "Select Category")
                            : newWithdrawal.selectedCategories.length === categories.length
                            ? (language === "ar" ? "كل الفئات" : "All Categories")
                            : `${newWithdrawal.selectedCategories.length} ${language === "ar" ? "فئة مختارة" : "selected"}`}
                        </span>
                        <ChevronDown size={16} className="opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                      <ScrollArea className="max-h-60">
                        <div className="p-1 space-y-0.5">
                          {categories.map(category => {
                            const isSelected = newWithdrawal.selectedCategories.includes(category);
                            return (
                              <div
                                key={category}
                                className={`flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer text-sm hover:bg-muted/50 ${
                                  isSelected ? "bg-muted" : ""
                                }`}
                                onClick={() => handleCategoryToggle(category)}
                              >
                                <Checkbox
                                  checked={isSelected}
                                  className="pointer-events-none h-4 w-4"
                                />
                                <span>{category}</span>
                              </div>
                            );
                          })}
                        </div>
                      </ScrollArea>
                      {newWithdrawal.selectedCategories.length > 0 && (
                        <div className="border-t p-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="w-full h-7 text-xs"
                            onClick={(e) => {
                              e.preventDefault();
                              setNewWithdrawal(prev => ({ ...prev, selectedCategories: [] }));
                            }}
                          >
                            <X size={12} className="ml-1" />
                            {language === "ar" ? "مسح الكل" : "Clear all"}
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
                
                {/* Products List */}
                {newWithdrawal.selectedCategories.length > 0 && (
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
                        placeholder={language === "ar" ? "ابحث عن منتج أو إصدار" : "Search product or version"}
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
                    
                    <div className="flex items-center justify-between text-xs">
                      <Label className="text-xs">{t.common.products[language]} ({filteredProducts.length})</Label>
                      {newWithdrawal.selectedProducts.length > 0 && (
                        <Badge variant="secondary" className="text-xs h-5">
                          {newWithdrawal.selectedProducts.length} {language === "ar" ? "مختار" : "selected"}
                        </Badge>
                      )}
                    </div>
                    
                    <ScrollArea className="h-48 rounded-lg border border-border">
                      <div className="p-1.5 space-y-1">
                        {displayedProducts.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-6 text-muted-foreground">
                            <Package size={28} className="mb-1 opacity-50" />
                            <p className="text-xs">{language === "ar" ? "لا توجد منتجات مطابقة" : "No matching products"}</p>
                          </div>
                        ) : (
                          <>
                            {displayedProducts.map(product => {
                              const selected = newWithdrawal.selectedProducts.find(sp => sp.productId === product.id);
                              const quantity = selected?.quantity || 0;
                              const stockInfo = stockByProductId.get(String(product.id));
                              
                              return (
                                <div 
                                  key={product.id} 
                                  className={`flex items-center gap-2 p-2 rounded-lg border transition-all duration-200 ${
                                    quantity > 0 
                                      ? "border-primary/50 bg-primary/5" 
                                      : "border-border bg-card"
                                  }`}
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
                                        <span>{product.price} {t.common.currency[language]}</span>
                                        <span>•</span>
                                        <span>
                                          {language === "ar"
                                            ? `المتوفر: ${stockInfo?.total ?? product.stock} (رئيسي: ${stockInfo?.main ?? 0} | موظفين: ${stockInfo?.employee ?? 0})`
                                            : `Available: ${stockInfo?.total ?? product.stock} (Main: ${stockInfo?.main ?? 0} | Employees: ${stockInfo?.employee ?? 0})`}
                                        </span>
                                      </div>
                                    </div>
                                  </ProductVersionsPopover>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <div className="flex flex-col items-center gap-0.5">
                                      <Label className="text-[10px] text-muted-foreground font-medium">
                                        {t.common.quantity[language]}
                                      </Label>
                                      <Input
                                        type="number"
                                        min="0"
                                        max={product.stock}
                                        value={selected?.quantity || ""}
                                        onChange={(e) => {
                                          const qty = Math.min(Math.max(0, parseInt(e.target.value) || 0), product.stock);
                                          const existing = newWithdrawal.selectedProducts.filter(sp => sp.productId !== product.id);
                                          if (qty > 0) {
                                            setNewWithdrawal({
                                              ...newWithdrawal,
                                              selectedProducts: [...existing, { productId: product.id, quantity: qty }]
                                            });
                                          } else {
                                            setNewWithdrawal({ ...newWithdrawal, selectedProducts: existing });
                                          }
                                        }}
                                        className="w-14 h-7 text-center text-sm"
                                      />
                                    </div>
                                    {/* Remove button - shown when quantity > 0 */}
                                    {quantity > 0 && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        onClick={() => {
                                          setNewWithdrawal({
                                            ...newWithdrawal,
                                            selectedProducts: newWithdrawal.selectedProducts.filter(sp => sp.productId !== product.id)
                                          });
                                        }}
                                      >
                                        <X size={14} />
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                            
                            {/* Load More Button */}
                            {hasMoreProducts && (
                              <Button
                                variant="outline"
                                className="w-full mt-1 h-7 text-xs"
                                onClick={() => setDisplayCount(prev => prev + 50)}
                              >
                                {language === "ar" ? `المزيد (${filteredProducts.length - displayCount})` : `More (${filteredProducts.length - displayCount})`}
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </ScrollArea>
                  </div>
                )}

                {/* Selected Products Summary */}
                {newWithdrawal.selectedProducts.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-medium flex items-center gap-1">
                        <Package size={12} />
                        {language === "ar" ? "المنتجات المختارة" : "Selected Products"}
                      </Label>
                      <Badge variant="secondary" className="text-xs h-5">
                        {newWithdrawal.selectedProducts.reduce((acc, sp) => acc + sp.quantity, 0)} {language === "ar" ? "قطعة" : "items"}
                      </Badge>
                    </div>
                    <div
                      className="max-h-[min(42vh,340px)] overflow-y-auto overflow-x-hidden rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-1.5 [scrollbar-width:thin]"
                      dir={isRTL ? "rtl" : "ltr"}
                    >
                      {newWithdrawal.selectedProducts.map((sp) => {
                        const product = products.find((p) => p.id === sp.productId);
                        if (!product) return null;
                        return (
                          <div
                            key={sp.productId}
                            className="flex items-center justify-between gap-2 p-2 rounded-md bg-background/80 border border-border/50"
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium break-words">{product.name}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {product.price} {t.common.currency[language]} × {sp.quantity}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-bold text-primary whitespace-nowrap">
                                {product.price * sp.quantity} {t.common.currency[language]}
                              </span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 text-destructive hover:bg-destructive/10 shrink-0"
                                onClick={() => {
                                  setNewWithdrawal({
                                    ...newWithdrawal,
                                    selectedProducts: newWithdrawal.selectedProducts.filter((p) => p.productId !== sp.productId),
                                  });
                                }}
                              >
                                <X size={12} />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              </div>
              <div className="shrink-0 border-t border-border bg-background/95 px-4 py-3 space-y-2 backdrop-blur-sm">
                {newWithdrawal.selectedProducts.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/20">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">
                        {language === "ar" ? "الإجمالي" : "Total"}
                      </span>
                      <span className="text-lg font-bold text-primary">
                        {totalWithdrawalPrice} {t.common.currency[language]}
                      </span>
                    </div>
                  </div>
                )}
                <Button
                  onClick={handleAddWithdrawal}
                  className="w-full h-9"
                  disabled={
                    (editingWithdrawal ? !canEditWithdrawals : !canCreateWithdrawals) ||
                    !newWithdrawal.employeeId ||
                    newWithdrawal.selectedProducts.length === 0 ||
                    createMutation.isPending ||
                    updateMutation.isPending
                  }
                >
                  {createMutation.isPending || updateMutation.isPending
                    ? language === "ar"
                      ? "جاري الحفظ..."
                      : "Saving..."
                    : t.withdrawalsPage.createWithdrawalBtn[language]}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Search and Date Filters */}
        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className={`absolute ${isRTL ? "right-3" : "left-3"} top-1/2 -translate-y-1/2 text-muted-foreground`} size={20} />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.withdrawalsPage.searchWithdrawal[language]}
              className={isRTL ? "pr-10" : "pl-10"}
            />
          </div>
          
          {/* Date Filter Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <Filter size={18} className="text-muted-foreground" />
            {(Object.keys(dateFilterLabels) as DateFilter[]).filter(f => f !== "custom").map((filter) => (
              <Button
                key={filter}
                variant={dateFilter === filter ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  setDateFilter(filter);
                  clearCustomDateRange();
                }}
                className="transition-all duration-200"
              >
                {dateFilterLabels[filter][language]}
              </Button>
            ))}
          </div>
        </div>

        {/* Custom Date Range */}
        <div className="flex flex-col md:flex-row items-start md:items-center gap-4 p-4 rounded-xl bg-muted/30 border border-border/50">
          <div className="flex items-center gap-2">
            <CalendarDays size={18} className="text-muted-foreground" />
            <span className="text-sm font-medium">
              {language === "ar" ? "فلترة حسب نطاق التاريخ:" : "Filter by date range:"}
            </span>
          </div>
          
          <div className="flex flex-wrap items-center gap-3">
            {/* Start Date Picker */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "justify-start text-left font-normal min-w-[140px]",
                    !customDateRange.start && "text-muted-foreground"
                  )}
                >
                  <Calendar className={cn("h-4 w-4", isRTL ? "ml-2" : "mr-2")} />
                  {customDateRange.start 
                    ? format(customDateRange.start, "yyyy-MM-dd") 
                    : (language === "ar" ? "من تاريخ" : "Start Date")
                  }
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 z-50 bg-background" align="start">
                <CalendarComponent
                  mode="single"
                  selected={customDateRange.start}
                  onSelect={(date) => {
                    setCustomDateRange(prev => ({ ...prev, start: date }));
                    setDateFilter("custom");
                  }}
                  initialFocus
                  className={cn("p-3 pointer-events-auto")}
                />
              </PopoverContent>
            </Popover>

            <span className="text-muted-foreground">—</span>

            {/* End Date Picker */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "justify-start text-left font-normal min-w-[140px]",
                    !customDateRange.end && "text-muted-foreground"
                  )}
                >
                  <Calendar className={cn("h-4 w-4", isRTL ? "ml-2" : "mr-2")} />
                  {customDateRange.end 
                    ? format(customDateRange.end, "yyyy-MM-dd") 
                    : (language === "ar" ? "إلى تاريخ" : "End Date")
                  }
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 z-50 bg-background" align="start">
                <CalendarComponent
                  mode="single"
                  selected={customDateRange.end}
                  onSelect={(date) => {
                    setCustomDateRange(prev => ({ ...prev, end: date }));
                    setDateFilter("custom");
                  }}
                  initialFocus
                  className={cn("p-3 pointer-events-auto")}
                />
              </PopoverContent>
            </Popover>

            {/* Clear Button */}
            {(customDateRange.start || customDateRange.end) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  clearCustomDateRange();
                  setDateFilter("all");
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X size={16} className={isRTL ? "ml-1" : "mr-1"} />
                {language === "ar" ? "مسح" : "Clear"}
              </Button>
            )}
          </div>

          {/* Date range validation message */}
          {customDateRange.start && customDateRange.end && customDateRange.start > customDateRange.end && (
            <span className="text-destructive text-sm">
              {language === "ar" ? "تاريخ البداية يجب أن يكون قبل تاريخ النهاية" : "Start date must be before end date"}
            </span>
          )}
        </div>

        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t.withdrawalsPage.totalWithdrawals[language]}</p>
                <p className="text-2xl font-bold mt-1">{filteredWithdrawals.length}</p>
              </div>
              <div className="p-3 rounded-xl bg-primary/10 text-primary">
                <Package size={24} />
              </div>
            </div>
          </div>
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t.withdrawalsPage.withdrawnValue[language]}</p>
                <p className="text-2xl font-bold mt-1">
                  {filteredWithdrawals.reduce((acc, w) => acc + w.totalValue, 0)} {t.common.currency[language]}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-accent/10 text-accent">
                <Package size={24} />
              </div>
            </div>
          </div>
          <div className="stat-card">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t.withdrawalsPage.soldFromWithdrawals[language]}</p>
                <p className="text-2xl font-bold mt-1">
                  {filteredWithdrawals.reduce((acc, w) => acc + (w.employeeSoldTotal ?? w.soldValue ?? 0), 0)} {t.common.currency[language]}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-success/10 text-success">
                <Package size={24} />
              </div>
            </div>
          </div>
        </div>

        {/* Withdrawals List */}
        <div className="space-y-4">
          {filteredWithdrawals.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package size={48} className="mx-auto mb-4 opacity-50" />
              <p>{language === "ar" ? "لا توجد سحوبات" : "No withdrawals found"}</p>
            </div>
          ) : (
            filteredWithdrawals.map((withdrawal) => (
              <div 
                key={withdrawal.id} 
                className="glass-card rounded-xl p-6 cursor-pointer hover:ring-2 hover:ring-primary/50 transition-all duration-200"
                onClick={() => handleCardClick(withdrawal)}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl gradient-primary flex items-center justify-center text-white font-bold">
                      {withdrawal.employeeName.charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-lg">{withdrawal.id}</h3>
                        <Badge variant="outline" className={statusColors[withdrawal.status]}>
                          {getStatusText(withdrawal.status)}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                        <span className="flex items-center gap-1">
                          <User size={14} />
                          {(canManageWithdrawals || withdrawal.employeeId === user?.id) ? withdrawal.employeeName : "—"}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar size={14} />
                          {withdrawal.date}
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <div className={isRTL ? "text-left" : "text-right"}>
                      <p className="text-sm text-muted-foreground">{t.withdrawalsPage.totalValue[language]}</p>
                      <p className="text-xl font-bold text-primary">{withdrawal.totalValue} {t.common.currency[language]}</p>
                    </div>
                    {(withdrawal.employeeSoldTotal !== undefined && withdrawal.employeeSoldTotal > 0) && (
                      <div className={isRTL ? "text-left" : "text-right"}>
                        <p className="text-sm text-muted-foreground">{language === "ar" ? "إجمالي مباع (هذا الموظف)" : "Sold by employee"}</p>
                        <p className="text-xl font-bold text-success">{withdrawal.employeeSoldTotal} {t.common.currency[language]}</p>
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="border-t border-border pt-4">
                  <p className="text-sm text-muted-foreground mb-3">{t.withdrawalsPage.withdrawnProducts[language]}:</p>
                  <div className="flex flex-wrap gap-2">
                    {withdrawal.products.map((product, index) => (
                      <Badge key={index} variant="secondary" className="py-2 px-3">
                        {product.name} × {product.quantity}
                      </Badge>
                    ))}
                  </div>
                </div>
                
                {/* Progress Bar: use employeeSoldTotal when available */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-sm mb-2">
                    <span className="text-muted-foreground">{t.withdrawalsPage.soldPercentage[language]}</span>
                    <span className="font-medium">
                      {typeof withdrawal.soldPercentage === 'number' ? withdrawal.soldPercentage : (withdrawal.totalValue > 0
                        ? Math.min(
                            100,
                            Math.round(
                              ((withdrawal.employeeSoldTotal ?? withdrawal.soldValue ?? 0) / withdrawal.totalValue) * 100
                            )
                          )
                        : 0)}%
                    </span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-success rounded-full transition-all duration-300"
                      style={{ width: `${typeof withdrawal.soldPercentage === 'number' ? withdrawal.soldPercentage : (withdrawal.totalValue > 0 ? Math.min(100, ((withdrawal.employeeSoldTotal ?? withdrawal.soldValue ?? 0) / withdrawal.totalValue) * 100) : 0)}%` }}
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Withdrawal Details Dialog */}
        <Dialog open={isDetailsDialogOpen} onOpenChange={setIsDetailsDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3">
                <Package size={24} className="text-primary" />
                {language === "ar" ? "تفاصيل السحب" : "Withdrawal Details"}: {selectedWithdrawal?.id}
              </DialogTitle>
            </DialogHeader>
            
            {selectedWithdrawal && (
              <div className="space-y-6 mt-4">
                {/* Overview Section */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-muted/30 border border-border/50">
                    <p className="text-sm text-muted-foreground mb-1">
                      {language === "ar" ? "الموظف" : "Employee"}
                    </p>
                    <p className="font-semibold flex items-center gap-2">
                      <User size={16} className="text-primary" />
                      {(canManageWithdrawals || selectedWithdrawal.employeeId === user?.id) ? selectedWithdrawal.employeeName : "—"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">{selectedWithdrawal.employeeRole}</p>
                  </div>
                  
                  <div className="p-4 rounded-xl bg-muted/30 border border-border/50">
                    <p className="text-sm text-muted-foreground mb-1">
                      {language === "ar" ? "التاريخ" : "Date"}
                    </p>
                    <p className="font-semibold flex items-center gap-2">
                      <Calendar size={16} className="text-primary" />
                      {selectedWithdrawal.date}
                    </p>
                  </div>
                </div>

                {/* Status and Values */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-primary/10 border border-primary/20 text-center">
                    <p className="text-sm text-muted-foreground mb-1">
                      {t.withdrawalsPage.totalValue[language]}
                    </p>
                    <p className="text-xl font-bold text-primary">
                      {selectedWithdrawal.totalValue} {t.common.currency[language]}
                    </p>
                  </div>
                  
                  <div className="p-4 rounded-xl bg-success/10 border border-success/20 text-center">
                    <p className="text-sm text-muted-foreground mb-1">
                      {language === "ar" ? "إجمالي مباع (هذا الموظف)" : "Sold by employee"}
                    </p>
                    <p className="text-xl font-bold text-success">
                      {selectedWithdrawal.employeeSoldTotal ?? selectedWithdrawal.soldValue} {t.common.currency[language]}
                    </p>
                  </div>
                  
                  <div className="p-4 rounded-xl bg-muted/50 border border-border/50 text-center">
                    <p className="text-sm text-muted-foreground mb-1">
                      {t.common.status[language]}
                    </p>
                    <Badge variant="outline" className={cn("mt-1", statusColors[selectedWithdrawal.status])}>
                      {getStatusText(selectedWithdrawal.status)}
                    </Badge>
                  </div>
                </div>

                {/* Products Table */}
                <div>
                  <h4 className="font-semibold mb-3 flex items-center gap-2">
                    <Package size={18} className="text-primary" />
                    {t.withdrawalsPage.withdrawnProducts[language]}
                  </h4>
                  <div className="rounded-xl border border-border overflow-hidden">
                    <table className="w-full">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className={cn("p-3 text-sm font-medium", isRTL ? "text-right" : "text-left")}>
                            {t.common.product[language]}
                          </th>
                          <th className="p-3 text-sm font-medium text-center">
                            {t.common.quantity[language]}
                          </th>
                          <th className="p-3 text-sm font-medium text-center">
                            {t.common.price[language]}
                          </th>
                          <th className={cn("p-3 text-sm font-medium", isRTL ? "text-left" : "text-right")}>
                            {t.common.total[language]}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedWithdrawal.products.map((product, index) => (
                          <tr key={index} className="border-t border-border">
                            <td className={cn("p-3", isRTL ? "text-right" : "text-left")}>
                              {product.name}
                            </td>
                            <td className="p-3 text-center">{product.quantity}</td>
                            <td className="p-3 text-center">
                              {product.price} {t.common.currency[language]}
                            </td>
                            <td className={cn("p-3 font-medium text-primary", isRTL ? "text-left" : "text-right")}>
                              {product.price * product.quantity} {t.common.currency[language]}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-muted/30">
                        <tr className="border-t border-border">
                          <td colSpan={3} className={cn("p-3 font-semibold", isRTL ? "text-right" : "text-left")}>
                            {t.common.total[language]}
                          </td>
                          <td className={cn("p-3 font-bold text-primary text-lg", isRTL ? "text-left" : "text-right")}>
                            {selectedWithdrawal.totalValue} {t.common.currency[language]}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Sold Progress - quantity sold / quantity withdrawn */}
                <div className="p-4 rounded-xl bg-muted/30 border border-border/50">
                  <div className="flex items-center justify-between text-sm mb-2">
                    <span className="text-muted-foreground">{t.withdrawalsPage.soldPercentage[language]}</span>
                    <span className="font-medium">
                      {typeof selectedWithdrawal.soldPercentage === 'number' ? selectedWithdrawal.soldPercentage : (selectedWithdrawal.totalValue > 0
                        ? Math.min(
                            100,
                            Math.round(
                              ((selectedWithdrawal.employeeSoldTotal ?? selectedWithdrawal.soldValue ?? 0) / selectedWithdrawal.totalValue) * 100
                            )
                          )
                        : 0)}%
                    </span>
                  </div>
                  <div className="h-3 bg-muted rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-success rounded-full transition-all duration-300"
                      style={{ 
                        width: `${
                          typeof selectedWithdrawal.soldPercentage === 'number' ? selectedWithdrawal.soldPercentage : (selectedWithdrawal.totalValue > 0
                            ? Math.min(
                                100,
                                ((selectedWithdrawal.employeeSoldTotal ?? selectedWithdrawal.soldValue ?? 0) / selectedWithdrawal.totalValue) * 100
                              )
                            : 0)
                        }%` 
                      }}
                    />
                  </div>
                </div>

                {(canEditWithdrawals || canDeleteWithdrawals) && (
                  <div className="pt-2 border-t mt-4 flex gap-2">
                    {canEditWithdrawals && (
                    <Button 
                      variant="outline" 
                      className="flex-1"
                      onClick={() => {
                        if (selectedWithdrawal) {
                          handleEdit(selectedWithdrawal);
                        }
                      }}
                    >
                      {language === "ar" ? "تعديل" : "Edit"}
                    </Button>
                    )}
                    {canDeleteWithdrawals && (
                    <Button 
                      variant="outline" 
                      className="flex-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => handleDelete(selectedWithdrawal.id)}
                    >
                      <Trash2 size={16} className="mr-2" />
                      {language === "ar" ? "حذف السحب" : "Delete Withdrawal"}
                    </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {language === "ar" ? "هل أنت متأكد؟" : "Are you sure?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {language === "ar" 
                  ? "هذا الإجراء لا يمكن التراجع عنه. سيتم حذف سجل السحب نهائياً." 
                  : "This action cannot be undone. The withdrawal record will be permanently deleted."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>
                {language === "ar" ? "إلغاء" : "Cancel"}
              </AlertDialogCancel>
              <AlertDialogAction 
                onClick={confirmDelete}
                className="bg-destructive hover:bg-destructive/90"
              >
                {language === "ar" ? "حذف" : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
