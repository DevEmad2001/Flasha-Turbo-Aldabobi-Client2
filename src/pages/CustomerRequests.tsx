import { useState, useMemo, useCallback } from "react";
import {
  Plus,
  Search,
  FileText,
  User,
  Package,
  Clock,
  Check,
  X,
  Edit,
  Trash2,
  Send,
  ClipboardCheck,
  Banknote,
  CreditCard,
  Wallet,
  Link2,
  PackageX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import {
  getCustomerRequests,
  createCustomerRequest,
  updateCustomerRequest,
  deleteCustomerRequest,
  prepareCustomerRequestInvoice,
  approveCustomerRequest,
  rejectCustomerRequest,
  CustomerRequest,
  PreparedProductLine,
} from "@/api/customerRequests";
import { getProducts } from "@/api/products";
import { getCustomers } from "@/api/customers";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { getSellerAvailableProducts } from "@/api/lostItems";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useToast } from "@/components/ui/use-toast";
import { MAX_IMAGE_UPLOAD_MB } from "@/api/uploadErrors";

type InvoiceLineDraft = {
  lineKey: string;
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  cost: number;
  isExternal?: boolean;
};

type PaymentUiType = "كاش" | "فيزا" | "محفظة" | "ذمة";

const STATUS_COLORS: Record<string, string> = {
  معلق: "bg-warning/10 text-warning border-warning/20",
  "قيد التوفير": "bg-primary/10 text-primary border-primary/20",
  متوفر: "bg-success/10 text-success border-success/20",
  "تم التوفير": "bg-success/10 text-success border-success/20",
  "لم يتم التوفير": "bg-muted text-muted-foreground border-border",
  ملغي: "bg-destructive/10 text-destructive border-destructive/20",
  "بانتظار الموافقة": "bg-orange-500/10 text-orange-600 border-orange-500/20",
  مكتمل: "bg-success/10 text-success border-success/20",
};

type RequestTypeChoice = "warehouse" | "product_request" | "supply_request";

type WarehouseLineDraft = {
  lineKey: string;
  productId: string;
  productName: string;
  quantity: number;
  availableStock: number;
};

function countMatchingProducts(
  description: string,
  available: Array<{ name?: string; availableStock?: number }>
): number {
  const inStock = available.filter((p) => (p.availableStock ?? 0) > 0);
  const words = description
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2);
  if (words.length === 0) return inStock.length;
  return inStock.filter((p) => {
    const name = (p.name || "").toLowerCase();
    return words.some((w) => name.includes(w));
  }).length;
}

function parsePreparedProducts(request: CustomerRequest): InvoiceLineDraft[] {
  const raw = request.preparedProducts;
  const arr: PreparedProductLine[] = Array.isArray(raw) ? raw : [];
  return arr.map((p, i) => ({
    lineKey: `prep-${i}-${p.productId}`,
    productId: p.productId,
    productName: p.productName,
    quantity: p.quantity,
    price: p.price,
    cost: p.cost ?? 0,
    isExternal:
      String(p.productId).startsWith("ext:") ||
      String(p.productId).startsWith("manual:"),
  }));
}

function toPreparedPayload(lines: InvoiceLineDraft[]): PreparedProductLine[] {
  return lines.map((l) => ({
    productId: l.productId,
    productName: l.productName,
    quantity: l.quantity,
    price: l.price,
    cost: l.cost,
  }));
}

function lineTotal(lines: InvoiceLineDraft[]): number {
  return lines.reduce((sum, l) => sum + l.quantity * l.price, 0);
}

function paymentMethodToApi(type: PaymentUiType): string {
  if (type === "كاش") return "cash";
  if (type === "فيزا") return "card";
  if (type === "محفظة") return "wallet";
  return "credit";
}

