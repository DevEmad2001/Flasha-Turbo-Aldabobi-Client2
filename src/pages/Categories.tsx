import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, Tags } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import { getCategories, createCategory, updateCategory, deleteCategory, Category } from "@/api/categories";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

export default function Categories() {
  const { t, isRTL } = useLanguage();
  const [searchTerm, setSearchTerm] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");

  const { toast } = useToast();
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === "admin";
  const canCreateCategories =
    isAdmin || hasPermission("manage_products") || hasPermission("manage_categories") || hasPermission("create_categories");
  const canEditCategories =
    isAdmin || hasPermission("manage_products") || hasPermission("manage_categories") || hasPermission("edit_categories");
  const canDeleteCategories =
    isAdmin || hasPermission("manage_products") || hasPermission("manage_categories") || hasPermission("delete_categories");
  const queryClient = useQueryClient();

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
  });

  const createMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم إنشاء الفئة بنجاح", "Category created successfully"),
      });
      setIsAddOpen(false);
      setNewCategoryName("");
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
    mutationFn: (data: { id: string; name: string }) => updateCategory(data.id, { name: data.name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم تحديث الفئة بنجاح", "Category updated successfully"),
      });
      setIsEditOpen(false);
      setSelectedCategory(null);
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
    mutationFn: deleteCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم حذف الفئة بنجاح", "Category deleted successfully"),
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

  const filteredCategories = categories.filter((category) =>
    category.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    createMutation.mutate({ name: newCategoryName });
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCategory || !newCategoryName.trim()) return;
    updateMutation.mutate({ id: selectedCategory.id, name: newCategoryName });
  };

  const openEdit = (category: Category) => {
    setSelectedCategory(category);
    setNewCategoryName(category.name);
    setIsEditOpen(true);
  };

  const confirmDelete = (category: Category) => {
    const ok = window.confirm(
      t(`هل أنت متأكد من حذف الفئة «${category.name}»؟`, `Delete category «${category.name}»?`)
    );
    if (ok) deleteMutation.mutate(category.id);
  };

  return (
    <PageWrapper
      title={t("إدارة الفئات", "Categories")}
      description={t("تصنيف المنتجات ضمن فئات", "Organize products into categories")}
      icon={<Tags className="h-6 w-6 sm:h-7 sm:w-7" />}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center mb-6">
        <div className={cn("relative flex-1 max-w-sm w-full", isRTL && "max-w-full sm:max-w-sm")}>
          <Search
            className={cn(
              "absolute top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 pointer-events-none",
              isRTL ? "right-3" : "left-3"
            )}
          />
          <Input
            placeholder={t("بحث في الفئات...", "Search categories...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={cn(isRTL ? "pr-10" : "pl-10")}
            dir="auto"
          />
        </div>
        {canCreateCategories && (
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => setNewCategoryName("")} className="shrink-0 w-full sm:w-auto">
                <Plus className={cn("h-4 w-4", isRTL ? "ml-2" : "mr-2")} />
                {t("إضافة فئة", "Add category")}
              </Button>
            </DialogTrigger>
            <DialogContent dir={isRTL ? "rtl" : "ltr"}>
              <DialogHeader>
                <DialogTitle>{t("فئة جديدة", "New category")}</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate}>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="name">{t("الاسم", "Name")}</Label>
                    <Input
                      id="name"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder={t("اسم الفئة", "Category name")}
                      dir="auto"
                    />
                  </div>
                </div>
                <DialogFooter className={cn(!isRTL && "sm:justify-end")}>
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

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("الاسم", "Name")}
              </TableHead>
              {(canEditCategories || canDeleteCategories) && (
                <TableHead className={cn("w-[100px]", isRTL ? "text-right" : "text-left")}>
                  {t("إجراءات", "Actions")}
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={2} className="text-center py-8 text-muted-foreground">
                  {t("جاري التحميل...", "Loading...")}
                </TableCell>
              </TableRow>
            ) : filteredCategories.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2} className="text-center py-8 text-muted-foreground">
                  {t("لا توجد فئات", "No categories found")}
                </TableCell>
              </TableRow>
            ) : (
              filteredCategories.map((category) => (
                <TableRow key={category.id}>
                  <TableCell className="font-medium">{category.name}</TableCell>
                  {(canEditCategories || canDeleteCategories) && (
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {canEditCategories && (
                          <Button variant="ghost" size="icon" onClick={() => openEdit(category)} title={t("تعديل", "Edit")}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canDeleteCategories && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            onClick={() => confirmDelete(category)}
                            title={t("حذف", "Delete")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent dir={isRTL ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle>{t("تعديل الفئة", "Edit category")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdate}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="edit-name">{t("الاسم", "Name")}</Label>
                <Input
                  id="edit-name"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder={t("اسم الفئة", "Category name")}
                  dir="auto"
                />
              </div>
            </div>
            <DialogFooter className={cn(!isRTL && "sm:justify-end")}>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : t("حفظ", "Save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageWrapper>
  );
}
