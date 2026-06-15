import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { 
  Banknote, 
  Plus, 
  Calendar,
  TrendingUp,
  TrendingDown,
  Wallet,
  Trash2,
  Edit
} from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getDailyCash, createCashEntry, deleteCashEntry, CashEntry } from "@/api/cash";

const DailyCash = () => {
  const { t } = useLanguage();
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canManageDailyCash = isAdmin || hasPermission('manage_daily_cash');
  const currency = t("د.أ", "JD");
  const today = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState(today);
  const queryClient = useQueryClient();
  
  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['cash', selectedDate],
    queryFn: () => getDailyCash(selectedDate),
  });

  const createMutation = useMutation({
    mutationFn: createCashEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash'] });
      toast({
        title: t("تم بنجاح", "Success"),
        description: formData.type === "income" ? t("تم إضافة الإيراد", "Income added") : t("تم إضافة المصروف", "Expense added")
      });
      setFormData({
        type: "income",
        amount: "",
        description: "",
        category: "",
        date: new Date().toISOString().split('T')[0]
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء إضافة العملية", "Error adding transaction"),
        variant: "destructive"
      });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteCashEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cash'] });
      toast({
        title: t("تم بنجاح", "Success"),
        description: t("تم حذف العملية", "Transaction deleted")
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء حذف العملية", "Error deleting transaction"),
        variant: "destructive"
      });
    }
  });

  const [formData, setFormData] = useState({
    type: "income" as "income" | "expense",
    amount: "",
    description: "",
    category: "",
    date: new Date().toISOString().split('T')[0]
  });

  const myEntries = canManageDailyCash ? entries : entries.filter(e => String(e.employeeId) === String(user?.id));
  const totalIncome = myEntries.filter(e => e.type === "income").reduce((sum, e) => sum + e.amount, 0);
  const totalExpense = myEntries.filter(e => e.type === "expense").reduce((sum, e) => sum + e.amount, 0);
  const balance = totalIncome - totalExpense;

  const clampNonNegative = (val: string): string => {
    if (val === '' || val === '-') return val;
    const num = parseFloat(val);
    if (!isNaN(num) && num < 0) return '0';
    return val;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    
    const amt = parseFloat(formData.amount) || 0;
    if (amt < 0) {
      toast({ title: t("خطأ", "Error"), description: t("لا يمكن إدخال قيم سالبة", "Negative values are not allowed"), variant: "destructive" });
      return;
    }
    if (!formData.amount || !formData.description) {
      toast({
        title: t("خطأ", "Error"),
        description: t("يرجى ملء جميع الحقول المطلوبة", "Please fill in all required fields"),
        variant: "destructive"
      });
      return;
    }

    createMutation.mutate({
      date: formData.date,
      type: formData.type,
      amount: parseFloat(formData.amount),
      description: formData.description,
      category: formData.category || (formData.type === "income" ? "مبيعات" : "مصروفات"),
      employeeId: user?.id || null,
      employeeName: user?.name || user?.username || null,
    });
  };

  const handleDelete = (id: string) => {
    if (confirm(t("هل أنت متأكد من حذف هذه العملية؟", "Are you sure you want to delete this transaction?"))) {
      deleteMutation.mutate(id);
    }
  };

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-0 right-0 w-96 h-96 bg-primary/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-accent/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>

      <div className="space-y-8 animate-fade-in">
        {/* Header */}
        <div className="flex items-center gap-4">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-primary to-accent shadow-lg relative group">
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            <Wallet size={28} className="text-white relative z-10" />
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-primary to-accent opacity-30 blur-lg -z-10" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">
              {t("الصندوق اليومي", "Daily Cash")}
            </h1>
            <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">
              {t("إدارة حركة النقد والمصروفات اليومية", "Manage daily cash flow and expenses")}
            </p>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card className="border-none shadow-lg bg-gradient-to-br from-success/10 to-transparent">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {t("إجمالي الإيرادات", "Total Income")}
              </CardTitle>
              <TrendingUp className="text-success h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-success">{totalIncome.toLocaleString()} {currency}</div>
            </CardContent>
          </Card>
          <Card className="border-none shadow-lg bg-gradient-to-br from-destructive/10 to-transparent">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {t("إجمالي المصروفات", "Total Expenses")}
              </CardTitle>
              <TrendingDown className="text-destructive h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-destructive">{totalExpense.toLocaleString()} {currency}</div>
            </CardContent>
          </Card>
          <Card className="border-none shadow-lg bg-gradient-to-br from-primary/10 to-transparent">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {t("صافي الرصيد", "Net Balance")}
              </CardTitle>
              <Banknote className="text-primary h-4 w-4" />
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${balance >= 0 ? 'text-primary' : 'text-destructive'}`}>
                {balance.toLocaleString()} {currency}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Add New Entry Form */}
          <div className="lg:col-span-1">
            <Card className="border-none shadow-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plus className="h-5 w-5" />
                  {t("إضافة عملية جديدة", "Add New Transaction")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label>{t("نوع العملية", "Transaction Type")}</Label>
                    <div className="grid grid-cols-2 gap-4">
                      <Button
                        type="button"
                        variant={formData.type === "income" ? "default" : "outline"}
                        className={formData.type === "income" ? "bg-success hover:bg-success/90" : ""}
                        onClick={() => setFormData({ ...formData, type: "income" })}
                      >
                        {t("إيراد", "Income")}
                      </Button>
                      <Button
                        type="button"
                        variant={formData.type === "expense" ? "default" : "outline"}
                        className={formData.type === "expense" ? "bg-destructive hover:bg-destructive/90" : ""}
                        onClick={() => setFormData({ ...formData, type: "expense" })}
                      >
                        {t("مصروف", "Expense")}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>{t("المبلغ", "Amount")}</Label>
                    <div className="relative">
                      <Input
                        type="number"
                        min={0}
                        placeholder="0.00"
                        value={formData.amount}
                        onChange={(e) => setFormData({ ...formData, amount: clampNonNegative(e.target.value) })}
                        className="pl-12"
                      />
                      <span className="absolute left-3 top-2.5 text-muted-foreground font-medium text-sm">
                        {currency}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>{t("الوصف", "Description")}</Label>
                    <Input
                      placeholder={t("وصف العملية...", "Transaction description...")}
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>{t("التصنيف", "Category")}</Label>
                    <Input
                      placeholder={t("مثال: مبيعات، كهرباء...", "Ex: Sales, Electricity...")}
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>{t("التاريخ", "Date")}</Label>
                    <div className="relative">
                      <Input
                        type="date"
                        value={formData.date}
                        onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      />
                    </div>
                  </div>

                  <Button type="submit" className="w-full" disabled={createMutation.isPending}>
                    {createMutation.isPending ? t("جاري الإضافة...", "Adding...") : t("إضافة العملية", "Add Transaction")}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Transactions List */}
          <div className="lg:col-span-2">
            <Card className="border-none shadow-lg h-full">
              <CardHeader>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <CardTitle className="flex items-center gap-2">
                    <Calendar className="h-5 w-5" />
                    {t("سجل العمليات", "Transactions History")}
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <Input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-auto"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedDate(today)}
                    >
                      {t("اليوم", "Today")}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("التاريخ", "Date")}</TableHead>
                        <TableHead>{t("الوصف", "Description")}</TableHead>
                        <TableHead>{t("التصنيف", "Category")}</TableHead>
                        <TableHead>{t("الموظف", "Employee")}</TableHead>
                        <TableHead>{t("المبلغ", "Amount")}</TableHead>
                        <TableHead className="text-left">{t("إجراءات", "Actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {myEntries.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                            {canManageDailyCash 
                              ? t("لا توجد عمليات مسجلة", "No transactions recorded")
                              : t("لم تنشئ أي عمليات بعد - أنشئ عملية جديدة لرؤيتها هنا", "You haven't created any transactions yet - create one to see it here")}
                          </TableCell>
                        </TableRow>
                      ) : (
                        myEntries.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell>{entry.date}</TableCell>
                            <TableCell className="font-medium">{entry.description}</TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="font-normal">
                                {entry.category}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {entry.employeeName || "-"}
                            </TableCell>
                            <TableCell>
                              <Badge 
                                variant={entry.type === "income" ? "default" : "destructive"}
                                className={entry.type === "income" ? "bg-success hover:bg-success/90" : ""}
                              >
                                {entry.type === "income" ? "+" : "-"} {entry.amount.toLocaleString()} {currency}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-left">
                              {(canManageDailyCash || String(entry.employeeId) === String(user?.id)) ? (
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-8 w-8 text-destructive hover:text-destructive/90"
                                  onClick={() => handleDelete(entry.id)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              ) : null}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DailyCash;
