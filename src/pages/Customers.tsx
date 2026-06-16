import { useState } from "react";
import { Plus, Search, Edit, Trash2, Users, FileText, FileDown } from "lucide-react";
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
import { getCustomers, createCustomer, updateCustomer, deleteCustomer, getCustomerStatement, type Customer, type CustomerStatement } from "@/api/customers";
import { exportExcelFile } from "@/lib/exportExcel";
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

  // Customer account statement (كشف حساب)
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);
  const [stmtDateFrom, setStmtDateFrom] = useState("");
  const [stmtDateTo, setStmtDateTo] = useState("");

  const {
    data: statement,
    isLoading: stmtLoading,
    isError: stmtError,
  } = useQuery<CustomerStatement>({
    queryKey: ["customer-statement", statementCustomer?.id, stmtDateFrom, stmtDateTo],
    queryFn: () =>
      getCustomerStatement(statementCustomer!.id, {
        dateFrom: stmtDateFrom || undefined,
        dateTo: stmtDateTo || undefined,
      }),
    enabled: !!statementCustomer,
  });

  const openStatement = (customer: Customer) => {
    setStmtDateFrom("");
    setStmtDateTo("");
    setStatementCustomer(customer);
  };

  const formatMoney = (n: number) =>
    `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const exportStatement = async () => {
    if (!statement || !statementCustomer) return;
    const rangeLabel =
      (statement.dateFrom || statement.dateTo)
        ? `${statement.dateFrom || "—"} → ${statement.dateTo || "—"}`
        : t("كل الفترة", "All time");
    const headerRows = [
      [t("كشف حساب العميل", "Customer Account Statement")],
      [t("العميل", "Customer"), statementCustomer.name],
      [t("الهاتف", "Phone"), statementCustomer.phone || "—"],
      [t("المحل", "Shop"), statementCustomer.shopName || "—"],
      [t("الفترة", "Period"), rangeLabel],
      [t("الرصيد الافتتاحي", "Opening Balance"), formatMoney(statement.openingBalance)],
      [],
      [
        t("التاريخ", "Date"),
        t("البيان", "Description"),
        t("مدين (عليه)", "Debit"),
        t("دائن (له)", "Credit"),
        t("الرصيد", "Balance"),
      ],
    ];
    const txnRows = statement.transactions.map((trx) => [
      trx.date ? new Date(trx.date).toLocaleDateString() : "—",
      trx.description,
      trx.debit ? formatMoney(trx.debit) : "",
      trx.credit ? formatMoney(trx.credit) : "",
      formatMoney(trx.balance),
    ]);
    const footerRows = [
      [],
      [t("الإجمالي", "Totals"), "", formatMoney(statement.totals.debit), formatMoney(statement.totals.credit), ""],
      [t("الرصيد الختامي (المستحق)", "Closing Balance (Due)"), "", "", "", formatMoney(statement.closingBalance)],
    ];
    await exportExcelFile(
      [
        {
          name: t("كشف حساب", "Statement"),
          rows: [...headerRows, ...txnRows, ...footerRows],
          columnWidth: 26,
        },
      ],
      `FLASHA_Statement_${statementCustomer.name}_${new Date().toISOString().split("T")[0]}.xlsx`
    );
    toast({ title: t("تم", "Success"), description: t("تم تصدير كشف الحساب بنجاح", "Statement exported successfully") });
  };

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

      <Dialog open={!!statementCustomer} onOpenChange={(open) => { if (!open) setStatementCustomer(null); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText size={20} />
              {t("كشف حساب", "Account Statement")} — {statementCustomer?.name}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <Label className="text-xs">{t("من تاريخ", "From date")}</Label>
                <Input type="date" value={stmtDateFrom} onChange={(e) => setStmtDateFrom(e.target.value)} />
              </div>
              <div className="flex-1">
                <Label className="text-xs">{t("إلى تاريخ", "To date")}</Label>
                <Input type="date" value={stmtDateTo} onChange={(e) => setStmtDateTo(e.target.value)} />
              </div>
              {(stmtDateFrom || stmtDateTo) && (
                <Button variant="ghost" size="sm" onClick={() => { setStmtDateFrom(""); setStmtDateTo(""); }}>
                  {t("إلغاء الفلتر", "Clear")}
                </Button>
              )}
              <Button
                onClick={exportStatement}
                className="gap-2"
                disabled={!statement || statement.transactions.length === 0}
              >
                <FileDown size={16} />
                {t("تصدير إكسيل", "Export Excel")}
              </Button>
            </div>

            {stmtLoading ? (
              <p className="text-center py-8 text-muted-foreground">{t("جاري التحميل...", "Loading...")}</p>
            ) : stmtError ? (
              <p className="text-center py-8 text-destructive">{t("تعذّر تحميل كشف الحساب", "Failed to load statement")}</p>
            ) : statement ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">{t("رصيد افتتاحي", "Opening")}</p>
                    <p className="font-bold">{formatMoney(statement.openingBalance)}</p>
                  </div>
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">{t("إجمالي مدين", "Total Debit")}</p>
                    <p className="font-bold text-destructive">{formatMoney(statement.totals.debit)}</p>
                  </div>
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">{t("إجمالي دائن", "Total Credit")}</p>
                    <p className="font-bold text-green-600">{formatMoney(statement.totals.credit)}</p>
                  </div>
                  <div className="rounded-lg border bg-primary/10 p-3">
                    <p className="text-xs text-muted-foreground">{t("الرصيد المستحق", "Balance Due")}</p>
                    <p className="font-bold text-primary">{formatMoney(statement.closingBalance)}</p>
                  </div>
                </div>

                <div className="rounded-lg border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("التاريخ", "Date")}</TableHead>
                        <TableHead>{t("البيان", "Description")}</TableHead>
                        <TableHead className="text-right">{t("مدين", "Debit")}</TableHead>
                        <TableHead className="text-right">{t("دائن", "Credit")}</TableHead>
                        <TableHead className="text-right">{t("الرصيد", "Balance")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {statement.transactions.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                            {t("لا توجد حركات في هذه الفترة", "No transactions in this period")}
                          </TableCell>
                        </TableRow>
                      ) : (
                        statement.transactions.map((trx, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="whitespace-nowrap">
                              {trx.date ? new Date(trx.date).toLocaleDateString() : "—"}
                            </TableCell>
                            <TableCell>{trx.description}</TableCell>
                            <TableCell className="text-right text-destructive">
                              {trx.debit ? formatMoney(trx.debit) : "—"}
                            </TableCell>
                            <TableCell className="text-right text-green-600">
                              {trx.credit ? formatMoney(trx.credit) : "—"}
                            </TableCell>
                            <TableCell className="text-right font-medium">{formatMoney(trx.balance)}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : null}
          </div>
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
              <TableHead className="w-32">{t("إجراء", "Actions")}</TableHead>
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
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-primary"
                      title={t("كشف حساب", "Account Statement")}
                      onClick={() => openStatement(customer)}
                    >
                      <FileText size={16} />
                    </Button>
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
              </TableRow>
            ))}
            {filteredCustomers.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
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
