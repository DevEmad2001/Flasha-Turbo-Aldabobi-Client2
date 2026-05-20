import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Search, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Label } from "@/components/ui/label";
import PageWrapper from "@/components/PageWrapper";
import {
  getExpenseCategories,
  createExpenseCategory,
  deleteExpenseCategory,
  type ExpenseCategory,
} from "@/api/expenses";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";

export default function ExpenseCategories() {
  const [searchTerm, setSearchTerm] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");

  const { toast } = useToast();
  const { user, hasPermission } = useAuth();
  const { t } = useLanguage();
  const isAdmin = user?.role === "admin";
  const canCreateExpenseCategories = isAdmin || hasPermission("manage_expenses") || hasPermission("create_expenses");
  const canEditExpenseCategories = isAdmin || hasPermission("manage_expenses") || hasPermission("edit_expenses");
  const canDeleteExpenseCategories = isAdmin || hasPermission("manage_expenses") || hasPermission("delete_expenses");
  const canManageExpenses = canCreateExpenseCategories || canEditExpenseCategories || canDeleteExpenseCategories;
  const queryClient = useQueryClient();

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["expenseCategories"],
    queryFn: getExpenseCategories,
  });

  const createMutation = useMutation({
    mutationFn: (data: { nameAr: string; nameEn?: string }) =>
      createExpenseCategory({
        nameAr: data.nameAr,
        nameEn: data.nameEn || data.nameAr,
      } as Omit<ExpenseCategory, "id">),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenseCategories"] });
      toast({
        title: t("تمت العملية", "Success"),
        description: t(
          "تم إنشاء فئة المصروف بنجاح",
          "Expense category created successfully"
        ),
      });
      setIsAddOpen(false);
      setNameAr("");
      setNameEn("");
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
    mutationFn: deleteExpenseCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenseCategories"] });
      toast({
        title: t("تم الحذف", "Deleted"),
        description: t(
          "تم حذف فئة المصروف بنجاح",
          "Expense category deleted successfully"
        ),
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

  const filteredCategories = categories.filter((category) => {
    const ar = category.nameAr?.toLowerCase() || "";
    const en = category.nameEn?.toLowerCase() || "";
    const term = searchTerm.toLowerCase();
    return ar.includes(term) || en.includes(term);
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) return;
    createMutation.mutate({ nameAr, nameEn });
  };

  return (
    <PageWrapper title={t("فئات المصروفات", "Expense Categories")}>
      <div className="flex justify-between items-center mb-6 gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 h-4 w-4" />
          <Input
            placeholder={t("بحث في الفئات...", "Search categories...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        {canCreateExpenseCategories && (
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => {
                setNameAr("");
                setNameEn("");
              }}>
                <Plus className="mr-2 h-4 w-4" />
                {t("إضافة فئة", "Add Category")}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {t("إضافة فئة مصروف جديدة", "Add New Expense Category")}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate}>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="nameAr">
                      {t("الاسم (عربي)", "Name (Arabic)")}
                    </Label>
                    <Input
                      id="nameAr"
                      value={nameAr}
                      onChange={(e) => setNameAr(e.target.value)}
                      placeholder={t("أدخل الاسم بالعربية", "Enter Arabic name")}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="nameEn">
                      {t("الاسم (إنجليزي)", "Name (English)")}
                    </Label>
                    <Input
                      id="nameEn"
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder={t("أدخل الاسم بالإنجليزية", "Enter English name")}
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending
                      ? t("جاري الإنشاء...", "Creating...")
                      : t("إنشاء", "Create")}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="border rounded-lg">
        <div className="flex items-center gap-2 px-4 py-3 border-b bg-muted/40">
          <Tags className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">
            {t("إدارة فئات المصروفات", "Manage expense categories")}
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                {t("الاسم (عربي)", "Name (Arabic)")}
              </TableHead>
              <TableHead>
                {t("الاسم (إنجليزي)", "Name (English)")}
              </TableHead>
              {(canEditExpenseCategories || canDeleteExpenseCategories) && (
                <TableHead className="w-[100px]">
                  {t("إجراءات", "Actions")}
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={(canEditExpenseCategories || canDeleteExpenseCategories) ? 3 : 2} className="text-center py-8">
                  {t("جاري التحميل...", "Loading...")}
                </TableCell>
              </TableRow>
            ) : filteredCategories.length === 0 ? (
              <TableRow>
                <TableCell colSpan={(canEditExpenseCategories || canDeleteExpenseCategories) ? 3 : 2} className="text-center py-8">
                  {t("لا توجد فئات مسجلة", "No categories found")}
                </TableCell>
              </TableRow>
            ) : (
              filteredCategories.map((category, index) => {
                const rowKey =
                  (category.id && String(category.id)) ||
                  `${category.nameAr}-${category.nameEn}-${index}`;
                return (
                  <TableRow key={rowKey}>
                    <TableCell className="font-medium">
                      {category.nameAr}
                    </TableCell>
                    <TableCell>{category.nameEn}</TableCell>
                    {(canEditExpenseCategories || canDeleteExpenseCategories) && (
                      <TableCell>
                        {canDeleteExpenseCategories && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            if (
                              category.id &&
                              confirm(
                                t(
                                  "هل أنت متأكد من حذف هذه الفئة؟",
                                  "Are you sure you want to delete this category?"
                                )
                              )
                            ) {
                              deleteMutation.mutate(category.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </PageWrapper>
  );
}
