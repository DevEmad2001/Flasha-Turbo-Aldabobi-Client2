import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, Edit, Trash2, Users, FileText, FileDown, Printer, Eye, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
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
import { getSale, type Sale } from "@/api/sales";
import { exportExcelFile } from "@/lib/exportExcel";
import { printApiSaleInvoice, printCustomerStatement } from "@/lib/printSaleInvoice";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function Customers() {
  const { t, language } = useLanguage();
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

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
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(null);
  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);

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

  const payMethodLabel = (method?: string | null) => {
    const m = String(method || "").toLowerCase();
    if (m === "cash") return t("كاش", "Cash");
    if (m === "card") return t("فيزا", "Card");
    if (m === "wallet") return t("محفظة", "Wallet");
    if (m === "credit") return t("ذمة", "Credit");
    if (m === "split") return t("مقسّم", "Split");
    return method || "—";
  };

  const printStatement = () => {
    if (!statement || !statementCustomer) return;
    printCustomerStatement({
      customer: {
        name: statementCustomer.name,
        phone: statementCustomer.phone,
        shopName: statementCustomer.shopName,
      },
      dateFrom: statement.dateFrom,
      dateTo: statement.dateTo,
      openingBalance: statement.openingBalance,
      closingBalance: statement.closingBalance,
      totals: statement.totals,
      transactions: statement.transactions,
    });
  };

  const openInvoice = async (invoiceId: string) => {
    if (!invoiceId) return;
    setViewingInvoiceId(invoiceId);
    setInvoiceLoading(true);
    setViewingSale(null);
    try {
      const sale = await getSale(invoiceId);
      if (!sale) {
        toast({ title: t("خطأ", "Error"), description: t("لم يتم العثور على الفاتورة", "Invoice not found"), variant: "destructive" });
        setViewingInvoiceId(null);
        return;
      }
      setViewingSale(sale);
    } catch (error) {
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("تعذّر تحميل الفاتورة", "Failed to load invoice"),
        variant: "destructive",
      });
      setViewingInvoiceId(null);
    } finally {
      setInvoiceLoading(false);
    }
  };

  const printViewingInvoice = () => {
    if (!viewingSale) return;
    printApiSaleInvoice(viewingSale as unknown as Record<string, unknown>, {
      employeeName: viewingSale.employeeName,
      paymentTypeLabel: payMethodLabel(viewingSale.paymentMethod),
      language: language === "en" ? "en" : "ar",
    });
  };

  const statementInvoiceIds = statement?.transactions
    .filter((trx) => trx.type === "invoice" && trx.invoiceId)
    .map((trx) => trx.invoiceId) ?? [];
  const uniqueInvoiceIds = [...new Set(statementInvoiceIds)];
  const currentInvoiceIndex = viewingInvoiceId ? uniqueInvoiceIds.indexOf(viewingInvoiceId) : -1;

  const browseInvoice = (direction: -1 | 1) => {
    if (currentInvoiceIndex < 0 || uniqueInvoiceIds.length === 0) return;
    const next = currentInvoiceIndex + direction;
    if (next < 0 || next >= uniqueInvoiceIds.length) return;
    void openInvoice(uniqueInvoiceIds[next]);
  };

  const openInvoiceInSales = (invoiceId: string) => {
    if (!invoiceId) return;
    setStatementCustomer(null);
    navigate(`/sales?saleId=${encodeURIComponent(invoiceId)}`);
  };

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
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-3xl lg:max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-start">
              <FileText size={20} className="shrink-0" />
              <span className="truncate">{t("كشف حساب", "Account Statement")} — {statementCustomer?.name}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3">
              <div className="flex-1 min-w-[140px]">
                <Label className="text-xs">{t("من تاريخ", "From date")}</Label>
                <Input type="date" value={stmtDateFrom} onChange={(e) => setStmtDateFrom(e.target.value)} />
              </div>
              <div className="flex-1 min-w-[140px]">
                <Label className="text-xs">{t("إلى تاريخ", "To date")}</Label>
                <Input type="date" value={stmtDateTo} onChange={(e) => setStmtDateTo(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
              {(stmtDateFrom || stmtDateTo) && (
                <Button variant="ghost" size="sm" onClick={() => { setStmtDateFrom(""); setStmtDateTo(""); }}>
                  {t("إلغاء الفلتر", "Clear")}
                </Button>
              )}
              <Button
                onClick={exportStatement}
                variant="outline"
                size="sm"
                className="gap-2"
                disabled={!statement || statement.transactions.length === 0}
              >
                <FileDown size={16} />
                {t("تصدير إكسيل", "Export Excel")}
              </Button>
              <Button
                onClick={printStatement}
                size="sm"
                className="gap-2"
                disabled={!statement}
              >
                <Printer size={16} />
                {t("طباعة كشف", "Print Statement")}
              </Button>
              </div>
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

                <div className="rounded-lg border overflow-x-auto hidden md:block">
                  <Table className="min-w-[640px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("التاريخ", "Date")}</TableHead>
                        <TableHead>{t("البيان", "Description")}</TableHead>
                        <TableHead>{t("الفاتورة", "Invoice")}</TableHead>
                        <TableHead className="text-right">{t("مدين", "Debit")}</TableHead>
                        <TableHead className="text-right">{t("دائن", "Credit")}</TableHead>
                        <TableHead className="text-right">{t("الرصيد", "Balance")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {statement.transactions.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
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
                            <TableCell>
                              {trx.invoiceId ? (
                                <div className="flex flex-wrap items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    className="h-auto p-0 text-primary"
                                    onClick={() => void openInvoice(trx.invoiceId)}
                                  >
                                    #{trx.invoiceId}
                                  </Button>
                                  {trx.type === "invoice" && trx.debit > 0 && (
                                    <span className="text-xs text-muted-foreground">
                                      ({formatMoney(trx.debit)})
                                    </span>
                                  )}
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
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

                <div className="md:hidden space-y-3">
                  {statement.transactions.length === 0 ? (
                    <p className="text-center py-8 text-muted-foreground text-sm">
                      {t("لا توجد حركات في هذه الفترة", "No transactions in this period")}
                    </p>
                  ) : (
                    statement.transactions.map((trx, idx) => (
                      <div key={idx} className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs text-muted-foreground">{t("التاريخ", "Date")}</p>
                            <p className="font-medium text-sm">
                              {trx.date ? new Date(trx.date).toLocaleDateString() : "—"}
                            </p>
                          </div>
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            {trx.type === "invoice" ? t("فاتورة", "Invoice") : t("دفعة", "Payment")}
                          </Badge>
                        </div>

                        <div>
                          <p className="text-xs text-muted-foreground">{t("البيان", "Description")}</p>
                          <p className="text-sm">{trx.description}</p>
                        </div>

                        {trx.invoiceId && (
                          <div className="rounded-lg bg-muted/40 p-3 space-y-2">
                            <div className="grid grid-cols-2 gap-2 text-sm">
                              <div>
                                <p className="text-[10px] text-muted-foreground">{t("رقم الفاتورة", "Invoice #")}</p>
                                <p className="font-mono font-semibold">#{trx.invoiceId}</p>
                              </div>
                              <div>
                                <p className="text-[10px] text-muted-foreground">{t("تاريخ الفاتورة", "Invoice date")}</p>
                                <p>{trx.date ? new Date(trx.date).toLocaleDateString() : "—"}</p>
                              </div>
                              {trx.type === "invoice" && trx.debit > 0 && (
                                <div className="col-span-2">
                                  <p className="text-[10px] text-muted-foreground">{t("قيمة الفاتورة", "Invoice amount")}</p>
                                  <p className="font-bold text-destructive">{formatMoney(trx.debit)}</p>
                                </div>
                              )}
                              {trx.paymentMethod && (
                                <div className="col-span-2">
                                  <p className="text-[10px] text-muted-foreground">{t("طريقة الدفع", "Payment")}</p>
                                  <p>{payMethodLabel(trx.paymentMethod)}</p>
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="gap-1 h-8 text-xs"
                                onClick={() => void openInvoice(trx.invoiceId)}
                              >
                                <Eye size={14} />
                                {t("عرض التفاصيل", "View details")}
                              </Button>
                              {trx.type === "invoice" && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="gap-1 h-8 text-xs"
                                  onClick={() => openInvoiceInSales(trx.invoiceId)}
                                >
                                  <ExternalLink size={14} />
                                  {t("فتح في المبيعات", "Open in Sales")}
                                </Button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/40 text-center text-xs">
                          <div>
                            <p className="text-muted-foreground">{t("مدين", "Debit")}</p>
                            <p className="font-semibold text-destructive">{trx.debit ? formatMoney(trx.debit) : "—"}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">{t("دائن", "Credit")}</p>
                            <p className="font-semibold text-green-600">{trx.credit ? formatMoney(trx.credit) : "—"}</p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">{t("الرصيد", "Balance")}</p>
                            <p className="font-semibold">{formatMoney(trx.balance)}</p>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!viewingInvoiceId}
        onOpenChange={(open) => {
          if (!open) {
            setViewingInvoiceId(null);
            setViewingSale(null);
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2">
              <span>{t("فاتورة", "Invoice")} #{viewingInvoiceId}</span>
              {uniqueInvoiceIds.length > 1 && currentInvoiceIndex >= 0 && (
                <span className="text-xs text-muted-foreground font-normal">
                  {currentInvoiceIndex + 1} / {uniqueInvoiceIds.length}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>

          {invoiceLoading ? (
            <p className="text-center py-8 text-muted-foreground">{t("جاري التحميل...", "Loading...")}</p>
          ) : viewingSale ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">{t("التاريخ", "Date")}</p>
                  <p className="font-medium">{viewingSale.createdAt?.slice(0, 10) || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("طريقة الدفع", "Payment")}</p>
                  <p className="font-medium">{payMethodLabel(viewingSale.paymentMethod)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("الإجمالي", "Total")}</p>
                  <p className="font-medium">{formatMoney(Number(viewingSale.final_total ?? viewingSale.total) || 0)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{t("المتبقي", "Remaining")}</p>
                  <p className="font-medium">{formatMoney(Number(viewingSale.remainingAmount) || 0)}</p>
                </div>
              </div>

              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("المنتج", "Product")}</TableHead>
                      <TableHead className="text-center">{t("الكمية", "Qty")}</TableHead>
                      <TableHead className="text-right">{t("السعر", "Price")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(viewingSale.products || []).map((p, i) => (
                      <TableRow key={i}>
                        <TableCell>{p.productName}</TableCell>
                        <TableCell className="text-center">{p.quantity}</TableCell>
                        <TableCell className="text-right">{formatMoney(Number(p.price) || 0)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap gap-2">
                {uniqueInvoiceIds.length > 1 && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1"
                      disabled={currentInvoiceIndex <= 0}
                      onClick={() => browseInvoice(-1)}
                    >
                      <ChevronRight size={16} />
                      {t("السابقة", "Previous")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1"
                      disabled={currentInvoiceIndex < 0 || currentInvoiceIndex >= uniqueInvoiceIds.length - 1}
                      onClick={() => browseInvoice(1)}
                    >
                      {t("التالية", "Next")}
                      <ChevronLeft size={16} />
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  className="gap-2"
                  onClick={() => viewingInvoiceId && openInvoiceInSales(viewingInvoiceId)}
                >
                  <ExternalLink size={16} />
                  {t("فتح في المبيعات", "Open in Sales")}
                </Button>
                <Button type="button" className="gap-2 ms-auto" onClick={printViewingInvoice}>
                  <Printer size={16} />
                  {t("طباعة الفاتورة", "Print Invoice")}
                </Button>
              </div>
            </div>
          ) : null}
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

      <div className="rounded-lg border border-border overflow-hidden hidden md:block">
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

      <div className="md:hidden space-y-3">
        {filteredCustomers.length === 0 ? (
          <p className="text-center py-12 text-muted-foreground">{t("لا يوجد عملاء", "No customers found")}</p>
        ) : (
          filteredCustomers.map((customer, idx) => (
            <div key={customer.id} className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">#{idx + 1}</p>
                  <p className="font-semibold text-base">{customer.name}</p>
                  {customer.shopName && (
                    <p className="text-sm text-muted-foreground">{customer.shopName}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-primary"
                    title={t("كشف حساب", "Account Statement")}
                    onClick={() => openStatement(customer)}
                  >
                    <FileText size={16} />
                  </Button>
                  {canEdit && (
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditDialog(customer)}>
                      <Edit size={16} />
                    </Button>
                  )}
                  {canDelete && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => handleDelete(customer.id, customer.name)}>
                      <Trash2 size={16} />
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-[10px] text-muted-foreground">{t("رقم الهاتف", "Phone")}</p>
                  <p dir="ltr">{customer.phone}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">{t("إجمالي المشتريات", "Total Purchases")}</p>
                  <p className="font-medium">{customer.totalPurchases ?? 0}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] text-muted-foreground">{t("آخر شراء", "Last Purchase")}</p>
                  <p>{customer.lastPurchaseDate || "—"}</p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </PageWrapper>
  );
}
