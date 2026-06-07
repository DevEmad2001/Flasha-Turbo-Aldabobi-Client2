import { useState } from "react";
import { Plus, Search, Edit, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getCustomers, createCustomer, updateCustomer, deleteCustomer, type Customer } from "@/api/customers";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function Customers() {
  const { t } = useLanguage();
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreate = isAdmin || hasPermission('manage_customers') || hasPermission('create_customers');
  const canEdit = isAdmin || hasPermission('manage_customers') || hasPermission('edit_customers');
  const canDelete = isAdmin || hasPermission('manage_customers') || hasPermission('delete_customers');
  const canManage = canCreate || canEdit || canDelete;

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: getCustomers,
  });

  const createMutation = useMutation({
    mutationFn: createCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: "تمت العملية", description: "تمت إضافة العميل بنجاح" });
      setIsAddDialogOpen(false);
      setNewCustomer({ name: "", phone: "", shopName: "" });
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل إضافة العميل", variant: "destructive" });
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Customer> }) => updateCustomer(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast({ title: "تم التحديث", description: "تم تحديث بيانات العميل بنجاح" });
      setIsEditDialogOpen(false);
      setEditingCustomer(null);
    },
    onError: (error) => {
      console.error(error);
      toast({ title: "خطأ", description: error instanceof Error ? error.message : "فشل تحديث بيانات العميل", variant: "destructive" });
    }
  });

  const deleteMutation = useMutation({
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

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const [newCustomer, setNewCustomer] = useState({
    name: "",
    phone: "",
    shopName: "",
  });

  const filteredCustomers = customers.filter(c => {
    const q = searchQuery.toLowerCase();
    return c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.shopName || "").toLowerCase().includes(q);
  });

  const handleAdd = () => {
    if (createMutation.isPending) return;
    createMutation.mutate({
      name: newCustomer.name.trim(),
      phone: newCustomer.phone.trim(),
      shopName: newCustomer.shopName.trim() || undefined,
    });
  };

  const handleUpdate = () => {
    if (!editingCustomer || updateMutation.isPending) return;
    updateMutation.mutate({
      id: editingCustomer.id,
      data: {
        name: editingCustomer.name,
        phone: editingCustomer.phone,
        shopName: editingCustomer.shopName,
      }
    });
  };

  const openEditDialog = (customer: Customer) => {
    setEditingCustomer(customer);
    setIsEditDialogOpen(true);
  };

  const handleDelete = (id: string, name: string) => {
    if (confirm(t("هل أنت متأكد من حذف العميل", `Are you sure you want to delete "${name}"?`))) {
      deleteMutation.mutate(id);
    }
  };

  return (
    <PageWrapper
      title={t("العملاء", "Customers")}
      description={t("إدارة العملاء", "Manage customers")}
      icon={<Users size={28} />}
      actions={
        canCreate ? (
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus size={20} />
                {t("إضافة عميل", "Add Customer")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{t("إضافة عميل جديد", "Add New Customer")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 mt-4">
                <div>
                  <Label>{t("اسم العميل", "Customer Name")}</Label>
                  <Input
                    value={newCustomer.name}
                    onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})}
                    placeholder={t("أدخل اسم العميل", "Enter customer name")}
                  />
                </div>
                <div>
                  <Label>{t("رقم الهاتف", "Phone Number")}</Label>
                  <Input
                    value={newCustomer.phone}
                    onChange={(e) => setNewCustomer({...newCustomer, phone: e.target.value})}
                    placeholder="07xxxxxxxx"
                    dir="ltr"
                  />
                </div>
                <div>
                  <Label>{t("اسم المحل", "Shop Name")}</Label>
                  <Input
                    value={newCustomer.shopName}
                    onChange={(e) => setNewCustomer({...newCustomer, shopName: e.target.value})}
                    placeholder={t("أدخل اسم المحل", "Enter shop name")}
                  />
                </div>
                <Button
                  onClick={handleAdd}
                  className="w-full"
                  disabled={!newCustomer.name || !newCustomer.phone || createMutation.isPending}
                >
                  {createMutation.isPending ? t("جاري الإضافة...", "Adding...") : t("إضافة العميل", "Add Customer")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        ) : null
      }
    >
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("تعديل بيانات العميل", "Edit Customer Details")}</DialogTitle>
          </DialogHeader>
          {editingCustomer && (
            <div className="space-y-4 mt-4">
              <div>
                <Label>{t("اسم العميل", "Customer Name")}</Label>
                <Input
                  value={editingCustomer.name}
                  onChange={(e) => setEditingCustomer({...editingCustomer, name: e.target.value})}
                  placeholder={t("أدخل اسم العميل", "Enter customer name")}
                />
              </div>
              <div>
                <Label>{t("رقم الهاتف", "Phone Number")}</Label>
                <Input
                  value={editingCustomer.phone}
                  onChange={(e) => setEditingCustomer({...editingCustomer, phone: e.target.value})}
                  placeholder="07xxxxxxxx"
                  dir="ltr"
                />
              </div>
              <div>
                <Label>{t("اسم المحل", "Shop Name")}</Label>
                <Input
                  value={editingCustomer.shopName || ""}
                  onChange={(e) => setEditingCustomer({...editingCustomer, shopName: e.target.value})}
                  placeholder={t("أدخل اسم المحل", "Enter shop name")}
                />
              </div>
              <Button
                onClick={handleUpdate}
                className="w-full"
                disabled={!editingCustomer.name || !editingCustomer.phone || updateMutation.isPending}
              >
                {updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : t("حفظ التغييرات", "Save Changes")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <div className="relative max-w-md mb-6">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t("البحث عن عميل...", "Search for a customer...")}
          className="pr-10"
        />
      </div>

      <div className="rounded-lg border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>{t("اسم العميل", "Customer Name")}</TableHead>
              <TableHead>{t("رقم الهاتف", "Phone")}</TableHead>
              <TableHead>{t("اسم المحل", "Shop Name")}</TableHead>
              <TableHead>{t("إجمالي المشتريات", "Total Purchases")}</TableHead>
              <TableHead>{t("آخر شراء", "Last Purchase")}</TableHead>
              {canManage && <TableHead className="w-24">{t("إجراء", "Actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCustomers.map((customer, idx) => (
              <TableRow key={customer.id}>
                <TableCell className="text-muted-foreground">{idx + 1}</TableCell>
                <TableCell className="font-medium">{customer.name}</TableCell>
                <TableCell dir="ltr">{customer.phone}</TableCell>
                <TableCell>{customer.shopName || "—"}</TableCell>
                <TableCell>{customer.totalPurchases ?? 0}</TableCell>
                <TableCell>{customer.lastPurchaseDate || "—"}</TableCell>
                {canManage && (
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {canEdit && (
                        <Button variant="ghost" size="icon" onClick={() => openEditDialog(customer)}>
                          <Edit size={16} />
                        </Button>
                      )}
                      {canDelete && (
                        <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDelete(customer.id, customer.name)}>
                          <Trash2 size={16} />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {filteredCustomers.length === 0 && (
              <TableRow>
                <TableCell colSpan={canManage ? 7 : 6} className="text-center py-12 text-muted-foreground">
                  {t("لا يوجد عملاء", "No customers found")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </PageWrapper>
  );
}