function newLineKey(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function CustomerRequests() {
  const MAX_UPLOAD_SIZE_MB = MAX_IMAGE_UPLOAD_MB;
  const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const canCreateRequests =
    isAdmin ||
    hasPermission("manage_customer_requests") ||
    hasPermission("create_customer_requests");
  const canEditRequests =
    isAdmin ||
    hasPermission("manage_customer_requests") ||
    hasPermission("edit_customer_requests");
  const canDeleteRequests =
    isAdmin ||
    hasPermission("manage_customer_requests") ||
    hasPermission("delete_customer_requests");
  const canManageRequests = canEditRequests;
  const canEditPrices =
    isAdmin ||
    hasPermission("manage_customer_requests") ||
    hasPermission("edit_customer_request_prices");
  const canApprove =
    isAdmin ||
    hasPermission("manage_customer_requests") ||
    hasPermission("approve_customer_requests");

  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [isTypeChoiceOpen, setIsTypeChoiceOpen] = useState(false);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [requestType, setRequestType] = useState<RequestTypeChoice | null>(null);
  const [editingRequest, setEditingRequest] = useState<CustomerRequest | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [warehouseProductSearch, setWarehouseProductSearch] = useState("");
  const [warehouseLines, setWarehouseLines] = useState<WarehouseLineDraft[]>([]);

  const [newRequest, setNewRequest] = useState({
    customerName: "",
    customerPhone: "",
    productDescription: "",
    quantity: "",
    notes: "",
  });
  const [imageFiles, setImageFiles] = useState<File[]>([]);

  const [preparingRequest, setPreparingRequest] = useState<CustomerRequest | null>(null);
  const [approvingRequest, setApprovingRequest] = useState<CustomerRequest | null>(null);
  const [invoiceLines, setInvoiceLines] = useState<InvoiceLineDraft[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [externalName, setExternalName] = useState("");
  const [externalQty, setExternalQty] = useState("1");
  const [externalPrice, setExternalPrice] = useState("");
  const [paymentType, setPaymentType] = useState<PaymentUiType>("كاش");
  const [paidAmount, setPaidAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");

  const effectiveEmployeeId = useMemo(() => {
    const req = preparingRequest || approvingRequest;
    if (req?.employeeId) return String(req.employeeId);
    return user?.id ? String(user.id) : "";
  }, [preparingRequest, approvingRequest, user?.id]);

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ["customerRequests"],
    queryFn: getCustomerRequests,
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    queryFn: getProducts,
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: getCustomers,
  });

  const { data: sellerProducts = [] } = useQuery({
    queryKey: ["seller-available-products", "customer-requests", effectiveEmployeeId],
    queryFn: () => getSellerAvailableProducts(effectiveEmployeeId),
    enabled: !!effectiveEmployeeId && (!!preparingRequest || !!approvingRequest),
  });

  const { data: myEmployeeWarehouses = [] } = useQuery({
    queryKey: ["employeeWarehouses", "customer-requests-create", user?.id],
    queryFn: () => getEmployeeWarehouses(user!.id),
    enabled: !!user?.id && !isAdmin,
  });

  const { data: mySellerProducts = [] } = useQuery({
    queryKey: ["seller-available-products", "customer-requests-create", user?.id],
    queryFn: () => getSellerAvailableProducts(String(user!.id)),
    enabled: !!user?.id && !isAdmin,
  });

  const myWarehouseProducts = useMemo(() => {
    if (isAdmin) {
      return products
        .filter((p) => (p.stock ?? 0) > 0)
        .map((p) => ({
          id: String(p.id),
          name: p.name,
          availableStock: p.stock ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ar"));
    }
    return mySellerProducts
      .filter((sp) => (sp.availableStock ?? 0) > 0)
      .map((sp) => {
        const catalog = products.find((p) => String(p.id) === String(sp.id));
        return {
          id: String(sp.id),
          name: sp.name || catalog?.name || sp.id,
          availableStock: sp.availableStock ?? 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  }, [isAdmin, mySellerProducts, products]);

  const filteredWarehouseProducts = useMemo(() => {
    const q = warehouseProductSearch.trim().toLowerCase();
    if (!q) return myWarehouseProducts.slice(0, 50);
    return myWarehouseProducts
      .filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
      .slice(0, 50);
  }, [myWarehouseProducts, warehouseProductSearch]);

  /** منتجات غير متوفرة في مستودع الموظف — سبق التعامل معها (بيع/سحب) ولم يعد رصيدها */
  const unavailableSupplyProducts = useMemo(() => {
    const inStockIds = new Set(myWarehouseProducts.map((p) => p.id));
    if (isAdmin) {
      return products
        .filter((p) => (p.stock ?? 0) <= 0)
        .map((p) => ({
          id: String(p.id),
          name: p.name,
          availableStock: 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ar"));
    }

    const candidateIds = new Map<string, string>();
    for (const ew of myEmployeeWarehouses) {
      for (const p of ew.products ?? []) {
        const pid = String(p.productId ?? "");
        if (!pid || pid.startsWith("ext:") || inStockIds.has(pid)) continue;
        const catalog = products.find((pr) => String(pr.id) === pid);
        const name =
          p.nameAr || p.nameEn || p.name || catalog?.name || pid;
        if (!candidateIds.has(pid)) candidateIds.set(pid, name);
      }
    }

    return Array.from(candidateIds.entries())
      .map(([id, name]) => ({ id, name, availableStock: 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  }, [isAdmin, myWarehouseProducts, myEmployeeWarehouses, products]);

  const filteredSupplyProducts = useMemo(() => {
    const q = warehouseProductSearch.trim().toLowerCase();
    if (!q) return unavailableSupplyProducts.slice(0, 50);
    return unavailableSupplyProducts
      .filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
      .slice(0, 50);
  }, [unavailableSupplyProducts, warehouseProductSearch]);

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: String(c.id),
        label: c.shopName ? `${c.name} (${c.shopName})` : c.name,
        hint: c.phone || undefined,
      })),
    [customers]
  );

  const resetCreateForm = () => {
    setSelectedCustomerId("");
    setWarehouseProductSearch("");
    setWarehouseLines([]);
    setNewRequest({
      customerName: "",
      customerPhone: "",
      productDescription: "",
      quantity: "",
      notes: "",
    });
    setImageFiles([]);
    setRequestType(null);
  };

  const stockPickerProducts = useMemo(() => {
    return sellerProducts
      .filter((sp) => (sp.availableStock ?? 0) > 0)
      .map((sp) => {
        const catalog = products.find((p) => String(p.id) === String(sp.id));
        return {
          id: String(sp.id),
          name: sp.name || catalog?.name || sp.id,
          price: Number(sp.price ?? catalog?.price ?? 0),
          cost: Number(sp.cost ?? catalog?.cost ?? 0),
          availableStock: sp.availableStock ?? 0,
        };
      });
  }, [sellerProducts, products]);

  const filteredPickerProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return stockPickerProducts.slice(0, 40);
    return stockPickerProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [stockPickerProducts, productSearch]);

  const invoiceTotal = useMemo(() => lineTotal(invoiceLines), [invoiceLines]);

  const createMutation = useMutation({
    mutationFn: createCustomerRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
      setIsAddDialogOpen(false);
      setIsTypeChoiceOpen(false);
      resetCreateForm();
      toast({
        title: t("تمت الإضافة", "Added Successfully"),
        description: t("تم إضافة الطلب بنجاح", "Request added successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description:
          error instanceof Error
            ? error.message
            : t("حدث خطأ أثناء إضافة الطلب", "Error adding request"),
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<CustomerRequest> }) =>
      updateCustomerRequest(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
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
        description:
          error instanceof Error
            ? error.message
            : t("حدث خطأ أثناء تحديث الطلب", "Error updating request"),
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteCustomerRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
      toast({
        title: t("تم الحذف", "Deleted Successfully"),
        description: t("تم حذف الطلب بنجاح", "Request deleted successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description:
          error instanceof Error
            ? error.message
            : t("حدث خطأ أثناء حذف الطلب", "Error deleting request"),
        variant: "destructive",
      });
    },
  });

  const prepareMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof prepareCustomerRequestInvoice>[1];
    }) => prepareCustomerRequestInvoice(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
      setPreparingRequest(null);
      setInvoiceLines([]);
      setProductSearch("");
      toast({
        title: t("تم الإرسال", "Sent"),
        description: t(
          "تم إرسال الطلبية للموافقة",
          "Order sent for approval"
        ),
      });
    },
    onError: (error: Error) => {
      toast({
        title: t("خطأ", "Error"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof approveCustomerRequest>[1];
    }) => approveCustomerRequest(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      setApprovingRequest(null);
      setInvoiceLines([]);
      setRejectionReason("");
      toast({
        title: t("تمت الموافقة", "Approved"),
        description: t("تمت الموافقة على الطلب وخصم المخزون", "Request approved and stock deducted"),
      });
    },
    onError: (error: Error) => {
      toast({
        title: t("خطأ", "Error"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      rejectCustomerRequest(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customerRequests"] });
      setApprovingRequest(null);
      setRejectionReason("");
      toast({
        title: t("تم الرفض", "Rejected"),
        description: t("تم رفض الطلب", "Request rejected"),
      });
    },
    onError: (error: Error) => {
      toast({
        title: t("خطأ", "Error"),
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const filteredRequests = requests.filter(
    (r) =>
      (canEditRequests || canDeleteRequests || r.requestedBy === user?.name) &&
      (r.id.includes(searchQuery) ||
        r.customerName.includes(searchQuery) ||
        r.productDescription.includes(searchQuery))
  );

  const matchCountForDescription = useCallback(
    (description: string) => countMatchingProducts(description, mySellerProducts),
    [mySellerProducts]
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

  const handleCustomerSelect = (customerId: string) => {
    setSelectedCustomerId(customerId);
    const customer = customers.find((c) => String(c.id) === customerId);
    if (customer) {
      setNewRequest((prev) => ({
        ...prev,
        customerName: customer.name,
        customerPhone: customer.phone || "",
      }));
    }
  };

  const addWarehouseProduct = (product: (typeof myWarehouseProducts)[0]) => {
    setWarehouseLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.availableStock) {
          toast({
            title: t("الحد الأقصى", "Maximum"),
            description: t(`المتاح: ${product.availableStock}`, `Available: ${product.availableStock}`),
            variant: "destructive",
          });
          return prev;
        }
        return prev.map((l) =>
          l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          lineKey: newLineKey(),
          productId: product.id,
          productName: product.name,
          quantity: 1,
          availableStock: product.availableStock,
        },
      ];
    });
  };

  const updateWarehouseLineQty = (lineKey: string, quantity: number, unlimited = false) => {
    setWarehouseLines((prev) =>
      prev.map((l) => {
        if (l.lineKey !== lineKey) return l;
        const qty = unlimited
          ? Math.max(1, quantity)
          : Math.max(1, Math.min(quantity, l.availableStock));
        return { ...l, quantity: qty };
      })
    );
  };

  const removeWarehouseLine = (lineKey: string) => {
    setWarehouseLines((prev) => prev.filter((l) => l.lineKey !== lineKey));
  };

  const handleAddRequest = async () => {
    if (createMutation.isPending) return;

    const needsCustomer = requestType !== "supply_request";
    if (needsCustomer && (!selectedCustomerId || !newRequest.customerName.trim())) {
      toast({
        title: t("خطأ", "Error"),
        description: t("يرجى اختيار العميل", "Please select a customer"),
        variant: "destructive",
      });
      return;
    }

    let imageUrls: string[] | undefined = undefined;
    if (imageFiles.length > 0) {
      const urls = await Promise.all(imageFiles.map(fileToDataUrl));
      if (urls.length > 0) imageUrls = urls;
    }

    const customerName =
      newRequest.customerName.trim() ||
      (requestType === "supply_request"
        ? t(`طلب توفير — ${user?.name || user?.username || "موظف"}`, `Supply request — ${user?.name || user?.username || "employee"}`)
        : "");
    const customerPhone = newRequest.customerPhone || "";

    if (requestType === "warehouse" || requestType === "supply_request") {
      if (warehouseLines.length === 0) {
        toast({
          title: t("خطأ", "Error"),
          description: t("يجب اختيار منتج واحد على الأقل", "Select at least one product"),
          variant: "destructive",
        });
        return;
      }
      const description = warehouseLines
        .map((l) => `${l.productName} × ${l.quantity}`)
        .join("، ");
      const totalQty = warehouseLines.reduce((sum, l) => sum + l.quantity, 0);
      const isSupply = requestType === "supply_request";
      createMutation.mutate({
        customerName,
        customerPhone,
        productDescription: isSupply
          ? t(`طلب توفير: ${description}`, `Supply request: ${description}`)
          : t(`من مستودع: ${description}`, `From warehouse: ${description}`),
        quantity: totalQty,
        notes: newRequest.notes || undefined,
        imageUrls,
        date: new Date().toLocaleString("ar-JO"),
        status: "معلق",
        requestedBy: user?.name || "Unknown",
        requestType: isSupply ? "supply_request" : "warehouse",
        preparedProducts: warehouseLines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          quantity: l.quantity,
          price: 0,
          cost: 0,
        })),
      });
      return;
    }

    const qty = Math.max(1, parseInt(newRequest.quantity) || 1);
    if (!newRequest.productDescription.trim()) {
      toast({
        title: t("خطأ", "Error"),
        description: t("وصف المنتج مطلوب", "Product description is required"),
        variant: "destructive",
      });
      return;
    }
    createMutation.mutate({
      customerName,
      customerPhone,
      productDescription: newRequest.productDescription,
      quantity: qty,
      notes: newRequest.notes || undefined,
      imageUrls,
      date: new Date().toLocaleString("ar-JO"),
      status: "معلق",
      requestedBy: user?.name || "Unknown",
      requestType: "product_request",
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
      },
    });
  };

  const handleDeleteRequest = (id: string) => {
    if (
      confirm(
        t("هل أنت متأكد من حذف هذا الطلب؟", "Are you sure you want to delete this request?")
      )
    ) {
      deleteMutation.mutate(id);
    }
  };

  const handleStatusChange = (id: string, newStatus: CustomerRequest["status"]) => {
    if (newStatus === "تم التوفير" || newStatus === "لم يتم التوفير") {
      updateMutation.mutate({ id, data: { status: newStatus } });
      return;
    }
    if (newStatus === "ملغي") {
      const reason = window.prompt(
        t("سبب الإلغاء (اختياري)", "Cancellation reason (optional)") || ""
      );
      if (reason == null) return;
      updateMutation.mutate({
        id,
        data: {
          status: newStatus,
          rejectionReason: reason.trim() || t("—", "—"),
        },
      });
      return;
    }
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

  const openPrepareDialog = (request: CustomerRequest) => {
    setPreparingRequest(request);
    setInvoiceLines([]);
    setProductSearch("");
    setExternalName("");
    setExternalQty("1");
    setExternalPrice("");
  };

  const openApproveDialog = (request: CustomerRequest) => {
    setApprovingRequest(request);
    setInvoiceLines(parsePreparedProducts(request));
    setPaymentType("كاش");
    setPaidAmount("");
    setDueDate("");
    setRejectionReason("");
    setProductSearch("");
  };

  const addStockProduct = (product: (typeof stockPickerProducts)[0]) => {
    setInvoiceLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id && !l.isExternal);
      if (existing) {
        if (existing.quantity >= product.availableStock) {
          toast({
            title: t("الحد الأقصى", "Maximum"),
            description: t(`المتاح: ${product.availableStock}`, `Available: ${product.availableStock}`),
            variant: "destructive",
          });
          return prev;
        }
        return prev.map((l) =>
          l.lineKey === existing.lineKey ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          lineKey: newLineKey(),
          productId: product.id,
          productName: product.name,
          quantity: 1,
          price: product.price,
          cost: product.cost,
        },
      ];
    });
  };

  const addExternalLine = () => {
    const name = externalName.trim();
    const qty = Math.max(1, parseInt(externalQty) || 1);
    const price = parseFloat(externalPrice);
    if (!name) {
      toast({ title: t("اسم المنتج مطلوب", "Product name required"), variant: "destructive" });
      return;
    }
    if (!price || price <= 0) {
      toast({ title: t("السعر مطلوب", "Price required"), variant: "destructive" });
      return;
    }
    setInvoiceLines((prev) => [
      ...prev,
      {
        lineKey: newLineKey(),
        productId: `manual:${newLineKey()}`,
        productName: name,
        quantity: qty,
        price,
        cost: 0,
        isExternal: true,
      },
    ]);
    setExternalName("");
    setExternalQty("1");
    setExternalPrice("");
  };

  const updateLine = (lineKey: string, patch: Partial<InvoiceLineDraft>) => {
    setInvoiceLines((prev) =>
      prev.map((l) => (l.lineKey === lineKey ? { ...l, ...patch } : l))
    );
  };

  const removeLine = (lineKey: string) => {
    setInvoiceLines((prev) => prev.filter((l) => l.lineKey !== lineKey));
  };

  const handleSubmitPrepare = () => {
    if (!preparingRequest || prepareMutation.isPending) return;
    if (invoiceLines.length === 0) {
      toast({
        title: t("خطأ", "Error"),
        description: t("يجب اختيار منتج واحد على الأقل", "Select at least one product"),
        variant: "destructive",
      });
      return;
    }
    const total = lineTotal(invoiceLines);
    prepareMutation.mutate({
      id: preparingRequest.id,
      payload: {
        products: toPreparedPayload(invoiceLines),
        total,
        final_total: total,
        employeeId: effectiveEmployeeId || undefined,
        employeeName: preparingRequest.employeeName || user?.name,
      },
    });
  };

  const handleApprove = () => {
    if (!approvingRequest || approveMutation.isPending) return;
    if (invoiceLines.length === 0) {
      toast({
        title: t("خطأ", "Error"),
        description: t("لا توجد بنود في الفاتورة", "No invoice lines"),
        variant: "destructive",
      });
      return;
    }
    const total = lineTotal(invoiceLines);
    let paid = total;
    let remaining = 0;
    if (paymentType === "ذمة") {
      paid = Math.max(0, parseFloat(paidAmount) || 0);
      remaining = Math.max(0, total - paid);
      if (!dueDate) {
        toast({
          title: t("تاريخ الاستحقاق مطلوب", "Due date required"),
          variant: "destructive",
        });
        return;
      }
      if (paid > total) {
        toast({
          title: t("المبلغ المدفوع أكبر من الإجمالي", "Paid amount exceeds total"),
          variant: "destructive",
        });
        return;
      }
    }
    approveMutation.mutate({
      id: approvingRequest.id,
      payload: {
        paymentMethod: paymentMethodToApi(paymentType),
        paidAmount: paid,
        remainingAmount: remaining,
        dueDate: paymentType === "ذمة" ? dueDate : null,
        products: toPreparedPayload(invoiceLines),
        total,
        final_total: total,
      },
    });
  };

  const handleReject = () => {
    if (!approvingRequest || rejectMutation.isPending) return;
    const reason = rejectionReason.trim();
    if (!reason) {
      toast({
        title: t("سبب الرفض مطلوب", "Rejection reason required"),
        variant: "destructive",
      });
      return;
    }
    rejectMutation.mutate({ id: approvingRequest.id, reason });
  };

  const getRequestTypeLabel = (type?: string) => {
    switch (type) {
      case "warehouse":
        return t("من المستودع", "From warehouse");
      case "supply_request":
        return t("طلب توفير", "Supply request");
      case "product_request":
        return t("طلب بوصف", "Description request");
      default:
        return null;
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "معلق":
        return t("معلق", "Pending");
      case "قيد التوفير":
        return t("قيد التوفير", "In Progress");
      case "متوفر":
        return t("متوفر", "Available");
      case "ملغي":
        return t("ملغي", "Cancelled");
      case "بانتظار الموافقة":
        return t("بانتظار الموافقة", "Awaiting Approval");
      case "مكتمل":
        return t("مكتمل", "Completed");
      case "تم التوفير":
        return t("تم التوفير", "Provided");
      case "لم يتم التوفير":
        return t("لم يتم التوفير", "Not provided");
      default:
        return status;
    }
  };

  const canPrepareRequest = (request: CustomerRequest) => {
    if (request.status !== "معلق" && request.status !== "قيد التوفير") return false;
    return (
      canEditRequests ||
      String(request.employeeId) === String(user?.id) ||
      request.requestedBy === user?.name
    );
  };

  const renderInvoiceEditor = (mode: "prepare" | "approve") => (
    <div className="space-y-4">
      <div>
        <Label>{t("بحث منتج من المخزون", "Search stock products")}</Label>
        <Input
          value={productSearch}
          onChange={(e) => setProductSearch(e.target.value)}
          placeholder={t("ابحث بالاسم أو الرقم...", "Search by name or ID...")}
          className="mt-1"
        />
        <div className="mt-2 max-h-40 overflow-y-auto border rounded-lg divide-y">
          {filteredPickerProducts.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground text-center">
              {t("لا منتجات متاحة", "No available products")}
            </p>
          ) : (
            filteredPickerProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                className="w-full flex items-center justify-between gap-2 p-2 text-right hover:bg-muted/50 transition-colors"
                onClick={() => addStockProduct(p)}
              >
                <span className="text-sm font-medium truncate">{p.name}</span>
                <span className="text-xs text-muted-foreground shrink-0">
                  {t("متاح", "Avail")}: {p.availableStock} — {p.price} د.أ
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      {mode === "prepare" && (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 space-y-2">
          <Label>{t("منتج خارجي (يدوي)", "External product (manual)")}</Label>
          <Input
            value={externalName}
            onChange={(e) => setExternalName(e.target.value)}
            placeholder={t("اسم المنتج", "Product name")}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              min={1}
              value={externalQty}
              onChange={(e) => setExternalQty(e.target.value)}
              placeholder={t("الكمية", "Qty")}
            />
            <Input
              type="number"
              min={0}
              step="0.01"
              value={externalPrice}
              onChange={(e) => setExternalPrice(e.target.value)}
              placeholder={t("السعر", "Price")}
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={addExternalLine}>
            <Plus size={14} className="ml-1" />
            {t("إضافة منتج خارجي", "Add external product")}
          </Button>
        </div>
      )}

      {invoiceLines.length > 0 && (
        <div className="space-y-2">
          <Label>{t("بنود الفاتورة", "Invoice lines")}</Label>
          {invoiceLines.map((line) => (
            <div
              key={line.lineKey}
              className={`flex flex-wrap items-center gap-2 p-2 rounded-lg border ${
                line.isExternal ? "border-amber-500/40 bg-amber-50/30 dark:bg-amber-950/20" : "border-border"
              }`}
            >
              <span className="flex-1 min-w-[120px] text-sm font-medium">{line.productName}</span>
              <Input
                type="number"
                min={1}
                className="w-20 h-8"
                value={line.quantity}
                onChange={(e) =>
                  updateLine(line.lineKey, { quantity: Math.max(1, parseInt(e.target.value) || 1) })
                }
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                className="w-24 h-8"
                value={line.price}
                disabled={mode === "prepare" && !canEditPrices}
                onChange={(e) =>
                  updateLine(line.lineKey, { price: Math.max(0, parseFloat(e.target.value) || 0) })
                }
              />
              <span className="text-sm text-muted-foreground w-16 text-left">
                {(line.quantity * line.price).toFixed(2)}
              </span>
              <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeLine(line.lineKey)}>
                <X size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-between items-center p-3 rounded-lg bg-primary/5 border border-primary/20">
        <span className="font-semibold">{t("الإجمالي", "Total")}</span>
        <span className="text-xl font-bold text-primary">{invoiceTotal.toFixed(2)} د.أ</span>
      </div>
    </div>
  );

  if (isLoading) {
    return <div className="p-8 text-center">{t("جاري التحميل...", "Loading...")}</div>;
  }

  return (
    <div className="app-page-root space-y-4 sm:space-y-6 animate-fade-in">
      <div className="mobile-page-header">
        <div className="mobile-page-header-row">
          <div className="mobile-page-header-brand">
            <div className="mobile-page-icon group bg-gradient-to-br from-pink-500 to-rose-400">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <FileText size={22} className="text-white relative z-10 sm:hidden" />
              <FileText size={28} className="text-white relative z-10 hidden sm:block" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-400 opacity-30 blur-lg -z-10" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-foreground">
                {t("طلبات العملاء", "Customer Requests")}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 sm:mt-1">
                {t(
                  "إدارة طلبات توفير المنتجات للعملاء",
                  "Manage product sourcing requests for customers"
                )}
              </p>
            </div>
          </div>

          {canCreateRequests && (
            <Button className="gap-2 w-full sm:w-auto shrink-0" onClick={() => setIsTypeChoiceOpen(true)}>
              <Plus size={20} />
              {t("طلب جديد", "New Request")}
            </Button>
          )}
        </div>
      </div>

        {/* Step 1: choose request type */}
        <Dialog open={isTypeChoiceOpen} onOpenChange={setIsTypeChoiceOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{t("طلب جديد", "New Request")}</DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 mt-2">
              <Button
                variant="outline"
                className="h-auto py-4 flex flex-col items-start gap-1 text-start"
                onClick={() => {
                  resetCreateForm();
                  setRequestType("warehouse");
                  setIsTypeChoiceOpen(false);
                  setIsAddDialogOpen(true);
                }}
              >
                <span className="font-semibold flex items-center gap-2">
                  <Package size={18} />
                  {isAdmin
                    ? t("من المخزون الرئيسي", "From main warehouse")
                    : t("من مستودعك", "From your warehouse")}
                </span>
                <span className="text-xs text-muted-foreground font-normal">
                  {isAdmin
                    ? t("اختيار عميل ومنتجات من المخزون الرئيسي", "Select customer and products from main stock")
                    : t("اختيار عميل ومنتجات من مخزونك", "Select customer and products from your stock")}
                </span>
              </Button>
              <Button
                variant="outline"
                className="h-auto py-4 flex flex-col items-start gap-1 text-start"
                onClick={() => {
                  resetCreateForm();
                  setRequestType("supply_request");
                  setIsTypeChoiceOpen(false);
                  setIsAddDialogOpen(true);
                }}
              >
                <span className="font-semibold flex items-center gap-2">
                  <PackageX size={18} />
                  {t("طلب توفير منتج", "Request product supply")}
                </span>
                <span className="text-xs text-muted-foreground font-normal">
                  {t(
                    "منتجات غير متوفرة في مستودعك — طلب من الإدارة لتوفيرها",
                    "Out-of-stock products — ask admin to supply them"
                  )}
                </span>
              </Button>
              <Button
                variant="outline"
                className="h-auto py-4 flex flex-col items-start gap-1 text-start"
                onClick={() => {
                  resetCreateForm();
                  setRequestType("product_request");
                  setIsTypeChoiceOpen(false);
                  setIsAddDialogOpen(true);
                }}
              >
                <span className="font-semibold flex items-center gap-2">
                  <FileText size={18} />
                  {t("طلب تقديم لمنتج", "Product request submission")}
                </span>
                <span className="text-xs text-muted-foreground font-normal">
                  {t("طلب منتج بوصف وكمية — دفتر ملاحظات", "Request a product by description — notes book")}
                </span>
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Step 2: create form */}
        <Dialog
          open={isAddDialogOpen}
          onOpenChange={(open) => {
            setIsAddDialogOpen(open);
            if (!open) {
              setEditingRequest(null);
              resetCreateForm();
            }
          }}
        >
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingRequest
                  ? t("تعديل طلب", "Edit Request")
                  : requestType === "warehouse"
                    ? isAdmin
                      ? t("طلب من المخزون الرئيسي", "Order from main warehouse")
                      : t("طلب من مستودعك", "Order from your warehouse")
                    : requestType === "supply_request"
                      ? t("طلب توفير منتج", "Request product supply")
                      : t("طلب تقديم لمنتج", "Product request submission")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 mt-4">
              <div>
                <Label>
                  {requestType === "supply_request"
                    ? t("العميل (اختياري)", "Customer (optional)")
                    : t("العميل", "Customer")}
                </Label>
                {editingRequest ? (
                  <Input value={newRequest.customerName} readOnly className="mt-1 bg-muted" />
                ) : (
                  <SearchableSelect
                    className="mt-1"
                    value={selectedCustomerId}
                    onValueChange={handleCustomerSelect}
                    placeholder={t("اختر العميل...", "Select customer...")}
                    searchPlaceholder={t("ابحث عن عميل...", "Search customer...")}
                    emptyText={t("لا يوجد عملاء", "No customers")}
                    options={customerOptions}
                  />
                )}
                {newRequest.customerPhone && (
                  <p className="text-xs text-muted-foreground mt-1" dir="ltr">
                    {newRequest.customerPhone}
                  </p>
                )}
              </div>

              {requestType === "warehouse" && !editingRequest && (
                <>
                  <div>
                    <Label>
                      {isAdmin
                        ? t("منتجات من المخزون الرئيسي", "Products from main warehouse")
                        : t("منتجات من مستودعك", "Products from your warehouse")}
                    </Label>
                    <Input
                      className="mt-1"
                      value={warehouseProductSearch}
                      onChange={(e) => setWarehouseProductSearch(e.target.value)}
                      placeholder={t("ابحث عن منتج...", "Search product...")}
                    />
                    <div className="mt-2 max-h-40 overflow-y-auto border rounded-lg divide-y">
                      {filteredWarehouseProducts.length === 0 ? (
                        <p className="p-3 text-sm text-muted-foreground text-center">
                          {t("لا منتجات متاحة", "No available products")}
                        </p>
                      ) : (
                        filteredWarehouseProducts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className="w-full flex items-center justify-between gap-2 p-2 text-right hover:bg-muted/50 transition-colors"
                            onClick={() => addWarehouseProduct(p)}
                          >
                            <span className="text-sm font-medium truncate">{p.name}</span>
                            <span className="text-xs text-muted-foreground shrink-0">
                              {t("متاح", "Avail")}: {p.availableStock}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                  {warehouseLines.length > 0 && (
                    <div className="space-y-2">
                      <Label>{t("المنتجات المختارة", "Selected products")}</Label>
                      {warehouseLines.map((line) => (
                        <div key={line.lineKey} className="flex items-center gap-2 p-2 rounded-lg border">
                          <span className="flex-1 text-sm font-medium truncate">{line.productName}</span>
                          <Input
                            type="number"
                            min={1}
                            max={line.availableStock}
                            className="w-20 h-8"
                            value={line.quantity}
                            onChange={(e) =>
                              updateWarehouseLineQty(line.lineKey, parseInt(e.target.value) || 1)
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            onClick={() => removeWarehouseLine(line.lineKey)}
                          >
                            <X size={14} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {requestType === "supply_request" && !editingRequest && (
                <>
                  <p className="text-xs text-muted-foreground rounded-lg border bg-muted/30 p-2">
                    {t(
                      "اختر منتجات نفدت من مستودعك (أو من المخزون الرئيسي للأدمن) ليطلب الإدارة توفيرها لك.",
                      "Pick products out of stock in your warehouse so admin can supply them."
                    )}
                  </p>
                  <div>
                    <Label>{t("منتجات غير متوفرة", "Unavailable products")}</Label>
                    <Input
                      className="mt-1"
                      value={warehouseProductSearch}
                      onChange={(e) => setWarehouseProductSearch(e.target.value)}
                      placeholder={t("ابحث عن منتج...", "Search product...")}
                    />
                    <div className="mt-2 max-h-40 overflow-y-auto border rounded-lg divide-y">
                      {filteredSupplyProducts.length === 0 ? (
                        <p className="p-3 text-sm text-muted-foreground text-center">
                          {t("لا منتجات غير متوفرة", "No out-of-stock products")}
                        </p>
                      ) : (
                        filteredSupplyProducts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className="w-full flex items-center justify-between gap-2 p-2 text-right hover:bg-muted/50 transition-colors"
                            onClick={() => addWarehouseProduct(p)}
                          >
                            <span className="text-sm font-medium truncate">{p.name}</span>
                            <span className="text-xs text-amber-600 dark:text-amber-400 shrink-0">
                              {t("غير متوفر", "Out of stock")}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                  {warehouseLines.length > 0 && (
                    <div className="space-y-2">
                      <Label>{t("الكميات المطلوبة", "Quantities requested")}</Label>
                      {warehouseLines.map((line) => (
                        <div key={line.lineKey} className="flex items-center gap-2 p-2 rounded-lg border">
                          <span className="flex-1 text-sm font-medium truncate">{line.productName}</span>
                          <Input
                            type="number"
                            min={1}
                            className="w-20 h-8"
                            value={line.quantity}
                            onChange={(e) =>
                              updateWarehouseLineQty(line.lineKey, parseInt(e.target.value) || 1, true)
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            onClick={() => removeWarehouseLine(line.lineKey)}
                          >
                            <X size={14} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {(requestType === "product_request" || editingRequest) && (
                <>
                  <div>
                    <Label>{t("وصف المنتج المطلوب", "Requested Product Description")}</Label>
                    <Textarea
                      value={newRequest.productDescription}
                      onChange={(e) =>
                        setNewRequest({ ...newRequest, productDescription: e.target.value })
                      }
                      placeholder={t(
                        "اكتب وصف تفصيلي للمنتج المطلوب...",
                        "Write a detailed description of the requested product..."
                      )}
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
                        if (v === "" || v === "-")
                          return setNewRequest({ ...newRequest, quantity: v });
                        const n = parseInt(v, 10);
                        setNewRequest({
                          ...newRequest,
                          quantity: !isNaN(n) && n < 1 ? "1" : v,
                        });
                      }}
                      placeholder="1"
                    />
                  </div>
                </>
              )}

              <div>
                <Label>{t("ملاحظات (اختياري)", "Notes (optional)")}</Label>
                <Textarea
                  value={newRequest.notes}
                  onChange={(e) => setNewRequest({ ...newRequest, notes: e.target.value })}
                  placeholder={t("أي ملاحظات...", "Any notes...")}
                />
              </div>
              <div>
                <Label>{t("صور (اختياري)", "Images (optional)")}</Label>
                <Input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => handleImageFilesChange(e.target.files)}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t(
                    `الحد الأقصى لكل صورة ${MAX_UPLOAD_SIZE_MB}MB`,
                    `Maximum size per image is ${MAX_UPLOAD_SIZE_MB}MB`
                  )}
                </p>
                {imageFiles.length > 0 ? (
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("عدد الصور المحددة:", "Selected images:")} {imageFiles.length}
                  </p>
                ) : null}
              </div>
              <Button
                onClick={editingRequest ? handleUpdateRequest : handleAddRequest}
                className="w-full"
                disabled={
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  (!editingRequest &&
                    ((requestType !== "supply_request" && !selectedCustomerId) ||
                      ((requestType === "warehouse" || requestType === "supply_request") &&
                        warehouseLines.length === 0) ||
                      (requestType === "product_request" &&
                        (!newRequest.productDescription || !newRequest.quantity))))
                }
              >
                {createMutation.isPending || updateMutation.isPending
                  ? t("جاري الحفظ...", "Saving...")
                  : editingRequest
                    ? t("حفظ التعديلات", "Save Changes")
                    : t("إنشاء الطلب", "Create Request")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

      <div className="relative w-full max-w-none sm:max-w-md">
        <Search
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          size={20}
        />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t(
            "البحث برقم الطلب أو اسم العميل...",
            "Search by request number or customer name..."
          )}
          className="pr-10"
        />
      </div>

      <div className="mobile-stat-grid">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الطلبات", "Total")}</p>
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
                {requests.filter((r) => r.status === "معلق").length}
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
                {requests.filter((r) => r.status === "قيد التوفير").length}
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
              <p className="text-sm text-muted-foreground">
                {t("بانتظار الموافقة", "Awaiting Approval")}
              </p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter((r) => r.status === "بانتظار الموافقة").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-orange-500/10 text-orange-600">
              <ClipboardCheck size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("مكتمل", "Completed")}</p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter((r) => r.status === "مكتمل").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-success/10 text-success">
              <Check size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("ملغي", "Cancelled")}</p>
              <p className="text-2xl font-bold mt-1">
                {requests.filter((r) => r.status === "ملغي").length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive">
              <X size={24} />
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {filteredRequests.map((request) => {
          const matchCount = matchCountForDescription(request.productDescription);
          const preparedLines = parsePreparedProducts(request);

          return (
            <div
              key={request.id}
              className="glass-card rounded-xl overflow-hidden border border-border/50"
            >
              <div className="p-3 sm:p-4 md:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-base sm:text-lg break-all">{request.id}</h3>
                      <Badge
                        variant="outline"
                        className={STATUS_COLORS[request.status] || ""}
                      >
                        {getStatusLabel(request.status)}
                      </Badge>
                      {request.linkedSaleId && (
                        <Badge variant="outline" className="gap-1">
                          <Link2 size={12} />
                          {t("فاتورة", "Sale")} #{request.linkedSaleId}
                        </Badge>
                      )}
                      {getRequestTypeLabel(request.requestType) && (
                        <Badge variant="outline" className="text-xs">
                          {getRequestTypeLabel(request.requestType)}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">{request.date}</p>
                  </div>

                  <div className="mobile-action-grid">
                    {(canEditRequests || request.requestedBy === user?.name) && (
                      <Button variant="ghost" size="icon" onClick={() => openEditDialog(request)}>
                        <Edit size={16} className="text-muted-foreground hover:text-primary" />
                      </Button>
                    )}
                    {canDeleteRequests && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteRequest(request.id)}
                      >
                        <Trash2 size={16} className="text-destructive" />
                      </Button>
                    )}
                    {request.status === "معلق" &&
                      (canEditRequests || request.requestedBy === user?.name) &&
                      (request.requestType === "warehouse" ||
                        request.requestType === "supply_request" ||
                        request.requestType === "product_request" ||
                        !request.requestType) && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1 text-success hover:text-success"
                          onClick={() => handleStatusChange(request.id, "تم التوفير")}
                          disabled={updateMutation.isPending}
                        >
                          <Check size={16} />
                          {t("تم توفيرها", "Provided")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleStatusChange(request.id, "لم يتم التوفير")}
                          disabled={updateMutation.isPending}
                        >
                          {t("لم يتم توفيرها", "Not provided")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleStatusChange(request.id, "ملغي")}
                          disabled={updateMutation.isPending}
                        >
                          <X size={16} />
                          {t("إلغاء", "Cancel")}
                        </Button>
                      </>
                    )}
                    {request.status === "بانتظار الموافقة" && canApprove && (
                      <Button
                        variant="default"
                        size="sm"
                        className="gap-1"
                        onClick={() => openApproveDialog(request)}
                      >
                        <ClipboardCheck size={16} />
                        {t("مراجعة والموافقة", "Review & Approve")}
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-lg bg-muted/30 border border-border/50 mb-4">
                  <div className="flex items-center gap-3">
                    <User size={18} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm text-muted-foreground">{t("العميل", "Customer")}</p>
                      <p className="font-medium">{request.customerName}</p>
                      <p className="text-sm text-muted-foreground" dir="ltr">
                        {request.customerPhone}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {t("مقدم الطلب", "Requested By")}
                    </p>
                    <p className="font-medium">{request.requestedBy}</p>
                    {request.employeeName && (
                      <p className="text-sm text-muted-foreground">
                        {t("الموظف", "Employee")}: {request.employeeName}
                      </p>
                    )}
                  </div>
                </div>

                <div className="p-3 sm:p-4 rounded-lg bg-primary/5 border border-primary/10">
                  <div className="mobile-card-meta">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-muted-foreground">
                        {t("المنتج المطلوب", "Requested Product")}
                      </p>
                      <p className="font-medium text-base sm:text-lg mt-1 break-words">{request.productDescription}</p>
                      {matchCount > 0 && (
                        <p className="text-xs text-primary mt-1">
                          {t(
                            `${matchCount} منتج مطابق في مخزونك`,
                            `${matchCount} matching product(s) in your stock`
                          )}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 sm:bg-transparent sm:px-0 sm:py-0">
                      <p className="text-sm text-muted-foreground">{t("الكمية", "Quantity")}</p>
                      <p className="font-bold text-lg sm:text-xl text-primary">{request.quantity}</p>
                    </div>
                  </div>

                  {request.notes && (
                    <div className="mt-3 pt-3 border-t border-primary/10">
                      <p className="text-sm text-muted-foreground">{t("ملاحظات", "Notes")}:</p>
                      <p className="text-foreground mt-1">{request.notes}</p>
                    </div>
                  )}

                  {request.status === "ملغي" && request.rejectionReason && (
                    <div className="mt-3 pt-3 border-t border-destructive/20">
                      <p className="text-sm text-destructive font-medium">
                        {t("سبب الرفض", "Rejection reason")}:
                      </p>
                      <p className="text-foreground mt-1">{request.rejectionReason}</p>
                    </div>
                  )}

                  {preparedLines.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-primary/10">
                        <p className="text-sm text-muted-foreground mb-2">
                          {t("المنتجات", "Products")}:
                        </p>
                        <div className="space-y-1">
                          {preparedLines.map((line) => (
                            <div
                              key={line.lineKey}
                              className="flex justify-between text-sm gap-2"
                            >
                              <span>{line.productName}</span>
                              <span className="text-muted-foreground shrink-0">
                                {line.price > 0
                                  ? `${line.quantity} × ${line.price} = ${(line.quantity * line.price).toFixed(2)} د.أ`
                                  : `${line.quantity}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {request.imageUrls && request.imageUrls.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-primary/10">
                      <p className="text-sm text-muted-foreground mb-3">
                        {t("صور مرفقة", "Attached Images")}
                      </p>
                      <div className="flex flex-wrap gap-3">
                        {request.imageUrls.map((url, idx) => (
                          <a
                            key={idx}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="block rounded-lg overflow-hidden border border-border/50 hover:border-primary/50 transition-colors"
                          >
                            <img
                              src={url}
                              alt={`${request.id}-img-${idx}`}
                              className={`object-cover ${
                                request.imageUrls!.length === 1
                                  ? "w-28 h-28 md:w-36 md:h-36"
                                  : "w-20 h-20 md:w-24 md:h-24"
                              }`}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = "none";
                              }}
                            />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog
        open={!!preparingRequest}
        onOpenChange={(open) => {
          if (!open) {
            setPreparingRequest(null);
            setInvoiceLines([]);
            setProductSearch("");
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("تجهيز الطلبية", "Prepare Order")} — {preparingRequest?.id}
            </DialogTitle>
          </DialogHeader>
          {preparingRequest && (
            <div className="space-y-4 mt-2">
              <div className="text-sm text-muted-foreground">
                <p>
                  {t("العميل", "Customer")}: {preparingRequest.customerName}
                </p>
                <p>{preparingRequest.productDescription}</p>
              </div>
              {renderInvoiceEditor("prepare")}
              <Button
                className="w-full gap-2"
                onClick={handleSubmitPrepare}
                disabled={prepareMutation.isPending || invoiceLines.length === 0}
              >
                <Send size={16} />
                {prepareMutation.isPending
                  ? t("جاري الإرسال...", "Sending...")
                  : t("إرسال للموافقة", "Send for Approval")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!approvingRequest}
        onOpenChange={(open) => {
          if (!open) {
            setApprovingRequest(null);
            setInvoiceLines([]);
            setRejectionReason("");
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("مراجعة الطلب", "Review Request")} — {approvingRequest?.id}
            </DialogTitle>
          </DialogHeader>
          {approvingRequest && (
            <div className="space-y-4 mt-2">
              <div className="text-sm text-muted-foreground">
                <p>
                  {t("العميل", "Customer")}: {approvingRequest.customerName}
                </p>
                {approvingRequest.linkedSaleId && (
                  <p>
                    {t("فاتورة مرتبطة", "Linked sale")}: #{approvingRequest.linkedSaleId}
                  </p>
                )}
              </div>

              {renderInvoiceEditor("approve")}

              <div>
                <Label className="text-sm font-semibold mb-2 block">
                  {t("طريقة الدفع", "Payment method")}
                </Label>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { key: "كاش" as const, icon: Banknote },
                      { key: "فيزا" as const, icon: CreditCard },
                      { key: "محفظة" as const, icon: Wallet },
                      { key: "ذمة" as const, icon: CreditCard },
                    ] as const
                  ).map(({ key, icon: Icon }) => (
                    <Button
                      key={key}
                      type="button"
                      variant={paymentType === key ? "default" : "outline"}
                      className="h-9 flex-col gap-0.5 px-1"
                      onClick={() => setPaymentType(key)}
                    >
                      <Icon size={14} />
                      <span className="text-[10px]">{key}</span>
                    </Button>
                  ))}
                </div>

                {paymentType === "ذمة" && (
                  <div className="mt-2 space-y-2">
                    <div>
                      <Label className="text-xs">{t("المبلغ المدفوع", "Paid amount")}</Label>
                      <Input
                        type="number"
                        min={0}
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder={t("المبلغ المدفوع", "Paid amount")}
                        className="h-8 text-sm"
                      />
                      {paidAmount && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {t("المتبقي", "Remaining")}:{" "}
                          <span className="font-semibold text-warning">
                            {Math.max(0, invoiceTotal - (parseFloat(paidAmount) || 0)).toFixed(2)}{" "}
                            د.أ
                          </span>
                        </p>
                      )}
                    </div>
                    <div>
                      <Label className="text-xs">{t("تاريخ الاستحقاق", "Due date")}</Label>
                      <Input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  className="flex-1 gap-1"
                  onClick={handleApprove}
                  disabled={approveMutation.isPending}
                >
                  <Check size={16} />
                  {approveMutation.isPending
                    ? t("جاري الموافقة...", "Approving...")
                    : t("موافقة", "Approve")}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={handleReject}
                  disabled={rejectMutation.isPending}
                >
                  {rejectMutation.isPending
                    ? t("جاري الرفض...", "Rejecting...")
                    : t("رفض", "Reject")}
                </Button>
              </div>

              <div>
                <Label className="text-xs">{t("سبب الرفض (مطلوب للرفض)", "Rejection reason")}</Label>
                <Textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder={t("اكتب سبب الرفض...", "Enter rejection reason...")}
                  rows={2}
                />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
