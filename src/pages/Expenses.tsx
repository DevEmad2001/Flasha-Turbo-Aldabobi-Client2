import { useState } from "react";
import { Plus, Search, Wallet, Calendar, DollarSign, TrendingDown, Trash2, Pencil } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getExpenses, createExpense, updateExpense, deleteExpense, getExpenseCategories, type Expense } from "@/api/expenses";
import { toast } from "@/hooks/use-toast";


export default function Expenses() {
  const { t, language } = useLanguage();
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canCreateExpenses = isAdmin || hasPermission('manage_expenses') || hasPermission('create_expenses');
  const canEditExpenses = isAdmin || hasPermission('manage_expenses') || hasPermission('edit_expenses');
  const canDeleteExpenses = isAdmin || hasPermission('manage_expenses') || hasPermission('delete_expenses');
  const canManageExpenses = canCreateExpenses || canEditExpenses || canDeleteExpenses;
  // فقط الأدمن أو من له صلاحية إدارة كاملة يرون مصروفات الآخرين
  const canSeeAllExpenses = isAdmin || hasPermission('manage_expenses');
  const currency = t("د.أ", "JD");
  const queryClient = useQueryClient();
  
  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['expenses'],
    queryFn: getExpenses,
  });

  const { data: categories = [], isLoading: isCategoriesLoading } = useQuery({
    queryKey: ['expenseCategories'],
    queryFn: getExpenseCategories,
  });

  const createMutation = useMutation({
    mutationFn: createExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      toast({ title: t("تمت العملية", "Success"), description: t("تم تسجيل المصروف بنجاح", "Expense registered successfully") });
      setIsAddDialogOpen(false);
      setNewExpense({
        category: "",
        description: "",
        amount: "",
        notes: "",
      });
    },
    onError: (error) => {
      console.error(error);
      toast({ 
        title: t("خطأ", "Error"), 
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء تسجيل المصروف", "Error registering expense"), 
        variant: "destructive" 
      });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      toast({ title: t("تم الحذف", "Deleted"), description: t("تم حذف المصروف بنجاح", "Expense deleted successfully") });
    },
    onError: (error) => {
      console.error(error);
      toast({ 
        title: t("خطأ", "Error"), 
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء حذف المصروف", "Error deleting expense"), 
        variant: "destructive" 
      });
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Omit<Expense, 'id'>> }) => updateExpense(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      toast({ title: t("تم التحديث", "Updated"), description: t("تم تحديث المصروف بنجاح", "Expense updated successfully") });
      setIsEditDialogOpen(false);
      setEditingExpense(null);
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث المصروف", "Error updating expense"),
        variant: "destructive",
      });
    },
  });

  const handleDeleteExpense = (id: string) => {
    if (confirm(t("هل أنت متأكد من حذف هذا المصروف؟", "Are you sure you want to delete this expense?"))) {
      deleteMutation.mutate(id);
    }
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  
  const [newExpense, setNewExpense] = useState({
    category: "",
    description: "",
    amount: "",
    notes: "",
  });

  const filteredExpenses = expenses.filter((e: Expense) => {
    const description = e.description || "";
    const category = e.category || "";
    const matchesSearch =
      description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.id.includes(searchQuery) ||
      category.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory =
      selectedCategory === "all" || category === selectedCategory;
    const isOwnExpense = String(e.employeeId) === String(user?.id);

    if (!canSeeAllExpenses && !isOwnExpense) return false;
    return matchesSearch && matchesCategory;
  });

  const clampNonNegative = (val: string): string => {
    if (val === '' || val === '-') return val;
    const num = parseFloat(val);
    if (!isNaN(num) && num < 0) return '0';
    return val;
  };

  const handleAddExpense = () => {
    if (createMutation.isPending) return;
    const amt = parseFloat(newExpense.amount) || 0;
    if (amt < 0) {
      toast({ title: t("خطأ", "Error"), description: t("لا يمكن إدخال قيم سالبة", "Negative values are not allowed"), variant: "destructive" });
      return;
    }
    const expense: Omit<Expense, "id"> = {
      description: newExpense.description,
      amount: parseFloat(newExpense.amount),
      category: newExpense.category,
      date: new Date().toISOString().split("T")[0],
      employeeId: user?.id,
      employeeName: user?.name || user?.username || "Admin",
      notes: newExpense.notes || undefined,
    };
    createMutation.mutate(expense);
  };

  const openEditDialog = (expense: Expense) => {
    setEditingExpense(expense);
    setIsEditDialogOpen(true);
  };

  const handleUpdateExpense = () => {
    if (!editingExpense || updateMutation.isPending) return;
    const amt = parseFloat(String(editingExpense.amount)) || 0;
    if (amt < 0) {
      toast({ title: t("خطأ", "Error"), description: t("لا يمكن إدخال قيم سالبة", "Negative values are not allowed"), variant: "destructive" });
      return;
    }
    if (!editingExpense.category || !editingExpense.description) {
      toast({ title: t("خطأ", "Error"), description: t("يرجى تعبئة الحقول المطلوبة", "Please fill required fields"), variant: "destructive" });
      return;
    }
    updateMutation.mutate({
      id: editingExpense.id,
      data: {
        description: editingExpense.description,
        amount: amt,
        category: editingExpense.category,
        date: editingExpense.date,
        notes: editingExpense.notes || undefined,
      },
    });
  };

  const totalExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
  const thisMonthExpenses = filteredExpenses.filter(e => {
    const expenseDate = new Date(e.date);
    const now = new Date();
    return expenseDate.getMonth() === now.getMonth() && expenseDate.getFullYear() === now.getFullYear();
  }).reduce((acc, e) => acc + e.amount, 0);

  const expensesByCategory = (() => {
    const totals: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      const key = e.category || t("غير مصنف", "Uncategorized");
      totals[key] = (totals[key] || 0) + e.amount;
    });
    return Object.entries(totals)
      .map(([name, total]) => ({ name, total }))
      .filter((c) => c.total > 0)
      .sort((a, b) => b.total - a.total);
  })();

  const categoryColors: Record<string, string> = {
    "رواتب": "bg-primary/10 text-primary border-primary/20",
    "إيجار": "bg-accent/10 text-accent border-accent/20",
    "فواتير (كهرباء/ماء)": "bg-warning/10 text-warning border-warning/20",
    "صيانة": "bg-destructive/10 text-destructive border-destructive/20",
    "مواصلات": "bg-success/10 text-success border-success/20",
    "مستلزمات مكتبية": "bg-muted text-muted-foreground border-muted",
    "تسويق وإعلان": "bg-primary/10 text-primary border-primary/20",
    "أخرى": "bg-muted text-muted-foreground border-muted",
  };

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-rose-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-pink-400/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-400 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <Wallet size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-400 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">
                {t("المصروفات", "Expenses")}
              </h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">
                {t("تتبع وإدارة مصروفات العمل", "Track and manage business expenses")}
              </p>
            </div>
          </div>
        
        {canCreateExpenses && (
        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus size={20} />
              {t("إضافة مصروف", "Add Expense")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t("تسجيل مصروف جديد", "Register New Expense")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              <div>
                <Label>{t("الفئة", "Category")}</Label>
                <Select
                  value={newExpense.category}
                  onValueChange={(value) =>
                    setNewExpense({ ...newExpense, category: value })
                  }
                  disabled={isCategoriesLoading}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={
                        isCategoriesLoading
                          ? t("جاري تحميل الفئات...", "Loading categories...")
                          : t("اختر الفئة", "Select Category")
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.nameAr}>
                        {language === "ar" ? cat.nameAr : cat.nameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>{t("الوصف", "Description")}</Label>
                <Input 
                  value={newExpense.description}
                  onChange={(e) => setNewExpense({...newExpense, description: e.target.value})}
                  placeholder={t("وصف المصروف", "Expense description")}
                />
              </div>

              <div>
                <Label>{t("المبلغ", "Amount")} ({currency})</Label>
                <Input 
                  type="number"
                  min={0}
                  value={newExpense.amount}
                  onChange={(e) => setNewExpense({...newExpense, amount: clampNonNegative(e.target.value)})}
                  placeholder="0"
                />
              </div>

              <div>
                <Label>{t("ملاحظات (اختياري)", "Notes (optional)")}</Label>
                <Textarea 
                  value={newExpense.notes}
                  onChange={(e) => setNewExpense({...newExpense, notes: e.target.value})}
                  placeholder={t("أي ملاحظات إضافية...", "Any additional notes...")}
                />
              </div>

              <Button 
                onClick={handleAddExpense} 
                className="w-full"
                disabled={!newExpense.category || !newExpense.description || !newExpense.amount || createMutation.isPending}
              >
                {createMutation.isPending ? t("جاري الحفظ...", "Saving...") : t("تسجيل المصروف", "Register Expense")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        )}

        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t("تعديل المصروف", "Edit Expense")}</DialogTitle>
            </DialogHeader>
            {editingExpense && (
              <div className="space-y-4 mt-4">
                <div>
                  <Label>{t("الفئة", "Category")}</Label>
                  <Select
                    value={editingExpense.category}
                    onValueChange={(value) => setEditingExpense({ ...editingExpense, category: value })}
                    disabled={isCategoriesLoading}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("اختر الفئة", "Select Category")} />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((cat) => (
                        <SelectItem key={cat.id} value={cat.nameAr}>
                          {language === "ar" ? cat.nameAr : cat.nameEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>{t("الوصف", "Description")}</Label>
                  <Input
                    value={editingExpense.description}
                    onChange={(e) => setEditingExpense({ ...editingExpense, description: e.target.value })}
                  />
                </div>
                <div>
                  <Label>{t("المبلغ", "Amount")} ({currency})</Label>
                  <Input
                    type="number"
                    min={0}
                    value={editingExpense.amount}
                    onChange={(e) => setEditingExpense({ ...editingExpense, amount: parseFloat(clampNonNegative(e.target.value)) || 0 })}
                  />
                </div>
                <div>
                  <Label>{t("التاريخ", "Date")}</Label>
                  <Input
                    type="date"
                    value={editingExpense.date?.slice(0, 10) || ""}
                    onChange={(e) => setEditingExpense({ ...editingExpense, date: e.target.value })}
                  />
                </div>
                <div>
                  <Label>{t("ملاحظات (اختياري)", "Notes (optional)")}</Label>
                  <Textarea
                    value={editingExpense.notes || ""}
                    onChange={(e) => setEditingExpense({ ...editingExpense, notes: e.target.value })}
                  />
                </div>
                <Button
                  onClick={handleUpdateExpense}
                  className="w-full"
                  disabled={!editingExpense.category || !editingExpense.description || updateMutation.isPending}
                >
                  {updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : t("حفظ التغييرات", "Save Changes")}
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي المصروفات", "Total Expenses")}</p>
              <p className="text-2xl font-bold mt-1">{totalExpenses} {currency}</p>
            </div>
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive">
              <TrendingDown size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("مصروفات هذا الشهر", "This Month's Expenses")}</p>
              <p className="text-2xl font-bold mt-1">{thisMonthExpenses} {currency}</p>
            </div>
            <div className="p-3 rounded-xl bg-warning/10 text-warning">
              <Wallet size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("عدد العمليات", "Operations Count")}</p>
              <p className="text-2xl font-bold mt-1">{filteredExpenses.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <DollarSign size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Category Summary */}
      <div className="glass-card rounded-xl p-6">
        <h3 className="text-lg font-semibold mb-4">
          {t("توزيع المصروفات حسب الفئة", "Expense Distribution by Category")}
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {expensesByCategory.map((cat) => (
            <div key={cat.name} className="p-4 rounded-lg bg-muted/30 border border-border/50">
              <p className="text-sm text-muted-foreground">
                {cat.name}
              </p>
              <p className="text-xl font-bold mt-1">
                {cat.total} {currency}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("البحث في المصروفات...", "Search in expenses...")}
            className="pr-10"
          />
        </div>
        <Select value={selectedCategory} onValueChange={setSelectedCategory}>
          <SelectTrigger className="w-full md:w-48">
            <SelectValue placeholder={t("جميع الفئات", "All Categories")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem key="all" value="all">
              {t("جميع الفئات", "All Categories")}
            </SelectItem>
            {categories.map((cat) => (
              <SelectItem key={cat.id} value={cat.nameAr}>
                {language === "ar" ? cat.nameAr : cat.nameEn}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Expenses List */}
      <div className="space-y-4">
        {filteredExpenses.map((expense) => (
          <div key={expense.id} className="glass-card rounded-xl p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-destructive/10 flex items-center justify-center text-destructive">
                  <Wallet size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold">
                      {expense.description}
                    </h3>
                    <Badge variant="outline" className={categoryColors[expense.category] || categoryColors["أخرى"]}>
                      {expense.category}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                    <span className="flex items-center gap-1">
                      <Calendar size={14} />
                      {expense.date}
                    </span>
                    <span>{t("المسؤول", "Paid by")}: {expense.employeeName || "Admin"}</span>
                  </div>
                </div>
              </div>
              
              <div className="flex items-center justify-between gap-2 text-left">
                <p className="text-xl sm:text-2xl font-bold text-destructive">{expense.amount} {currency}</p>
                <div className="flex items-center gap-1">
                  {(canSeeAllExpenses || String(expense.employeeId) === String(user?.id)) && canEditExpenses && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-primary hover:text-primary/90 hover:bg-primary/10"
                      onClick={() => openEditDialog(expense)}
                      title={t("تعديل", "Edit")}
                    >
                      <Pencil size={18} />
                    </Button>
                  )}
                  {(canSeeAllExpenses || String(expense.employeeId) === String(user?.id)) && canDeleteExpenses && (
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="text-destructive hover:text-destructive/90 hover:bg-destructive/10"
                      onClick={() => handleDeleteExpense(expense.id)}
                      title={t("حذف", "Delete")}
                    >
                      <Trash2 size={18} />
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {expense.notes && (
              <div className="mt-4 p-3 rounded-lg bg-muted/20">
                <p className="text-sm text-muted-foreground">
                  {t("ملاحظات", "Notes")}: {expense.notes}
                </p>
              </div>
            )}
          </div>
        ))}
        </div>
      </div>
    </div>
  );
}
