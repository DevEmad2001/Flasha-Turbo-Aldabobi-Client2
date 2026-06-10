import { useState } from "react";
import { Plus, Search, FileText, User, Package, Clock, Check, X, Edit, Trash2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { getCustomerRequests, createCustomerRequest, updateCustomerRequest, deleteCustomerRequest, CustomerRequest } from "@/api/customerRequests";
import { useToast } from "@/components/ui/use-toast";
import { MAX_IMAGE_UPLOAD_MB } from "@/api/uploadErrors";

export default function CustomerRequests() {
  const MAX_UPLOAD_SIZE_MB = MAX_IMAGE_UPLOAD_MB;
  const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canCreateRequests = isAdmin || hasPermission('manage_customer_requests') || hasPermission('create_customer_requests');
  const canEditRequests = isAdmin || hasPermission('manage_customer_requests') || hasPermission('edit_customer_requests');
  const canDeleteRequests = isAdmin || hasPermission('manage_customer_requests') || hasPermission('delete_customer_requests');
  const canManageRequests = canEditRequests;
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingRequest, setEditingRequest] = useState<CustomerRequest | null>(null);
  
  const [newRequest, setNewRequest] = useState({
    customerName: "",
    customerPhone: "",
    productDescription: "",
    quantity: "",
    notes: "",
  });
  const [imageFiles, setImageFiles] = useState<File[]>([]);

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ['customerRequests'],
    queryFn: getCustomerRequests
  });

  const createMutation = useMutation({
    mutationFn: createCustomerRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customerRequests'] });
      setIsAddDialogOpen(false);
      setNewRequest({
        customerName: "",
        customerPhone: "",
        productDescription: "",
        quantity: "",
        notes: "",
      });
      setImageFiles([]);
      toast({
        title: t("تمت الإضافة", "Added Successfully"),
        description: t("تم إضافة الطلب بنجاح", "Request added successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء إضافة الطلب", "Error adding request"),
        variant: "destructive",
      });
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string, data: Partial<CustomerRequest> }) => 
      updateCustomerRequest(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customerRequests'] });
      setIsAddDialogOpen(false);
      setEditingRequest(null);
      toast({
        title: t("تم التحديث", "Updated Successfully"),
        description: t("تم تحديث الطلب بنجاح", "Request updated successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث الطلب", "Error updating request"),
        variant: "destructive",
      });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteCustomerRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customerRequests'] });
      toast({
        title: t("تم الحذف", "Deleted Successfully"),
        description: t("تم حذف الطلب بنجاح", "Request deleted successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء حذف الطلب", "Error deleting request"),
        variant: "destructive",
      });
    }
  });

  const filteredRequests = requests.filter(r => 
    (canEditRequests || canDeleteRequests || r.requestedBy === user?.name) &&
    (r.id.includes(searchQuery) || 
    r.customerName.includes(searchQuery) ||
    r.productDescription.includes(searchQuery))
  );

  const fileToDataUrl = (file: File) => {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  };

  const handleImageFilesChange = (files: FileList | null) => {
    const nextFiles = Array.from(files || []);
    const oversizedFile = nextFiles.find((file) => file.size > MAX_UPLOAD_SIZE_BYTES);
    if (oversizedFile) {
      toast({
        title: t("حجم الملف كبير جداً", "File too large"),
        description: t(
          `الحد الأقصى لحجم كل صورة هو ${MAX_UPLOAD_SIZE_MB}MB`,
          `Maximum size for each image is ${MAX_UPLOAD_SIZE_MB}MB`
        ),
        variant: "destructive",
      });
      return;
    }
    setImageFiles(nextFiles);
  };

  const handleAddRequest = async () => {
    if (createMutation.isPending) return;
    let imageUrls: string[] | undefined = undefined;
    if (imageFiles.length > 0) {
      const urls = await Promise.all(imageFiles.map(fileToDataUrl));
      if (urls.length > 0) {
        imageUrls = urls;
      }
    }
    const qty = Math.max(1, parseInt(newRequest.quantity) || 1);
    createMutation.mutate({
      customerName: newRequest.customerName,
      customerPhone: newRequest.customerPhone,
      productDescription: newRequest.productDescription,
      quantity: qty,
      notes: newRequest.notes || undefined,
      imageUrls,
      date: new Date().toLocaleString('ar-JO'),
      status: "معلق",
      requestedBy: user?.name || "Unknown",
    });
  };

  const handleUpdateRequest = async () => {
    if (!editingRequest || updateMutation.isPending) return;

    let imageUrls: string[] | undefined = editingRequest.imageUrls;
    if (imageFiles.length > 0) {
      const urls = await Promise.all(imageFiles.map(fileToDataUrl));
      imageUrls = urls;
    }
    
    const qty = Math.max(1, parseInt(newRequest.quantity) || 1);
    updateMutation.mutate({
      id: editingRequest.id,
      data: {
        customerName: newRequest.customerName,
        customerPhone: newRequest.customerPhone,
        productDescription: newRequest.productDescription,
        quantity: qty,
        notes: newRequest.notes || undefined,
        imageUrls,
      }
    });
  };

  const handleDeleteRequest = (id: string) => {
    if (confirm(t("هل أنت متأكد من حذف هذا الطلب؟", "Are you sure you want to delete this request?"))) {
      deleteMutation.mutate(id);
    }
  };

  const handleStatusChange = (id: string, newStatus: CustomerRequest["status"]) => {
    updateMutation.mutate({ id, data: { status: newStatus } });
  };

  const openEditDialog = (request: CustomerRequest) => {
    setEditingRequest(request);
    setNewRequest({
      customerName: request.customerName,
      customerPhone: request.customerPhone,
      productDescription: request.productDescription,
      quantity: request.quantity.toString(),
      notes: request.notes || "",
    });
    setImageFiles([]);
    setIsAddDialogOpen(true);
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "معلق": return t("معلق", "Pending");
      case "قيد التوفير": return t("قيد التوفير", "In Progress");
      case "متوفر": return t("متوفر", "Available");
      case "ملغي": return t("ملغي", "Cancelled");
      default: return status;
    }
  };

  const statusColors = {
    "معلق": "bg-warning/10 text-warning border-warning/20",
    "قيد التوفير": "bg-primary/10 text-primary border-primary/20",
    "متوفر": "bg-success/10 text-success border-success/20",
    "ملغي": "bg-destructive/10 text-destructive border-destructive/20",
  };

  if (isLoading) {
    return <div className="p-8 text-center">{t("جاري التحميل...", "Loading...")}</div>;
  }

  return (
    <div className="app-page-root space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-400 shadow-lg relative group">
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
            <FileText size={28} className="text-white relative z-10" />
            <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-400 opacity-30 blur-lg -z-10" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground">{t("طلبات العملاء", "Customer Requests")}</h1>
            <p className="text-muted-foreground mt-1">{t("إدارة طلبات توفير المنتجات للعملاء", "Manage product sourcing requests for customers")}</p>
          </div>
        </div>
        
        <Dialog open={isAddDialogOpen} onOpenChange={(open) => {
          setIsAddDialogOpen(open);
          if (!open) {
            setEditingRequest(null);
            setNewRequest({
              customerName: "",
              customerPhone: "",
              productDescription: "",
              quantity: "",
              notes: "",
            });
            setImageFiles([]);
          }
        }}>
          {canCreateRequests && (
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus size={20} />
              {t("طلب جديد", "New Request")}
            </Button>
          </DialogTrigger>
          )}
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingRequest ? t("تعديل طلب", "Edit Request") : t("تقديم طلب توفير منتج", "Submit Product Request")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              <div>
                <Label>{t("اسم العميل", "Customer Name")}</Label>
                <Input 
                  value={newRequest.customerName}
                  onChange={(e) => setNewRequest({...newRequest, customerName: e.target.value})}
                  placeholder={t("أدخل اسم العميل", "Enter customer name")}
                />
              </div>

              <div>
                <Label>{t("رقم الهاتف", "Phone Number")}</Label>
                <Input 
                  value={newRequest.customerPhone}
                  onChange={(e) => setNewRequest({...newRequest, customerPhone: e.target.value})}
                  placeholder="07xxxxxxxx"
                  dir="ltr"
                />
              </div>

              <div>
                <Label>{t("وصف المنتج المطلوب", "Requested Product Description")}</Label>
                <Textarea 
                  value={newRequest.productDescription}
                  onChange={(e) => setNewRequest({...newRequest, productDescription: e.target.value})}
                  placeholder={t("اكتب وصف تفصيلي للمنتج المطلوب...", "Write a detailed description of the requested product...")}
                />
              </div>

              <div>
                <Label>{t("الكمية", "Quantity")}</Label>
                <Input 
                  type="number"
                  min={1}
                  value={newRequest.quantity}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '' || v === '-') return setNewRequest({...newRequest, quantity: v});
                    const n = parseInt(v, 10);
                    setNewRequest({...newRequest, quantity: (!isNaN(n) && n < 1) ? '1' : v});
                  }}
                  placeholder="0"
                />
              </div>

              <div>
                <Label>{t("ملاحظات إضافية (اختياري)", "Additional Notes (optional)")}</Label>
                <Textarea 
                  value={newRequest.notes}
                  onChange={(e) => setNewRequest({...newRequest, notes: e.target.value})}
                  placeholder={t("أي ملاحظات أخرى...", "Any other notes...")}
                />
              </div>
              
              <div>
                <Label>{t("صور المنتج (اختياري)", "Product images (optional)")}</Label>
                <Input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => handleImageFilesChange(e.target.files)}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t(`الحد الأقصى لكل صورة ${MAX_UPLOAD_SIZE_MB}MB`, `Maximum size per image is ${MAX_UPLOAD_SIZE_MB}MB`)}
                </p>
                {imageFiles.length > 0 ? (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("عدد الصور المحددة:", "Selected images:")} {imageFiles.length}
                  </p>
                ) : null}
                {imageFiles.length === 0 && editingRequest && editingRequest.imageUrls && editingRequest.imageUrls.length > 0 ? (
                  <div className="mt-2">
                    <p className="text-xs text-muted-foreground mb-1">
                      {t("الصور الحالية:", "Current images:")}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {editingRequest.imageUrls.map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt={`edit-${editingRequest.id}-${idx}`}
                          className="w-16 h-16 object-cover rounded border"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <Button 
                onClick={editingRequest ? handleUpdateRequest : handleAddRequest} 
                className="w-full"
                disabled={
                  !newRequest.customerName || 
                  !newRequest.customerPhone || 
                  !newRequest.productDescription ||
                  !newRequest.quantity ||
                  createMutation.isPending ||
                  updateMutation.isPending
                }
              >
                {createMutation.isPending || updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : (editingRequest ? t("حفظ التعديلات", "Save Changes") : t("تقديم الطلب", "Submit Request"))}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t("البحث برقم الطلب أو اسم العميل...", "Search by request number or customer name...")}
          className="pr-10"
        />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الطلبات", "Total Requests")}</p>
              <p className="text-2xl font-bold mt-1">{requests.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <FileText size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("معلقة", "Pending")}</p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter(r => r.status === "معلق").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-warning/10 text-warning">
              <Clock size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("قيد التوفير", "In Progress")}</p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter(r => r.status === "قيد التوفير").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <Package size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("متوفرة", "Available")}</p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter(r => r.status === "متوفر").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-success/10 text-success">
              <Check size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Requests List */}
      <div className="space-y-4">
        {filteredRequests.map((request) => (
          <div key={request.id} className="glass-card rounded-xl overflow-hidden border border-border/50">
            <div className="p-4 md:p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-lg">{request.id}</h3>
                  <Badge variant="outline" className={statusColors[request.status]}>
                    {getStatusLabel(request.status)}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{request.date}</p>
              </div>
              
              <div className="flex items-center gap-2">
                {(canEditRequests || request.requestedBy === user?.name) && (
                  <Button variant="ghost" size="icon" onClick={() => openEditDialog(request)}>
                    <Edit size={16} className="text-muted-foreground hover:text-primary" />
                  </Button>
                )}
                {canDeleteRequests && (
                  <Button variant="ghost" size="icon" onClick={() => handleDeleteRequest(request.id)}>
                    <Trash2 size={16} className="text-destructive" />
                  </Button>
                )}
                {request.status === "معلق" && canManageRequests && (
                  <>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => handleStatusChange(request.id, "قيد التوفير")}
                      disabled={updateMutation.isPending}
                    >
                      {t("بدء التوفير", "Start Sourcing")}
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleStatusChange(request.id, "ملغي")}
                      disabled={updateMutation.isPending}
                    >
                      <X size={16} />
                    </Button>
                  </>
                )}
              </div>
              
              {request.status === "قيد التوفير" && canManageRequests && (
                <Button 
                  variant="outline" 
                  size="sm"
                  className="text-success hover:text-success"
                  onClick={() => handleStatusChange(request.id, "متوفر")}
                  disabled={updateMutation.isPending}
                >
                  <Check size={16} className="ml-1" />
                  {t("تم التوفير", "Sourced")}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-lg bg-muted/30 border border-border/50 mb-4">
              <div className="flex items-center gap-3">
                <User size={18} className="text-muted-foreground" />
                <div>
                  <p className="text-sm text-muted-foreground">{t("العميل", "Customer")}</p>
                  <p className="font-medium">{request.customerName}</p>
                  <p className="text-sm text-muted-foreground" dir="ltr">{request.customerPhone}</p>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t("مقدم الطلب", "Requested By")}</p>
                <p className="font-medium">{request.requestedBy}</p>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-primary/5 border border-primary/10">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-muted-foreground">{t("المنتج المطلوب", "Requested Product")}</p>
                  <p className="font-medium text-lg mt-1">{request.productDescription}</p>
                </div>
                <div className="text-left shrink-0">
                  <p className="text-sm text-muted-foreground">{t("الكمية", "Quantity")}</p>
                  <p className="font-bold text-xl text-primary">{request.quantity}</p>
                </div>
              </div>
              
              {request.notes && (
                <div className="mt-3 pt-3 border-t border-primary/10">
                  <p className="text-sm text-muted-foreground">{t("ملاحظات", "Notes")}:</p>
                  <p className="text-foreground mt-1">{request.notes}</p>
                </div>
              )}
              
              {/* Images at bottom */}
              {request.imageUrls && request.imageUrls.length > 0 && (
                <div className="mt-4 pt-4 border-t border-primary/10">
                  <p className="text-sm text-muted-foreground mb-3">{t("صور مرفقة", "Attached Images")}</p>
                  <div className="flex flex-wrap gap-3">
                    {request.imageUrls.map((url, idx) => (
                      <a key={idx} href={url} target="_blank" rel="noreferrer" className="block rounded-lg overflow-hidden border border-border/50 hover:border-primary/50 transition-colors">
                        <img
                          src={url}
                          alt={`${request.id}-img-${idx}`}
                          className={`object-cover ${request.imageUrls!.length === 1 ? 'w-28 h-28 md:w-36 md:h-36' : 'w-20 h-20 md:w-24 md:h-24'}`}
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
