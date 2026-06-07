import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, SearchX, FileDown } from "lucide-react";
import * as XLSX from "xlsx";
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
  LostItem,
  StatusUpdatePayload,
} from "@/api/lostItems";
import { getProducts } from "@/api/products";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

const LostItemsPage = () => {
  const { t, isRTL } = useLanguage();
  const { toast } = useToast();
  const { hasPermission, user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = hasPermission("admin");

  const [searchTerm, setSearchTerm] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<LostItem | null>(null);
  const [formProductId, setFormProductId] = useState("");
  const [formProductName, setFormProductName] = useState("");
  const [formQuantity, setFormQuantity] = useState(1);
  const [formDateLost, setFormDateLost] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [statusConfirmItem, setStatusConfirmItem] = useState<LostItem | null>(null);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["lost-items"],
    queryFn: getLostItems,
    enabled: isAdmin,
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: getProducts,
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: (data: {
      productId: string;
      productName: string;
      quantity: number;
      dateLost: string;
      notes: string;
      createdBy: string;
    }) => createLostItem(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lost-items"] });
      toast({
        title: t("تم", "Success"),
        description: t("تم إضافة العنصر المفقود بنجاح", "Lost item added successfully"),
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
      const sb = data as Record<string, unknown>;
      if (sb.stockAdjusted) {
        toast({
          title: t("تمت إعادة المنتج", "Item Restocked"),
          description: t(
            "تمت إعادة المنتج إلى المستودع الرئيسي وتحديث الكمية بنجاح",
            "Item transferred to main warehouse and stock updated successfully"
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

  const resetForm = () => {
    setFormProductId("");
    setFormProductName("");
    setFormQuantity(1);
    setFormDateLost(new Date().toISOString().slice(0, 10));
    setFormNotes("");
  };

  const handleProductChange = (value: string) => {
    setFormProductId(value);
    const prod = products.find((p) => String(p.id) === value);
    setFormProductName(prod?.name || value);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProductId.trim() || !formProductName.trim()) return;
    createMutation.mutate({
      productId: formProductId,
      productName: formProductName,
      quantity: formQuantity,
      dateLost: formDateLost || new Date().toISOString().slice(0, 10),
      notes: formNotes,
      createdBy: user?.name || "",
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
      },
    });
  };

  const openEdit = (item: LostItem) => {
    setSelectedItem(item);
    setFormProductId(item.productId);
    setFormProductName(item.productName);
    setFormQuantity(item.quantity);
    setFormDateLost(item.dateLost?.slice(0, 10) || "");
    setFormNotes(item.notes || "");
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
      setStatusConfirmOpen(true);
      return;
    }

    // Reversal: changing from 'found' back to 'missing' → decrements stock
    if (currentStatus === "found") {
      const ok = window.confirm(
        t(
          `سيتم خصم الكمية (${item.quantity}) من المخزون. هل أنت متأكد؟`,
          `Quantity (${item.quantity}) will be deducted from stock. Are you sure?`
        )
      );
      if (!ok) return;
    }

    statusMutation.mutate({ id: item.id, status: newStatus });
  };

  const handleRestockFromModal = () => {
    if (!statusConfirmItem) return;
    statusMutation.mutate({
      id: statusConfirmItem.id,
      status: "found",
      action: "restock",
    });
    setStatusConfirmOpen(false);
    setStatusConfirmItem(null);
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

  const exportToExcel = () => {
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
      [t("كود المنتج", "Product ID")]: item.productId,
      [t("الكمية", "Quantity")]: item.quantity,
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
    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, t("العناصر المفقودة", "Lost Items"));
    const maxWidth = 30;
    const colWidths = Object.keys(exportData[0] || {}).map(() => ({ wch: maxWidth }));
    worksheet["!cols"] = colWidths;
    XLSX.writeFile(workbook, `FLASHA_LostItems_${new Date().toISOString().split("T")[0]}.xlsx`);
    toast({
      title: t("تم", "Success"),
      description: t("تم تصدير الملف بنجاح", "File exported successfully"),
    });
  };

  if (!isAdmin) {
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
      description={t("تسجيل ومتابعة العناصر المفقودة من المخزون", "Track and manage lost inventory items")}
      icon={<SearchX className="h-6 w-6 sm:h-7 sm:w-7" />}
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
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
            <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogTrigger asChild>
            <Button onClick={resetForm} className="shrink-0 w-full sm:w-auto">
              <Plus className={cn("h-4 w-4", isRTL ? "ml-2" : "mr-2")} />
              {t("إضافة عنصر مفقود", "Add Lost Item")}
            </Button>
          </DialogTrigger>
          <DialogContent dir={isRTL ? "rtl" : "ltr"} className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("عنصر مفقود جديد", "New Lost Item")}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreate}>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="add-product">{t("المنتج", "Product")}</Label>
                  <Select value={formProductId} onValueChange={handleProductChange} required>
                    <SelectTrigger id="add-product" dir={isRTL ? "rtl" : "ltr"}>
                      <SelectValue placeholder={t("اختر منتج...", "Select product...")} />
                    </SelectTrigger>
                    <SelectContent>
                      {products.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="add-product-name">{t("اسم المنتج", "Product Name")}</Label>
                  <Input
                    id="add-product-name"
                    value={formProductName}
                    onChange={(e) => setFormProductName(e.target.value)}
                    placeholder={t("اسم المنتج", "Product name")}
                    dir="auto"
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="add-quantity">{t("الكمية", "Quantity")}</Label>
                  <Input
                    id="add-quantity"
                    type="number"
                    min={1}
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(Number(e.target.value))}
                    required
                  />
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

      <div className="border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("المنتج", "Product")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("كود المنتج", "Product ID")}
              </TableHead>
              <TableHead className={isRTL ? "text-right" : "text-left"}>
                {t("الكمية", "Qty")}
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
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                  {t("جاري التحميل...", "Loading...")}
                </TableCell>
              </TableRow>
            ) : filteredItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                  {searchTerm
                    ? t("لا توجد نتائج للبحث", "No search results")
                    : t("لا توجد عناصر مفقودة", "No lost items found")}
                </TableCell>
              </TableRow>
            ) : (
              filteredItems.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.productName}</TableCell>
                  <TableCell>{item.productId}</TableCell>
                  <TableCell>{item.quantity}</TableCell>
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
                      disabled={statusMutation.isPending}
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
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEdit(item)}
                        title={t("تعديل", "Edit")}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive"
                        onClick={() => confirmDelete(item)}
                        title={t("حذف", "Delete")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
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
          </div>
          <div className="flex flex-col gap-3 pb-2">
            <Button
              onClick={handleRestockFromModal}
              className="h-12 text-base gap-2"
              disabled={statusMutation.isPending}
            >
              <span>{t("نقل إلى المستودع الرئيسي", "Transfer to Main Warehouse")}</span>
              <span className="text-xs opacity-70">
                ({t("ستتم إضافة الكمية للمخزون", "quantity will be added to stock")})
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
                <Label htmlFor="edit-product">{t("المنتج", "Product")}</Label>
                <Select value={formProductId} onValueChange={handleProductChange} required>
                  <SelectTrigger id="edit-product" dir={isRTL ? "rtl" : "ltr"}>
                    <SelectValue placeholder={t("اختر منتج...", "Select product...")} />
                  </SelectTrigger>
                  <SelectContent>
                    {products.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.name}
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
                  placeholder={t("اسم المنتج", "Product name")}
                  dir="auto"
                  required
                />
              </div>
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
