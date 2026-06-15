import { useState, useRef } from "react";
import { Plus, Search, ShoppingBag, FileText, Upload, Calendar, DollarSign, X, Users, Trash2, Edit, ShieldAlert, Eye, Download, CheckCircle, XCircle, Clock } from "lucide-react";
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
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getExternalPurchases, createExternalPurchase, updateExternalPurchase, deleteExternalPurchase, ExternalPurchase as APIExternalPurchase, isExternalPurchaseAwaitingApproval } from "@/api/externalPurchases";
import { getEmployees, Employee } from "@/api/employees";
import { getSuppliers, createSupplier, updateSupplier, deleteSupplier, Supplier } from "@/api/suppliers";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MAX_IMAGE_UPLOAD_MB } from "@/api/uploadErrors";

// Use the interface from API or redefine if needed to match UI state
interface Purchase extends APIExternalPurchase {
  invoiceFile?: { name: string; url: string };
}

const MAX_UPLOAD_SIZE_MB = MAX_IMAGE_UPLOAD_MB;
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;

export default function ExternalPurchase() {
  const { user, hasPermission } = useAuth();
  const canView = hasPermission('view_external_purchase') || hasPermission('view_employee_warehouses');
  const { t } = useLanguage();
  const currency = t("د.أ", "JD");
  const isAdmin = user?.role === 'admin' || user?.role === 'مدير النظام';
  const canCreatePurchases = isAdmin || hasPermission('manage_external_purchase') || hasPermission('create_external_purchase');
  const canEditPurchases = isAdmin || hasPermission('manage_external_purchase') || hasPermission('edit_external_purchase');
  const canDeletePurchases = isAdmin || hasPermission('manage_external_purchase') || hasPermission('delete_external_purchase');
  const canManageSuppliers =
    isAdmin ||
    hasPermission('manage_external_purchase') ||
    hasPermission('create_external_purchase') ||
    hasPermission('edit_external_purchase') ||
    hasPermission('delete_external_purchase');
  const canManagePurchases = canEditPurchases;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rejectPurchase, setRejectPurchase] = useState<Purchase | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  // حماية ضد النقر المزدوج: ref متزامن + state للواجهة، يبقى مفعّلاً خلال
  // تحويل الفاتورة إلى base64 والـ mutate حتى تنتهي (نجاحاً أو فشلاً).
  const submittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();
  
  const { data: purchases = [], isLoading } = useQuery({
    queryKey: ['externalPurchases', isAdmin ? 'all' : user?.id],
    queryFn: () => getExternalPurchases(isAdmin ? undefined : (user?.id || undefined)),
    enabled: canView,
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: getSuppliers,
    enabled: canView,
  });
  const { data: employees = [] } = useQuery({
    queryKey: ['employees'],
    queryFn: getEmployees,
    enabled: canView && isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: createExternalPurchase,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['externalPurchases'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      setIsAddDialogOpen(false);
      setNewPurchase({
        productName: "",
        quantity: "",
        totalCost: "",
        supplier: "",
        invoiceNumber: "",
        notes: "",
        employeeId: "",
        sellPrice: "",
        minSellPrice: "",
      });
      setInvoiceFile(null);
      toast.success(
        isAdmin
          ? t("تم تسجيل عملية الشراء بنجاح", "Purchase registered successfully")
          : t("تم إرسال طلب الشراء — بانتظار موافقة الإدارة", "Purchase request submitted — awaiting admin approval")
      );
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء تسجيل عملية الشراء", "Error registering purchase"));
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<APIExternalPurchase> }) => 
      updateExternalPurchase(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['externalPurchases'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      setIsAddDialogOpen(false);
      setEditingPurchase(null);
      toast.success(t("تم تحديث عملية الشراء بنجاح", "Purchase updated successfully"));
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث عملية الشراء", "Error updating purchase"));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteExternalPurchase,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['externalPurchases'] });
      queryClient.invalidateQueries({ queryKey: ['employeeWarehouses'] });
      toast.success(t("تم حذف عملية الشراء بنجاح", "Purchase deleted successfully"));
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء حذف عملية الشراء", "Error deleting purchase"));
    }
  });

  // Supplier Mutations
  const createSupplierMutation = useMutation({
    mutationFn: createSupplier,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      toast.success(t("تم إضافة المورد بنجاح", "Supplier added successfully"));
      setNewSupplier({ name: "", phone: "", email: "", address: "", notes: "" });
      setIsAddSupplierOpen(false); // Close add mode if inside list
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء إضافة المورد", "Error adding supplier"));
    }
  });

  const deleteSupplierMutation = useMutation({
    mutationFn: deleteSupplier,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      toast.success(t("تم حذف المورد بنجاح", "Supplier deleted successfully"));
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء حذف المورد", "Error deleting supplier"));
    }
  });

  const updateSupplierMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Supplier> }) => updateSupplier(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      toast.success(t("تم تحديث المورد بنجاح", "Supplier updated successfully"));
      setEditingSupplier(null);
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث المورد", "Error updating supplier"));
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isSuppliersDialogOpen, setIsSuppliersDialogOpen] = useState(false);
  const [isAddSupplierOpen, setIsAddSupplierOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [detailsPurchase, setDetailsPurchase] = useState<Purchase | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<{ name: string; url: string; file?: File } | null>(null);
  
  const [newPurchase, setNewPurchase] = useState({
    productName: "",
    quantity: "",
    totalCost: "",
    supplier: "",
    invoiceNumber: "",
    notes: "",
    employeeId: "",
    sellPrice: "",
    minSellPrice: "",
  });

  const [newSupplier, setNewSupplier] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    notes: ""
  });

  // Convert file to base64 data URL for storage
  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  // Handle file upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    if (!allowedTypes.includes(file.type)) {
      toast.error(t("نوع الملف غير مدعوم. الرجاء اختيار PDF أو JPG أو PNG", "File type not supported. Please select PDF, JPG, or PNG"));
      return;
    }

    // Validate file size (max 10MB)
    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      toast.error(
        t(
          `حجم الملف كبير جداً. الحد الأقصى ${MAX_UPLOAD_SIZE_MB}MB`,
          `File too large. Maximum size is ${MAX_UPLOAD_SIZE_MB}MB`
        )
      );
      return;
    }

    const fileUrl = URL.createObjectURL(file);
    setInvoiceFile({ name: file.name, url: fileUrl, file });
    toast.success(t("تم إرفاق الفاتورة بنجاح", "Invoice attached successfully"));
  };

  // Clear the attached file
  const clearInvoiceFile = () => {
    if (invoiceFile?.url) {
      URL.revokeObjectURL(invoiceFile.url);
    }
    setInvoiceFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // Handle drag and drop
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const event = { target: { files: [file] } } as unknown as React.ChangeEvent<HTMLInputElement>;
      handleFileChange(event);
    }
  };

  const downloadInvoice = (dataUrl: string, purchaseId: string) => {
    const ext = dataUrl.startsWith('data:application/pdf') ? 'pdf' : dataUrl.startsWith('data:image/png') ? 'png' : 'jpg';
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `فاتورة-${purchaseId}.${ext}`;
    a.click();
  };

  const filteredPurchases = purchases.filter(p => 
    p.id.includes(searchQuery) || 
    p.productName.includes(searchQuery) ||
    p.supplier.includes(searchQuery)
  );

  const pendingPurchases = purchases.filter((p) => isExternalPurchaseAwaitingApproval(p.status));

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "مكتمل": return t("مكتمل", "Completed");
      case "مرفوض": return t("مرفوض", "Rejected");
      case "معلق": return t("معلق", "Pending approval");
      case "قيد التنفيذ": return t("قيد التنفيذ", "In progress");
      case "ملغي": return t("ملغي", "Cancelled");
      default: return status;
    }
  };

  const clampNonNegative = (val: string, isInt = false): string => {
    if (val === '' || val === '-') return val;
    const num = isInt ? parseInt(val, 10) : parseFloat(val);
    if (!isNaN(num) && num < 0) return '0';
    return val;
  };

  const handleAddPurchase = async () => {
    // حارس متزامن: نرفض أي نقرة ثانية قبل انتهاء العملية الأولى،
    // حتى وإن كنا ما زلنا داخل await لتحويل الفاتورة إلى base64.
    if (submittingRef.current || createMutation.isPending) return;
    if (!invoiceFile?.file && isAdmin) {
      toast.error(t("إرفاق الفاتورة ضروري", "Invoice attachment is required"));
      return;
    }
    const qty = parseInt(newPurchase.quantity) || 0;
    const cost = parseFloat(newPurchase.totalCost) || 0;
    if (qty < 0 || cost < 0) {
      toast.error(t("لا يمكن إدخال قيم سالبة", "Negative values are not allowed"));
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    const emp = employees.find(e => e.id === newPurchase.employeeId);
    const sell = newPurchase.sellPrice ? parseFloat(newPurchase.sellPrice) : undefined;
    const minSell = newPurchase.minSellPrice ? parseFloat(newPurchase.minSellPrice) : undefined;
    let invoiceImage: string | undefined;
    if (invoiceFile?.file) {
      try {
        invoiceImage = await fileToBase64(invoiceFile.file);
      } catch (err) {
        submittingRef.current = false;
        setIsSubmitting(false);
        toast.error(t("فشل تحميل صورة الفاتورة", "Failed to process invoice image"));
        return;
      }
    }
    createMutation.mutate(
      {
        productName: newPurchase.productName,
        quantity: parseInt(newPurchase.quantity),
        totalCost: parseFloat(newPurchase.totalCost),
        supplier: newPurchase.supplier,
        invoiceNumber: newPurchase.invoiceNumber || undefined,
        notes: newPurchase.notes || undefined,
        date: new Date().toISOString().split('T')[0],
        status: isAdmin ? "مكتمل" : "معلق",
        employeeId: newPurchase.employeeId || user?.id || "",
        employeeName: emp?.name || user?.name || "",
        priceMin: minSell,
        priceVip: sell,
        priceMid: sell,
        priceLow: sell,
        invoiceImage,
      },
      {
        onSettled: () => {
          submittingRef.current = false;
          setIsSubmitting(false);
        },
      }
    );
  };

  const handleUpdatePurchase = async () => {
    if (submittingRef.current || updateMutation.isPending) return;
    if (!editingPurchase) return;
    const qty = parseInt(newPurchase.quantity) || 0;
    const cost = parseFloat(newPurchase.totalCost) || 0;
    if (qty < 0 || cost < 0) {
      toast.error(t("لا يمكن إدخال قيم سالبة", "Negative values are not allowed"));
      return;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    let invoiceImage: string | undefined;
    let clearInvoice = false;
    if (invoiceFile?.file) {
      try {
        invoiceImage = await fileToBase64(invoiceFile.file);
      } catch (err) {
        submittingRef.current = false;
        setIsSubmitting(false);
        toast.error(t("فشل تحميل صورة الفاتورة", "Failed to process invoice image"));
        return;
      }
    } else if (invoiceFile === null && editingPurchase.invoiceFile) {
      clearInvoice = true;
    } else if (editingPurchase.invoiceFile?.url?.startsWith('data:')) {
      invoiceImage = editingPurchase.invoiceFile.url;
    }

    updateMutation.mutate(
      {
        id: editingPurchase.id,
        data: {
          productName: newPurchase.productName,
          quantity: parseInt(newPurchase.quantity),
          totalCost: parseFloat(newPurchase.totalCost),
          supplier: newPurchase.supplier,
          invoiceNumber: newPurchase.invoiceNumber || undefined,
          notes: newPurchase.notes || undefined,
          employeeId: newPurchase.employeeId || undefined,
          employeeName: employees.find(e => e.id === newPurchase.employeeId)?.name || undefined,
          priceMin: newPurchase.minSellPrice ? parseFloat(newPurchase.minSellPrice) : undefined,
          priceVip: newPurchase.sellPrice ? parseFloat(newPurchase.sellPrice) : undefined,
          priceMid: newPurchase.sellPrice ? parseFloat(newPurchase.sellPrice) : undefined,
          priceLow: newPurchase.sellPrice ? parseFloat(newPurchase.sellPrice) : undefined,
          ...(invoiceImage !== undefined && { invoiceImage }),
          ...(clearInvoice && { clearInvoice: true }),
        },
      },
      {
        onSettled: () => {
          submittingRef.current = false;
          setIsSubmitting(false);
        },
      }
    );
  };

  const handleDeletePurchase = (id: string) => {
    if (confirm(t("هل أنت متأكد من حذف هذا السجل؟", "Are you sure you want to delete this record?"))) {
      deleteMutation.mutate(id);
    }
  };

  const handleConfirmPurchase = (purchase: Purchase) => {
    if (!canManagePurchases || !isExternalPurchaseAwaitingApproval(purchase.status)) return;
    if (!confirm(t("تأكيد عملية الشراء وإضافة المخزون للموظف؟", "Confirm purchase and add stock to employee warehouse?"))) return;
    updateMutation.mutate({ id: purchase.id, data: { status: "مكتمل" } });
  };

  const handleRejectPurchase = () => {
    if (!rejectPurchase || !canManagePurchases) return;
    const reason = rejectReason.trim();
    if (!reason) {
      toast.error(t("سبب الرفض مطلوب", "Rejection reason is required"));
      return;
    }
    const prevNotes = rejectPurchase.notes?.trim();
    const notes = prevNotes ? `${prevNotes}\n[رفض]: ${reason}` : `[رفض]: ${reason}`;
    updateMutation.mutate(
      { id: rejectPurchase.id, data: { status: "مرفوض", notes } },
      {
        onSuccess: () => {
          setRejectPurchase(null);
          setRejectReason("");
          toast.success(t("تم رفض عملية الشراء", "Purchase rejected"));
        },
      }
    );
  };

  const openEditDialog = (purchase: Purchase) => {
    setEditingPurchase(purchase);
    setNewPurchase({
      productName: purchase.productName,
      quantity: purchase.quantity.toString(),
      totalCost: purchase.totalCost.toString(),
      supplier: purchase.supplier,
      invoiceNumber: purchase.invoiceNumber || "",
      notes: purchase.notes || "",
      employeeId: purchase.employeeId || "",
      sellPrice: String(purchase.priceMid ?? purchase.priceVip ?? purchase.priceLow ?? ""),
      minSellPrice: purchase.priceMin?.toString() || "",
    });
    // Handle invoice file if exists
    if (purchase.invoiceFile) {
      setInvoiceFile(purchase.invoiceFile);
    } else {
      setInvoiceFile(null);
    }
    setIsAddDialogOpen(true);
  };

  const handleAddSupplier = () => {
    createSupplierMutation.mutate(newSupplier);
  };

  const handleUpdateSupplier = () => {
    if (editingSupplier) {
      updateSupplierMutation.mutate({ id: editingSupplier.id, data: editingSupplier });
    }
  };

  const totalPurchases = purchases.reduce((acc, p) => acc + p.totalCost, 0);
  const completedPurchases = purchases.filter(p => p.status === "مكتمل").reduce((acc, p) => acc + p.totalCost, 0);

  const statusColors: Record<string, string> = {
    "مكتمل": "bg-success/10 text-success border-success/20",
    "معلق": "bg-warning/10 text-warning border-warning/20",
    "قيد التنفيذ": "bg-blue-500/10 text-blue-600 border-blue-500/20",
    "مرفوض": "bg-destructive/10 text-destructive border-destructive/20",
    "ملغي": "bg-muted text-muted-foreground border-border",
  };

  if (!canView) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center p-8 text-center animate-fade-in">
        <div className="mb-6 rounded-full bg-destructive/10 p-6 text-destructive">
          <ShieldAlert size={64} />
        </div>
        <h1 className="mb-2 text-3xl font-bold text-foreground">{t("غير مصرح لك", "Access Denied")}</h1>
        <p className="mx-auto max-w-md text-muted-foreground">
          {t("عذراً، ليست لديك صلاحية عرض هذه الصفحة.", "Sorry, you don’t have permission to view this page.")}
        </p>
      </div>
    );
  }

  return (
    <div className="app-page-root space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-400 shadow-lg relative group">
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            <ShoppingBag size={28} className="text-white relative z-10" />
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-400 opacity-30 blur-lg -z-10" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground">{t("الشراء الخارجي", "External Purchase")}</h1>
            <p className="text-muted-foreground mt-1">{t("إدارة طلبات الشراء من الموردين", "Manage supplier purchase orders")}</p>
          </div>
        </div>
        
        <div className="flex gap-2">
          {canManageSuppliers && (
          <Dialog open={isSuppliersDialogOpen} onOpenChange={setIsSuppliersDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="gap-2">
                <Users size={20} />
                {t("الموردين", "Suppliers")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-4xl max-h-[85vh]">
              <DialogHeader>
                <DialogTitle>{t("إدارة الموردين", "Manage Suppliers")}</DialogTitle>
              </DialogHeader>
              
              <div className="flex gap-4 h-[60vh]">
                {/* List */}
                <div className="w-1/3 border-r pr-4">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-semibold">{t("قائمة الموردين", "Suppliers List")}</h3>
                    <Button size="sm" onClick={() => { setIsAddSupplierOpen(true); setEditingSupplier(null); setNewSupplier({ name: "", phone: "", email: "", address: "", notes: "" }); }}>
                      <Plus size={16} />
                    </Button>
                  </div>
                  <ScrollArea className="h-full">
                    <div className="space-y-2">
                      {suppliers.map(s => (
                        <div key={s.id} className="p-3 rounded-lg border hover:bg-muted/50 cursor-pointer flex justify-between items-center"
                             onClick={() => { setEditingSupplier(s); setIsAddSupplierOpen(false); }}>
                          <div>
                            <p className="font-medium">{s.name}</p>
                            <p className="text-xs text-muted-foreground">{s.phone}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </div>

                {/* Form */}
                <div className="w-2/3 pl-4">
                  {(isAddSupplierOpen || editingSupplier) ? (
                    <div className="space-y-4">
                      <h3 className="font-semibold">
                        {isAddSupplierOpen ? t("إضافة مورد جديد", "Add New Supplier") : t("تعديل بيانات المورد", "Edit Supplier")}
                      </h3>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>{t("اسم المورد", "Supplier Name")}</Label>
                          <Input 
                            value={isAddSupplierOpen ? newSupplier.name : editingSupplier?.name} 
                            onChange={e => isAddSupplierOpen ? setNewSupplier({...newSupplier, name: e.target.value}) : setEditingSupplier({...editingSupplier!, name: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>{t("رقم الهاتف", "Phone")}</Label>
                          <Input 
                            value={isAddSupplierOpen ? newSupplier.phone : editingSupplier?.phone} 
                            onChange={e => isAddSupplierOpen ? setNewSupplier({...newSupplier, phone: e.target.value}) : setEditingSupplier({...editingSupplier!, phone: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>{t("البريد الإلكتروني", "Email")}</Label>
                          <Input 
                            value={isAddSupplierOpen ? newSupplier.email : editingSupplier?.email} 
                            onChange={e => isAddSupplierOpen ? setNewSupplier({...newSupplier, email: e.target.value}) : setEditingSupplier({...editingSupplier!, email: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>{t("العنوان", "Address")}</Label>
                          <Input 
                            value={isAddSupplierOpen ? newSupplier.address : editingSupplier?.address} 
                            onChange={e => isAddSupplierOpen ? setNewSupplier({...newSupplier, address: e.target.value}) : setEditingSupplier({...editingSupplier!, address: e.target.value})}
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>{t("ملاحظات", "Notes")}</Label>
                        <Textarea 
                          value={isAddSupplierOpen ? newSupplier.notes : editingSupplier?.notes} 
                          onChange={e => isAddSupplierOpen ? setNewSupplier({...newSupplier, notes: e.target.value}) : setEditingSupplier({...editingSupplier!, notes: e.target.value})}
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        {!isAddSupplierOpen && (
                          <Button variant="destructive" onClick={() => { 
                            if(confirm(t("هل أنت متأكد؟", "Are you sure?"))) {
                              deleteSupplierMutation.mutate(editingSupplier!.id); 
                              setEditingSupplier(null);
                            }
                          }}>
                            {t("حذف", "Delete")}
                          </Button>
                        )}
                        <Button onClick={isAddSupplierOpen ? handleAddSupplier : handleUpdateSupplier}>
                          {t("حفظ", "Save")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full flex items-center justify-center text-muted-foreground">
                      {t("اختر مورداً للتعديل أو أضف جديداً", "Select a supplier to edit or add new")}
                    </div>
                  )}
                </div>
              </div>
            </DialogContent>
          </Dialog>
          )}

          <Dialog open={isAddDialogOpen} onOpenChange={(open) => {
            // لا تسمح بإغلاق الحوار أثناء الحفظ حتى لا يعاد فتحه والنقر مجدداً
            if (!open && (isSubmitting || createMutation.isPending || updateMutation.isPending)) return;
            setIsAddDialogOpen(open);
            if (!open) {
              clearInvoiceFile();
              setEditingPurchase(null);
              setNewPurchase({
                productName: "",
                quantity: "",
                totalCost: "",
                supplier: "",
                invoiceNumber: "",
                notes: "",
                employeeId: "",
                sellPrice: "",
                minSellPrice: "",
              });
            } else {
              if (!isAdmin) {
                setNewPurchase(prev => ({ ...prev, employeeId: user?.id || "" }));
              }
            }
          }}>
            {canCreatePurchases && (
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus size={20} />
                {t("شراء جديد", "New Purchase")}
              </Button>
            </DialogTrigger>
            )}
            <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
              <DialogHeader className="pb-2">
                <DialogTitle className="text-base">
                  {editingPurchase ? t("تعديل عملية شراء", "Edit Purchase") : t("تسجيل عملية شراء", "Register Purchase")}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div>
                  <Label className="text-xs">{t("اسم المنتج", "Product Name")}</Label>
                  <Input 
                    value={newPurchase.productName}
                    onChange={(e) => setNewPurchase({...newPurchase, productName: e.target.value})}
                    placeholder={t("أدخل اسم المنتج", "Enter product name")}
                    className="h-8 text-sm"
                  />
                </div>

                <div>
                  <Label className="text-xs">{t("الموظف المستلم", "Receiving Employee")}</Label>
                  <Select 
                    value={isAdmin ? newPurchase.employeeId : (user?.id || "")}
                    onValueChange={(value) => setNewPurchase({...newPurchase, employeeId: value})}
                    disabled={!isAdmin}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue placeholder={t("اختر الموظف", "Select Employee")} />
                    </SelectTrigger>
                    <SelectContent>
                      {isAdmin ? (
                        employees.map((e: Employee) => (
                          <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                        ))
                      ) : (
                        <SelectItem value={user?.id || ""}>{t("أنت", "You")}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t("الكمية", "Quantity")}</Label>
                    <Input 
                      type="number"
                      min={0}
                      value={newPurchase.quantity}
                      onChange={(e) => setNewPurchase({...newPurchase, quantity: clampNonNegative(e.target.value, true)})}
                      placeholder="0"
                      className="h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">{t("سعر التكلفة (لحبة واحدة)", "Unit cost (per piece)")} ({currency})</Label>
                    <Input 
                      type="number"
                      min={0}
                      value={newPurchase.totalCost}
                      onChange={(e) => setNewPurchase({...newPurchase, totalCost: clampNonNegative(e.target.value)})}
                      placeholder="0"
                      className="h-8 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t("سعر البيع", "Sell price")} ({currency})</Label>
                    <Input
                      type="number"
                      min={0}
                      value={newPurchase.sellPrice}
                      onChange={(e) => setNewPurchase({ ...newPurchase, sellPrice: clampNonNegative(e.target.value) })}
                      placeholder="0"
                      className="h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">{t("الحد الأدنى للبيع", "Min sell price")} ({currency})</Label>
                    <Input
                      type="number"
                      min={0}
                      value={newPurchase.minSellPrice}
                      onChange={(e) => setNewPurchase({ ...newPurchase, minSellPrice: clampNonNegative(e.target.value) })}
                      placeholder="0"
                      className="h-8 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs">{t("المورد", "Supplier")}</Label>
                  <Select 
                    value={newPurchase.supplier}
                    onValueChange={(value) => setNewPurchase({...newPurchase, supplier: value})}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue placeholder={t("اختر المورد", "Select Supplier")} />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliers.map(s => (
                        <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

              <div>
                <Label className="text-xs">{t("رقم الفاتورة", "Invoice #")}</Label>
                <Input 
                  value={newPurchase.invoiceNumber}
                  onChange={(e) => setNewPurchase({...newPurchase, invoiceNumber: e.target.value})}
                  placeholder="INV-XXXX-XXX"
                  className="h-8 text-sm"
                />
              </div>

              <div>
                <Label className="text-xs">{t("إرفاق فاتورة", "Attach Invoice")} {isAdmin ? <span className="text-destructive">*</span> : null}</Label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  className="border border-dashed border-border rounded-md p-3 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                >
                  {invoiceFile ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText size={16} className="text-primary shrink-0" />
                        <span className="text-sm truncate">{invoiceFile.name}</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearInvoiceFile();
                        }}
                      >
                        <X size={14} />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-muted-foreground py-2">
                      <Upload size={20} />
                      <span className="text-xs">{t("اضغط أو اسحب الملف هنا", "Click or drag file here")}</span>
                      <span className="text-xs opacity-70">{`PDF, JPG, PNG (${MAX_UPLOAD_SIZE_MB}MB)`}</span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <Label className="text-xs">{t("ملاحظات", "Notes")}</Label>
                <Textarea 
                  value={newPurchase.notes}
                  onChange={(e) => setNewPurchase({...newPurchase, notes: e.target.value})}
                  placeholder={t("ملاحظات إضافية...", "Additional notes...")}
                  className="h-16 text-sm resize-none"
                />
              </div>

              <Button 
                onClick={editingPurchase ? handleUpdatePurchase : handleAddPurchase} 
                className="w-full h-8"
                disabled={!newPurchase.productName || !newPurchase.quantity || !newPurchase.totalCost || !newPurchase.supplier || !newPurchase.employeeId || (!editingPurchase && isAdmin && !invoiceFile) || isSubmitting || createMutation.isPending || updateMutation.isPending}
              >
                {isSubmitting || createMutation.isPending || updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : (editingPurchase ? t("حفظ التعديلات", "Save Changes") : t("تسجيل الشراء", "Register Purchase"))}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
      </div>

      {/* Pending approval alert (admin) */}
      {canManagePurchases && pendingPurchases.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-warning/10 text-warning">
              <Clock size={22} />
            </div>
            <div>
              <p className="font-semibold text-foreground">
                {t(
                  `${pendingPurchases.length} طلب شراء بانتظار موافقتك`,
                  `${pendingPurchases.length} purchase(s) awaiting your approval`
                )}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("راجع الطلبات أدناه واضغط تأكيد أو رفض", "Review requests below and confirm or reject")}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t("البحث برقم الطلب أو اسم المنتج...", "Search by order number or product name...")}
          className="pr-10"
        />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الطلبات", "Total Orders")}</p>
              <p className="text-2xl font-bold mt-1">{purchases.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <ShoppingBag size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي المشتريات", "Total Purchases")}</p>
              <p className="text-2xl font-bold mt-1">{totalPurchases} {currency}</p>
            </div>
            <div className="p-3 rounded-xl bg-accent/10 text-accent">
              <DollarSign size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("المكتملة", "Completed")}</p>
              <p className="text-2xl font-bold mt-1">{completedPurchases} {currency}</p>
            </div>
            <div className="p-3 rounded-xl bg-success/10 text-success">
              <DollarSign size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("طلبات معلقة", "Pending Orders")}</p>
              <p className="text-2xl font-bold mt-1">
                {purchases.filter(p => isExternalPurchaseAwaitingApproval(p.status)).length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-warning/10 text-warning">
              <ShoppingBag size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Purchase Details Dialog */}
      <Dialog open={!!detailsPurchase} onOpenChange={(open) => !open && setDetailsPurchase(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {detailsPurchase && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ShoppingBag size={22} />
                  {t("تفاصيل عملية الشراء", "Purchase Details")} #{detailsPurchase.id}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 mt-4">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className={statusColors[detailsPurchase.status] || "bg-muted"}>
                    {getStatusLabel(detailsPurchase.status)}
                  </Badge>
                  <span className="text-sm text-muted-foreground flex items-center gap-1">
                    <Calendar size={14} />
                    {detailsPurchase.date}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 rounded-lg bg-muted/30">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("المنتج", "Product")}</p>
                    <p className="font-medium">{detailsPurchase.productName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("الكمية", "Quantity")}</p>
                    <p className="font-medium">{detailsPurchase.quantity} {t("قطعة", "pieces")}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("إجمالي التكلفة", "Total Cost")}</p>
                    <p className="font-medium text-primary">{detailsPurchase.totalCost} {currency}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("المورد", "Supplier")}</p>
                    <p className="font-medium">{detailsPurchase.supplier}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{t("رقم الفاتورة", "Invoice #")}</p>
                    <p className="font-medium">{detailsPurchase.invoiceNumber || "-"}</p>
                  </div>
                  {detailsPurchase.employeeName && (
                    <div>
                      <p className="text-xs text-muted-foreground">{t("الموظف", "Employee")}</p>
                      <p className="font-medium">{detailsPurchase.employeeName}</p>
                    </div>
                  )}
                </div>
                {(detailsPurchase.priceMin != null || detailsPurchase.priceMid != null) && (
                  <div className="grid grid-cols-2 gap-2">
                    {detailsPurchase.priceMid != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("سعر البيع", "Sell price")}</p>
                        <p className="font-medium">{detailsPurchase.priceMid} {currency}</p>
                      </div>
                    )}
                    {detailsPurchase.priceMin != null && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t("الحد الأدنى", "Minimum")}</p>
                        <p className="font-medium">{detailsPurchase.priceMin} {currency}</p>
                      </div>
                    )}
                  </div>
                )}
                {detailsPurchase.notes && (
                  <div className="p-3 rounded-lg bg-muted/20">
                    <p className="text-xs text-muted-foreground mb-1">{t("ملاحظات", "Notes")}</p>
                    <p className="text-sm">{detailsPurchase.notes}</p>
                  </div>
                )}
                {detailsPurchase.invoiceFile?.url && (
                  <div className="p-3 rounded-lg bg-muted/20 border border-border/50">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm text-muted-foreground">{t("صورة الفاتورة", "Invoice Image")}</p>
                      <Button variant="outline" size="sm" className="gap-1.5 h-8" onClick={(e) => { e.stopPropagation(); downloadInvoice(detailsPurchase.invoiceFile!.url, detailsPurchase.id); }}>
                        <Download size={14} />
                        {t("تحميل الفاتورة", "Download Invoice")}
                      </Button>
                    </div>
                    {detailsPurchase.invoiceFile.url.startsWith('data:image/') ? (
                      <img src={detailsPurchase.invoiceFile.url} alt={t("فاتورة", "Invoice")} className="max-h-80 w-full rounded-md border object-contain" />
                    ) : detailsPurchase.invoiceFile.url.startsWith('data:application/pdf') ? (
                      <p className="text-sm text-muted-foreground py-2">{t("ملف PDF", "PDF file")} — {t("استخدم زر التحميل أعلاه", "Use the download button above")}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground py-2">{t("استخدم زر التحميل أعلاه", "Use the download button above")}</p>
                    )}
                  </div>
                )}
                {isExternalPurchaseAwaitingApproval(detailsPurchase.status) && canManagePurchases && (
                  <div className="flex gap-2 pt-2">
                    <Button
                      className="gap-2 flex-1"
                      onClick={() => {
                        handleConfirmPurchase(detailsPurchase);
                        setDetailsPurchase(null);
                      }}
                      disabled={updateMutation.isPending}
                    >
                      <CheckCircle size={16} />
                      {t("تأكيد الشراء", "Confirm Purchase")}
                    </Button>
                    <Button
                      variant="destructive"
                      className="gap-2 flex-1"
                      onClick={() => {
                        setRejectPurchase(detailsPurchase);
                        setDetailsPurchase(null);
                      }}
                      disabled={updateMutation.isPending}
                    >
                      <XCircle size={16} />
                      {t("رفض", "Reject")}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Purchases List */}
      <div className="space-y-4">
        {filteredPurchases.map((purchase) => (
          <div
            key={purchase.id}
            className="glass-card rounded-xl p-6 cursor-pointer hover:ring-2 hover:ring-primary/20 transition-all"
            onClick={() => setDetailsPurchase(purchase)}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <ShoppingBag size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-lg">{purchase.id}</h3>
                    <Badge variant="outline" className={statusColors[purchase.status] || "bg-muted"}>
                      {getStatusLabel(purchase.status)}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1">
                    <Calendar size={14} />
                    {purchase.date}
                  </p>
                </div>
              </div>
              
              <div className="flex items-center gap-4">
                <div className="text-left">
                  <p className="text-sm text-muted-foreground">{t("إجمالي التكلفة", "Total Cost")}</p>
                  <p className="text-xl font-bold text-primary">{purchase.totalCost} {currency}</p>
                </div>
                <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" size="icon" onClick={() => setDetailsPurchase(purchase)} title={t("عرض التفاصيل", "View details")}>
                    <Eye size={16} className="text-muted-foreground hover:text-primary" />
                  </Button>
                  {isExternalPurchaseAwaitingApproval(purchase.status) && canManagePurchases && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleConfirmPurchase(purchase)}
                        title={t("تأكيد الشراء", "Confirm purchase")}
                        disabled={updateMutation.isPending}
                      >
                        <CheckCircle size={16} className="text-success hover:text-success" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { setRejectPurchase(purchase); setRejectReason(""); }}
                        title={t("رفض الشراء", "Reject purchase")}
                        disabled={updateMutation.isPending}
                      >
                        <XCircle size={16} className="text-destructive hover:text-destructive" />
                      </Button>
                    </>
                  )}
                  {(canEditPurchases || canDeletePurchases) && (
                    <>
                      {canEditPurchases && (isAdmin || isExternalPurchaseAwaitingApproval(purchase.status)) && (
                      <Button variant="ghost" size="icon" onClick={() => openEditDialog(purchase)}>
                        <Edit size={16} className="text-muted-foreground hover:text-primary" />
                      </Button>
                      )}
                      {canDeletePurchases && (isAdmin || isExternalPurchaseAwaitingApproval(purchase.status)) && (
                      <Button variant="ghost" size="icon" onClick={() => handleDeletePurchase(purchase.id)}>
                        <Trash2 size={16} className="text-destructive" />
                      </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-lg bg-muted/30 border border-border/50">
              <div>
                <p className="text-sm text-muted-foreground">{t("المنتج", "Product")}</p>
                <p className="font-medium">{purchase.productName}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t("الكمية", "Quantity")}</p>
                <p className="font-medium">{purchase.quantity} {t("قطعة", "pieces")}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t("المورد", "Supplier")}</p>
                <p className="font-medium">{purchase.supplier}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t("رقم الفاتورة", "Invoice Number")}</p>
                <p className="font-medium flex items-center gap-1">
                  {purchase.invoiceNumber ? (
                    <>
                      <FileText size={14} />
                      {purchase.invoiceNumber}
                    </>
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </p>
              </div>
            </div>

            {purchase.invoiceFile?.url && (
              <div className="mt-4 p-3 rounded-lg bg-muted/20 border border-border/50" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm text-muted-foreground">{t("صورة الفاتورة", "Invoice Image")}</p>
                  <Button variant="outline" size="sm" className="gap-1.5 h-7 text-xs" onClick={() => downloadInvoice(purchase.invoiceFile!.url, purchase.id)}>
                    <Download size={12} />
                    {t("تحميل", "Download")}
                  </Button>
                </div>
                {purchase.invoiceFile.url.startsWith('data:image/') ? (
                  <img src={purchase.invoiceFile.url} alt={t("فاتورة", "Invoice")} className="max-h-48 rounded-md border object-contain" />
                ) : purchase.invoiceFile.url.startsWith('data:application/pdf') ? (
                  <p className="text-sm text-muted-foreground py-1">{t("ملف PDF", "PDF file")}</p>
                ) : null}
              </div>
            )}

            {purchase.notes && (
              <div className="mt-4 p-3 rounded-lg bg-muted/20">
                <p className="text-sm text-muted-foreground">{t("ملاحظات", "Notes")}:</p>
                <p className="text-foreground">{purchase.notes}</p>
              </div>
            )}

            {isExternalPurchaseAwaitingApproval(purchase.status) && canManagePurchases && (
              <div className="mt-4 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                <p className="w-full text-sm text-muted-foreground mb-1">
                  {t("هذا الطلب بانتظار موافقتك — اختر إجراء:", "This request awaits your approval — choose an action:")}
                </p>
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => handleConfirmPurchase(purchase)}
                  disabled={updateMutation.isPending}
                >
                  <CheckCircle size={14} />
                  {t("تأكيد الشراء", "Confirm Purchase")}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="gap-1.5"
                  onClick={() => { setRejectPurchase(purchase); setRejectReason(""); }}
                  disabled={updateMutation.isPending}
                >
                  <XCircle size={14} />
                  {t("رفض", "Reject")}
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Reject dialog */}
      <Dialog open={!!rejectPurchase} onOpenChange={(open) => { if (!open) { setRejectPurchase(null); setRejectReason(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("رفض عملية الشراء", "Reject Purchase")}</DialogTitle>
          </DialogHeader>
          {rejectPurchase && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t("طلب", "Request")} #{rejectPurchase.id} — {rejectPurchase.productName}
              </p>
              <div>
                <Label>{t("سبب الرفض", "Rejection reason")} *</Label>
                <Textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={t("اكتب سبب الرفض...", "Enter rejection reason...")}
                  className="mt-1"
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => { setRejectPurchase(null); setRejectReason(""); }}>
                  {t("إلغاء", "Cancel")}
                </Button>
                <Button variant="destructive" onClick={handleRejectPurchase} disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? t("جاري الرفض...", "Rejecting...") : t("رفض", "Reject")}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
