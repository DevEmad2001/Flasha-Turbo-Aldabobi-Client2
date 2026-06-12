import { useState, useRef, useMemo } from "react";
import { Plus, Search, Filter, History, Edit, Trash2, Package, Loader2, FolderPlus, Upload, RefreshCw, ImageIcon, X, FileSpreadsheet, FileText, LayoutGrid, Table as TableIcon, Download, ChevronDown, AlertTriangle, Camera, Scan, Type } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import { extractProductNameFromOcr } from "@/lib/ocrProductName";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProducts, createProduct, updateProduct, deleteProduct, getProductHistory, type Product, type ProductHistoryItem } from "@/api/products";
import { createDamageFromProduct } from "@/api/damageRecords";
import { Textarea } from "@/components/ui/textarea";
import { getCategories, createCategory, deleteCategory } from "@/api/categories";
import { toast } from "sonner";
import VersionInput from "@/components/VersionInput";
import BarcodeScannerModal from "@/components/BarcodeScannerModal";
import TextOcrModal from "@/components/TextOcrModal";
import { ProductImageCarousel } from "@/components/ProductImageCarousel";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ensureTajawalFont } from "@/lib/pdf-fonts";
import { pdfArabic } from "@/lib/pdf-arabic";
import { exportExcelFile } from "@/lib/exportExcel";
import { MAX_IMAGE_UPLOAD_MB } from "@/api/uploadErrors";

// Default categories are now fetched from backend
// const defaultCategories = ["شاشات", "بطاريات", "شواحن", "كابلات", "أكسسوارات", "قطع غيار"];

// Default placeholder images for products
const defaultProductImages = [
  "/placeholder.svg",
];

const MAX_UPLOAD_SIZE_MB = MAX_IMAGE_UPLOAD_MB;
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;

// Generate random barcode (8-13 digits)
const generateBarcode = (): string => {
  const length = Math.floor(Math.random() * 6) + 8; // 8-13 digits
  let barcode = '';
  for (let i = 0; i < length; i++) {
    barcode += Math.floor(Math.random() * 10);
  }
  return barcode;
};

// Stable default image per product (no flickering)
const getStableDefaultImage = (seed: string): string => {
  const hash = Math.abs(
    (seed || "").split("").reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
  );
  return defaultProductImages[hash % defaultProductImages.length];
};

export default function Products() {
  const { language } = useLanguage();
  const uploadTooLargeText =
    language === "ar"
      ? `حجم الصورة كبير جداً. الحد الأقصى ${MAX_UPLOAD_SIZE_MB}MB`
      : `Image is too large. Maximum size is ${MAX_UPLOAD_SIZE_MB}MB`;

  const { user, hasPermission } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canCreateProducts = isAdmin || hasPermission('manage_products') || hasPermission('create_products');
  const canEditProducts = isAdmin || hasPermission('manage_products') || hasPermission('edit_products');
  const canDeleteProducts = isAdmin || hasPermission('manage_products') || hasPermission('delete_products');
  const canDamageProducts =
    isAdmin || hasPermission('manage_damage_warehouse') || hasPermission('manage_products');
  const canCreateCategories = isAdmin || hasPermission('manage_products') || hasPermission('manage_categories') || hasPermission('create_categories');
  const t = translations.productsPage;
  const tc = translations.common;
  const isRTL = language === 'ar';

  const queryClient = useQueryClient();
  // const [categories, setCategories] = useState<string[]>(defaultCategories); // Replaced by API
  const { data: apiCategories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: getCategories,
  });

  const categories = useMemo(() => {
    if (apiCategories.length === 0) return [];
    return apiCategories.map(c => c.name);
  }, [apiCategories]);

  const createCategoryMutation = useMutation({
    mutationFn: createCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      toast.success(isRTL ? "تم إضافة الفئة بنجاح" : "Category added successfully");
      setIsCategoryDialogOpen(false);
      setNewCategoryName("");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (isRTL ? "حدث خطأ أثناء إضافة الفئة" : "Error adding category"));
    }
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: deleteCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      toast.success(isRTL ? "تم حذف الفئة بنجاح" : "Category deleted successfully");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : (isRTL ? "حدث خطأ أثناء حذف الفئة" : "Error deleting category"));
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isHistoryDialogOpen, setIsHistoryDialogOpen] = useState(false);
  const [isDamageDialogOpen, setIsDamageDialogOpen] = useState(false);
  const [damageQuantity, setDamageQuantity] = useState("");
  const [damageReason, setDamageReason] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');

  // File input refs
  const addImageInputRef = useRef<HTMLInputElement>(null);
  const editImageInputRef = useRef<HTMLInputElement>(null);
  const addBarcodeImageRef = useRef<HTMLInputElement>(null);
  const editBarcodeImageRef = useRef<HTMLInputElement>(null);
  const [scannerTarget, setScannerTarget] = useState<"add" | "edit" | null>(null);
  const [nameOcrTarget, setNameOcrTarget] = useState<"add" | "edit" | null>(null);
  const addNameImageRef = useRef<HTMLInputElement>(null);
  const editNameImageRef = useRef<HTMLInputElement>(null);

  const applyProductNameFromOcr = (rawText: string, target: "add" | "edit") => {
    const text = extractProductNameFromOcr(rawText);
    if (target === "add") {
      setNewProduct((prev) => ({ ...prev, name: text }));
    } else {
      setEditProduct((prev) => ({ ...prev, name: text }));
    }
    toast.success(isRTL ? `تم قراءة الاسم: ${text}` : `Name read: ${text}`);
  };

  const readNameFromImageFile = async (file: File, target: "add" | "edit") => {
    const imageUrl = URL.createObjectURL(file);
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("ara+eng");
      const { data } = await worker.recognize(imageUrl);
      await worker.terminate();
      const raw = (data.text || "").split("\n").map((l) => l.trim()).filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
      if (raw) {
        applyProductNameFromOcr(raw, target);
      } else {
        toast.error(isRTL ? "لم يتم العثور على نص" : "No text found");
      }
    } catch {
      toast.error(isRTL ? "فشل قراءة النص من الصورة" : "Failed to read text from image");
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
  };

  // Image preview states
  const [newImagePreview, setNewImagePreview] = useState<string>("");
  const [editImagePreview, setEditImagePreview] = useState<string>("");

  const [newProduct, setNewProduct] = useState({
    name: "",
    category: "",
    price: "",
    discount: "",
    cost: "",
    minSellPrice: "",
    stock: "",
    minStock: "",
    barcode: "",
    image: "",
    versions: [] as string[]
  });

  const [editProduct, setEditProduct] = useState({
    name: "",
    category: "",
    price: "",
    discount: "",
    cost: "",
    minSellPrice: "",
    stock: "",
    minStock: "",
    barcode: "",
    image: "",
    versions: [] as string[]
  });

  // Handle image file selection for add form
  const handleAddImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        toast.error(uploadTooLargeText);
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setNewImagePreview(result);
        setNewProduct({ ...newProduct, image: result });
      };
      reader.readAsDataURL(file);
    }
  };

  // Handle image file selection for edit form
  const handleEditImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        toast.error(uploadTooLargeText);
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setEditImagePreview(result);
        setEditProduct({ ...editProduct, image: result });
      };
      reader.readAsDataURL(file);
    }
  };

  // Clear image for add form
  const clearAddImage = () => {
    setNewImagePreview("");
    setNewProduct({ ...newProduct, image: "" });
    if (addImageInputRef.current) {
      addImageInputRef.current.value = "";
    }
  };

  // Clear image for edit form
  const clearEditImage = () => {
    setEditImagePreview("");
    setEditProduct({ ...editProduct, image: "" });
    if (editImageInputRef.current) {
      editImageInputRef.current.value = "";
    }
  };

  // Generate barcode for add form
  const handleGenerateAddBarcode = () => {
    setNewProduct({ ...newProduct, barcode: generateBarcode() });
  };

  // Generate barcode for edit form
  const handleGenerateEditBarcode = () => {
    setEditProduct({ ...editProduct, barcode: generateBarcode() });
  };

  // Scan barcode from uploaded image (add form)
  const handleAddBarcodeImageScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imageUrl = URL.createObjectURL(file);
      const { BrowserMultiFormatReader } = await import('@zxing/library');
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(imageUrl);
      const code = result.getText() || '';
      if (code) {
        setNewProduct({ ...newProduct, barcode: code });
        toast.success(isRTL ? `تم قراءة الباركود: ${code}` : `Barcode decoded: ${code}`);
      }
      URL.revokeObjectURL(imageUrl);
    } catch {
      toast.error(isRTL ? 'تعذر قراءة الباركود من الصورة' : 'Could not read barcode from image');
    }
    if (addBarcodeImageRef.current) addBarcodeImageRef.current.value = '';
  };

  // Scan barcode from uploaded image (edit form)
  const handleEditBarcodeImageScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imageUrl = URL.createObjectURL(file);
      const { BrowserMultiFormatReader } = await import('@zxing/library');
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(imageUrl);
      const code = result.getText() || '';
      if (code) {
        setEditProduct({ ...editProduct, barcode: code });
        toast.success(isRTL ? `تم قراءة الباركود: ${code}` : `Barcode decoded: ${code}`);
      }
      URL.revokeObjectURL(imageUrl);
    } catch {
      toast.error(isRTL ? 'تعذر قراءة الباركود من الصورة' : 'Could not read barcode from image');
    }
    if (editBarcodeImageRef.current) editBarcodeImageRef.current.value = '';
  };

  // Fetch products using React Query
  const { data: productsFromApi = [], isLoading, isError } = useQuery({
    queryKey: ['products'],
    queryFn: getProducts,
  });

  const products = useMemo(() => {
    return [...productsFromApi].sort((a, b) => {
      const ta = Date.parse(String(a.createdAt || a.updatedAt || "")) || 0;
      const tb = Date.parse(String(b.createdAt || b.updatedAt || "")) || 0;
      if (tb !== ta) return tb - ta;
      const na = parseInt(String(a.id), 10);
      const nb = parseInt(String(b.id), 10);
      if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return nb - na;
      return String(b.id).localeCompare(String(a.id), undefined, { numeric: true });
    });
  }, [productsFromApi]);

  // Create product mutation
  const createMutation = useMutation({
    mutationFn: createProduct,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setIsAddDialogOpen(false);
      setNewProduct({
        name: "",
        category: "",
        price: "",
        discount: "",
        cost: "",
        minSellPrice: "",
        stock: "",
        minStock: "",
        barcode: "",
        image: "",
        versions: []
      });
      toast.success("تم إضافة المنتج بنجاح");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "حدث خطأ في إضافة المنتج");
    }
  });

  // Update product mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Product> }) => updateProduct(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setIsEditDialogOpen(false);
      setSelectedProduct(null);
      toast.success("تم تعديل المنتج بنجاح");
    },
    onError: () => {
      toast.error("حدث خطأ في تعديل المنتج");
    }
  });

  // Delete product mutation
  const damageMutation = useMutation({
    mutationFn: createDamageFromProduct,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['damage-records'] });
      if (selectedProduct?.id) {
        queryClient.invalidateQueries({ queryKey: ['productHistory', selectedProduct.id] });
      }
      toast.success(isRTL ? "تم تسجيل الإتلاف وخصم المخزون بنجاح" : "Damage recorded and stock deducted");
      setIsDamageDialogOpen(false);
      setDamageQuantity("");
      setDamageReason("");
      setDamageNotes("");
    },
    onError: (error: Error) => {
      toast.error(error.message || (isRTL ? "فشل تسجيل الإتلاف" : "Failed to record damage"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteProduct,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success("تم حذف المنتج بنجاح");
    },
    onError: (error) => {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "حدث خطأ في حذف المنتج");
    }
  });

  const filteredProducts = useMemo(() => {
    const query = searchQuery.toLowerCase();
    return products.filter(product => {
      const matchesSearch = product.name.toLowerCase().includes(query) || 
        product.category.toLowerCase().includes(query) ||
        (product.versions && product.versions.some(v => v.toLowerCase().includes(query)));
      const matchesCategory = selectedCategory === "all" || product.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchQuery, selectedCategory]);

  // Export to Excel
  const exportToExcel = async () => {
    if (filteredProducts.length === 0) {
      toast.error('لا توجد منتجات للتصدير');
      return;
    }

    const exportData = filteredProducts.map(product => ({
      'اسم المنتج': product.name,
      'الفئة': product.category,
      'الباركود': product.barcode || '-',
      'الإصدارات': product.versions?.join('، ') || '-',
      'السعر (د.أ)': product.price,
      'الخصم (%)': product.discount || 0,
      'السعر النهائي (د.أ)': product.discount > 0 ? (product.price * (1 - product.discount / 100)).toFixed(2) : product.price,
      'سعر التكلفة (د.أ)': product.cost,
      'الكمية': product.stock,
      'الحد الأدنى للمخزون': product.minStock,
      'الحالة': product.stock <= product.minStock ? 'مخزون منخفض' : 'متوفر',
    }));

    await exportExcelFile(
      [{ name: "المنتجات", rows: exportData, columnWidth: 30 }],
      `MQ_Products_${new Date().toISOString().split('T')[0]}.xlsx`
    );
    toast.success('تم تصدير الملف بنجاح');
  };

  // Export to PDF
  // Export to PDF
  const exportToPDF = async () => {
    if (filteredProducts.length === 0) {
      toast.error('لا توجد منتجات للتصدير');
      return;
    }

    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      // Ensure Arabic-capable font is embedded
      await ensureTajawalFont(doc);

      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;
      
      // Calculate table width and center margin
      const tableWidth = 245; // Total width of all columns
      const horizontalMargin = (pageWidth - tableWidth) / 2;

      // Clean white background
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageWidth, pageHeight, 'F');

      // Header accent bar
      doc.setFillColor(59, 130, 246); // Blue
      doc.rect(0, 0, pageWidth, 4, 'F');

      // Title section
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(32);
      doc.setFont('Tajawal', 'bold');
      doc.text('FLASHA', pageWidth / 2, 22, { align: 'center' });
      
      doc.setFontSize(12);
      doc.setFont('Tajawal', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text('Products Inventory Report', pageWidth / 2, 32, { align: 'center' });

      // Decorative line under title
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(horizontalMargin, 38, pageWidth - horizontalMargin, 38);

      // Date and count
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(`Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, horizontalMargin, 46);
      doc.text(`Total: ${filteredProducts.length} products`, pageWidth - horizontalMargin, 46, { align: 'right' });

      // Prepare table data (shape Arabic so it prints correctly)
      const tableData = filteredProducts.map((product, index) => {
        const versionsText =
          (product.versions?.slice(0, 2).join('، ') || '') +
          (product.versions && product.versions.length > 2 ? '...' : '');

        return [
          (index + 1).toString(),
          pdfArabic(product.name),
          pdfArabic(product.category),
          product.barcode || '-',
          pdfArabic(versionsText || '-'),
          `${product.price.toFixed(2)} JD`,
          product.discount > 0 ? `${product.discount}%` : '-',
          `${(product.discount > 0 ? product.price * (1 - product.discount / 100) : product.price).toFixed(2)} JD`,
          `${product.cost.toFixed(2)} JD`,
          product.stock.toString(),
          product.stock <= product.minStock ? 'Low' : 'OK'
        ];
      });

      // Add centered table with modern styling
      autoTable(doc, {
        head: [['#', 'Name', 'Cat', 'Barcode', 'Price', 'Disc%', 'Final', 'Cost', 'Qty', 'Status']],
        body: tableData,
        startY: 52,
        tableWidth: 280,
        styles: {
          fontSize: 8,
          cellPadding: 3,
          lineColor: [241, 245, 249],
          lineWidth: 0.3,
          font: 'Tajawal',
          textColor: [51, 65, 85],
        },
        headStyles: {
          fillColor: [59, 130, 246],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 8,
          cellPadding: 4,
          font: 'Tajawal',
          halign: 'center',
        },
        bodyStyles: {
          fillColor: [255, 255, 255],
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 40, halign: 'right' },
          2: { cellWidth: 25, halign: 'right' },
          3: { cellWidth: 22, halign: 'center' },
          4: { cellWidth: 20, halign: 'center' },
          5: { cellWidth: 20, halign: 'center' },
          6: { cellWidth: 20, halign: 'center' },
          7: { cellWidth: 22, halign: 'center' },
          8: { cellWidth: 20, halign: 'center' },
          9: { cellWidth: 15, halign: 'center' },
          10: { cellWidth: 18, halign: 'center' },
        },
        didParseCell: (data) => {
          // Color status column
          if (data.column.index === 10 && data.section === 'body') {
            if (data.cell.raw === 'Low') {
              data.cell.styles.textColor = [220, 38, 38];
              data.cell.styles.fontStyle = 'bold';
            } else {
              data.cell.styles.textColor = [22, 163, 74];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        },
        didDrawPage: (data) => {
          // Elegant footer line
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.3);
          doc.line(horizontalMargin, pageHeight - 14, pageWidth - horizontalMargin, pageHeight - 14);
          
          // Footer text
          doc.setFontSize(8);
          doc.setTextColor(148, 163, 184);
          doc.setFont('Tajawal', 'normal');
          doc.text('FLASHA Inventory Management System', pageWidth / 2, pageHeight - 8, { align: 'center' });
          doc.text(`Page ${data.pageNumber}`, pageWidth - horizontalMargin, pageHeight - 8, { align: 'right' });
        },
        margin: { left: horizontalMargin, right: horizontalMargin, top: 52, bottom: 18 },
      });

      doc.save(`MQ_Products_${new Date().toISOString().split('T')[0]}.pdf`);
      toast.success('تم تصدير الملف بنجاح');
    } catch (error) {
      console.error('PDF Export Error:', error);
      toast.error('فشل إنشاء ملف PDF، يرجى المحاولة مرة أخرى');
    }
  };

  const clampNonNegative = (val: string, isInt = false): string => {
    if (val === '' || val === '-') return val;
    const num = isInt ? parseInt(val, 10) : parseFloat(val);
    if (!isNaN(num) && num < 0) return '0';
    return val;
  };

  const handleAddProduct = () => {
    if (createMutation.isPending) return;

    const nameTrimmed = (newProduct.name || "").trim();
    const categoryTrimmed = (newProduct.category || "").trim();

    if (!nameTrimmed) {
      toast.error(isRTL ? "اسم المنتج مطلوب" : "Product name is required");
      return;
    }
    if (!categoryTrimmed) {
      toast.error(isRTL ? "الفئة مطلوبة - يرجى اختيار فئة للمنتج" : "Category is required - please select a category");
      return;
    }

    const priceNum = parseFloat(newProduct.price) || 0;
    const discountNum = parseFloat(newProduct.discount) || 0;
    const stockNum = parseInt(newProduct.stock) || 0;
    const minStockNum = parseInt(newProduct.minStock) || 0;
    const cost = parseFloat(newProduct.cost) || 0;
    const minSellPrice = parseFloat(newProduct.minSellPrice) || 0;

    if (stockNum < 0 || minStockNum < 0 || cost < 0 || minSellPrice < 0 || priceNum < 0 || discountNum < 0) {
      toast.error(isRTL ? "لا يمكن إدخال قيم سالبة" : "Negative values are not allowed");
      return;
    }
    if (discountNum > 100) {
      toast.error(isRTL ? "الخصم لا يمكن أن يتجاوز 100%" : "Discount cannot exceed 100%");
      return;
    }
    if (minStockNum > stockNum) {
      toast.error(isRTL ? "الحد الأدنى للمخزون لا يمكن أن يكون أكبر من الكمية المضافة" : "Minimum stock cannot exceed added quantity");
      return;
    }

    createMutation.mutate({
      name: nameTrimmed,
      category: categoryTrimmed,
      price: priceNum,
      discount: discountNum,
      cost: parseFloat(newProduct.cost) || 0,
      minSellPrice: parseFloat(newProduct.minSellPrice) || 0,
      stock: stockNum,
      minStock: minStockNum,
      barcode: newProduct.barcode,
      image: newProduct.image || undefined,
      versions: newProduct.versions.length > 0 ? newProduct.versions : undefined
    });
    
    setNewImagePreview("");
  };

  const handleEditProduct = () => {
    if (!selectedProduct || updateMutation.isPending) return;

    const nameTrimmed = (editProduct.name || "").trim();
    const categoryTrimmed = (editProduct.category || "").trim();

    if (!nameTrimmed) {
      toast.error(isRTL ? "اسم المنتج مطلوب" : "Product name is required");
      return;
    }
    if (!categoryTrimmed) {
      toast.error(isRTL ? "الفئة مطلوبة - يرجى اختيار فئة للمنتج" : "Category is required - please select a category");
      return;
    }

    const priceNum = parseFloat(editProduct.price) || 0;
    const discountNum = parseFloat(editProduct.discount) || 0;
    const stockNum = parseInt(editProduct.stock) || 0;
    const minStockNum = parseInt(editProduct.minStock) || 0;
    const cost = parseFloat(editProduct.cost) || 0;
    const minSellPrice = parseFloat(editProduct.minSellPrice) || 0;

    if (stockNum < 0 || minStockNum < 0 || cost < 0 || minSellPrice < 0 || priceNum < 0 || discountNum < 0) {
      toast.error(isRTL ? "لا يمكن إدخال قيم سالبة" : "Negative values are not allowed");
      return;
    }
    if (discountNum > 100) {
      toast.error(isRTL ? "الخصم لا يمكن أن يتجاوز 100%" : "Discount cannot exceed 100%");
      return;
    }
    if (minStockNum > stockNum) {
      toast.error(isRTL ? "الحد الأدنى للمخزون لا يمكن أن يكون أكبر من الكمية" : "Minimum stock cannot exceed quantity");
      return;
    }

    updateMutation.mutate({
      id: selectedProduct.id,
      data: {
        name: nameTrimmed,
        category: categoryTrimmed,
        price: priceNum,
        discount: discountNum,
        cost: parseFloat(editProduct.cost) || 0,
        minSellPrice: parseFloat(editProduct.minSellPrice) || 0,
        stock: stockNum,
        minStock: minStockNum,
        barcode: editProduct.barcode,
        image: editProduct.image || undefined,
        versions: editProduct.versions.length > 0 ? editProduct.versions : undefined
      }
    });
  };

  const handleDeleteProduct = (id: string) => {
    deleteMutation.mutate(id);
  };

  const openDamageDialog = (product: Product) => {
    setSelectedProduct(product);
    setDamageQuantity("1");
    setDamageReason("");
    setDamageNotes("");
    setIsDamageDialogOpen(true);
  };

  const submitDamage = () => {
    if (!selectedProduct) return;
    const qty = parseInt(damageQuantity, 10);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error(isRTL ? "أدخل كمية صحيحة" : "Enter a valid quantity");
      return;
    }
    if (qty > (selectedProduct.stock || 0)) {
      toast.error(
        isRTL
          ? `الكمية أكبر من المتوفر (${selectedProduct.stock})`
          : `Quantity exceeds available stock (${selectedProduct.stock})`
      );
      return;
    }
    if (!damageReason.trim()) {
      toast.error(isRTL ? "سبب الإتلاف مطلوب" : "Damage reason is required");
      return;
    }
    damageMutation.mutate({
      productId: selectedProduct.id,
      quantity: qty,
      reason: damageReason.trim(),
      notes: damageNotes.trim() || undefined,
      createdBy: user?.name || user?.username,
    });
  };

  const openEditDialog = (product: Product) => {
    setSelectedProduct(product);
    setEditProduct({
      name: product.name,
      category: product.category,
      price: (product.price ?? product.priceVip ?? 0).toString(),
      discount: (product.discount ?? 0).toString(),
      cost: product.cost.toString(),
      minSellPrice: (product.minSellPrice ?? 0).toString(),
      stock: product.stock.toString(),
      minStock: product.minStock.toString(),
      barcode: product.barcode || "",
      image: product.image || "",
      versions: product.versions || []
    });
    setEditImagePreview(product.image || "");
    setIsEditDialogOpen(true);
  };

  const handleAddCategory = () => {
    if (newCategoryName.trim()) {
      if (categories.includes(newCategoryName.trim())) {
        toast.error(isRTL ? "الفئة موجودة مسبقاً" : "Category already exists");
        return;
      }
      createCategoryMutation.mutate({ name: newCategoryName.trim() });
    }
  };

  const { data: productHistory = [], isLoading: historyLoading } = useQuery({
    queryKey: ['productHistory', selectedProduct?.id],
    queryFn: () => getProductHistory(selectedProduct!.id),
    enabled: !!selectedProduct?.id && isHistoryDialogOpen,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="mr-2 text-muted-foreground">جاري تحميل المنتجات...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="text-center py-16">
        <Package className="mx-auto text-destructive mb-4" size={64} />
        <h3 className="text-xl font-semibold text-foreground">حدث خطأ</h3>
        <p className="text-muted-foreground mt-2">فشل في تحميل المنتجات</p>
        <Button 
          className="mt-4" 
          onClick={() => queryClient.invalidateQueries({ queryKey: ['products'] })}
        >
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-blue-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-accent/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-400 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <Package size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-400 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">المنتجات</h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">إدارة منتجات المستودع ({products.length} منتج)</p>
            </div>
          </div>
        
        <div className="flex flex-wrap gap-2">
          {/* Unified Export Button */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="gap-2">
                <Download size={18} />
                تحميل
                <ChevronDown size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={exportToPDF} className="gap-2 cursor-pointer">
                <FileText size={16} />
                تصدير PDF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportToExcel} className="gap-2 cursor-pointer">
                <FileSpreadsheet size={16} />
                تصدير Excel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* View Toggle */}
          <div className="flex border border-border rounded-lg overflow-hidden">
            <Button
              variant={viewMode === 'cards' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none gap-1"
              onClick={() => setViewMode('cards')}
            >
              <LayoutGrid size={16} />
              بطاقات
            </Button>
            <Button
              variant={viewMode === 'table' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none gap-1"
              onClick={() => setViewMode('table')}
            >
              <TableIcon size={16} />
              جدول
            </Button>
          </div>

          {/* Add Category Button */}
          {canCreateCategories && (
            <Dialog open={isCategoryDialogOpen} onOpenChange={setIsCategoryDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" className="gap-2">
                  <FolderPlus size={20} />
                  إضافة فئة
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle>إضافة فئة جديدة</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 mt-4">
                  <div>
                    <Label>اسم الفئة</Label>
                    <Input 
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="أدخل اسم الفئة الجديدة"
                    />
                  </div>
                  <Button 
                    onClick={handleAddCategory} 
                    className="w-full"
                    disabled={!newCategoryName.trim() || createCategoryMutation.isPending}
                  >
                    {createCategoryMutation.isPending ? (
                      <>
                        <Loader2 className="ml-1 h-3 w-3 animate-spin" />
                        {isRTL ? "جاري الإضافة..." : "Adding..."}
                      </>
                    ) : (
                      "إضافة الفئة"
                    )}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          )}

          {/* Add Product Button */}
          {canCreateProducts && (
            <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
              <DialogTrigger asChild>
                <Button className="gap-2">
                  <Plus size={20} />
                  إضافة منتج
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
              <DialogHeader className="pb-2">
                <DialogTitle className="text-base">إضافة منتج جديد</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <Label className="text-xs">اسم المنتج *</Label>
                    <div className="flex gap-1.5">
                      <Input 
                        value={newProduct.name}
                        onChange={(e) => setNewProduct({...newProduct, name: e.target.value})}
                        placeholder="اسم المنتج"
                        className="h-8 text-sm flex-1"
                        dir="auto"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0 h-8 px-2"
                        title={isRTL ? "قراءة الاسم بالكاميرا" : "Read name with camera"}
                        onClick={() => setNameOcrTarget("add")}
                      >
                        <Camera size={12} />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0 h-8 px-2"
                        title={isRTL ? "قراءة الاسم من صورة" : "Read name from image"}
                        onClick={() => addNameImageRef.current?.click()}
                      >
                        <Type size={12} />
                      </Button>
                      <input
                        ref={addNameImageRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          await readNameFromImageFile(file, "add");
                          if (addNameImageRef.current) addNameImageRef.current.value = "";
                        }}
                      />
                    </div>
                  </div>
                  <div className="col-span-2">
                    <Label className="text-xs">الفئة *</Label>
                    <Select 
                      value={newProduct.category}
                      onValueChange={(value) => setNewProduct({...newProduct, category: value})}
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue placeholder="اختر الفئة" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map(cat => (
                          <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {/* === 5 Pricing & Inventory Fields === */}
                <div className="border border-border rounded-lg p-3 space-y-3 bg-muted/20">
                  <p className="text-xs font-semibold text-muted-foreground">التسعير والمخزون</p>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-xs">سعر التكلفة</Label>
                      <Input 
                        type="number"
                        min={0}
                        step="0.01"
                        value={newProduct.cost}
                        onChange={(e) => setNewProduct({...newProduct, cost: clampNonNegative(e.target.value)})}
                        placeholder="0.00"
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">الحد الأدنى للبيع</Label>
                      <Input 
                        type="number"
                        min={0}
                        step="0.01"
                        value={newProduct.minSellPrice}
                        onChange={(e) => setNewProduct({...newProduct, minSellPrice: clampNonNegative(e.target.value)})}
                        placeholder="0.00"
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">سعر البيع *</Label>
                      <Input 
                        type="number"
                        min={0}
                        step="0.01"
                        value={newProduct.price}
                        onChange={(e) => setNewProduct({...newProduct, price: clampNonNegative(e.target.value)})}
                        placeholder="0.00"
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">الكمية</Label>
                      <Input 
                        type="number"
                        min={0}
                        value={newProduct.stock}
                        onChange={(e) => setNewProduct({...newProduct, stock: clampNonNegative(e.target.value, true)})}
                        placeholder="0"
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label className="text-xs">الحد الأدنى للمخزون</Label>
                      <Input 
                        type="number"
                        min={0}
                        value={newProduct.minStock}
                        onChange={(e) => setNewProduct({...newProduct, minStock: clampNonNegative(e.target.value, true)})}
                        placeholder="0"
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">{t.barcode[language]}</Label>
                  <div className="flex gap-1.5">
                    <Input 
                      value={newProduct.barcode}
                      onChange={(e) => setNewProduct({...newProduct, barcode: e.target.value})}
                      placeholder={isRTL ? "الباركود (أرقام أو نصوص)" : "Barcode (numeric or alphanumeric)"}
                      className="flex-1 h-8 text-sm"
                      dir="ltr"
                    />
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={handleGenerateAddBarcode}
                      className="shrink-0 h-8 px-2"
                      title={isRTL ? "توليد باركود عشوائي" : "Generate random barcode"}
                    >
                      <RefreshCw size={12} />
                    </Button>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={() => setScannerTarget("add")}
                      className="shrink-0 h-8 px-2"
                      title={isRTL ? "مسح الباركود بالكاميرا" : "Scan barcode with camera"}
                    >
                      <Camera size={12} />
                    </Button>
                    <input
                      ref={addBarcodeImageRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAddBarcodeImageScan}
                      className="hidden"
                    />
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={() => addBarcodeImageRef.current?.click()}
                      className="shrink-0 h-8 px-2"
                      title={isRTL ? "مسح الباركود من الصورة" : "Scan barcode from image"}
                    >
                      <Scan size={12} />
                    </Button>
                  </div>
                </div>
                <VersionInput
                  versions={newProduct.versions}
                  onChange={(versions) => setNewProduct({...newProduct, versions})}
                />
                <div>
                  <Label className="text-xs">{isRTL ? "الصورة" : "Image"}</Label>
                  <input
                    ref={addImageInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp"
                    onChange={handleAddImageChange}
                    className="hidden"
                  />
                  <div 
                    onClick={() => addImageInputRef.current?.click()}
                    className="border border-dashed border-border rounded-md p-2 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                  >
                    {newImagePreview ? (
                      <div className="relative">
                        <img 
                          src={newImagePreview} 
                          alt="Preview" 
                          className="w-full h-20 object-cover rounded"
                        />
                        <Button
                          type="button"
                          variant="destructive"
                          size="icon"
                          className="absolute top-1 right-1 h-5 w-5"
                          onClick={(e) => {
                            e.stopPropagation();
                            clearAddImage();
                          }}
                        >
                          <X size={10} />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-2 text-muted-foreground py-2">
                        <Upload size={16} />
                        <span className="text-xs">{isRTL ? "اختر صورة" : "Select image"}</span>
                        <span className="text-[11px]">{isRTL ? `الحد الأقصى ${MAX_UPLOAD_SIZE_MB}MB` : `Max ${MAX_UPLOAD_SIZE_MB}MB`}</span>
                      </div>
                    )}
                  </div>
                </div>
                <Button 
                  onClick={handleAddProduct} 
                  className="w-full h-8"
                  disabled={createMutation.isPending}
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="ml-1 h-3 w-3 animate-spin" />
                      جاري الإضافة...
                    </>
                  ) : (
                    "إضافة المنتج"
                  )}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث عن منتج أو إصدار..."
            className="pr-10"
          />
        </div>
        <Select value={selectedCategory} onValueChange={setSelectedCategory}>
          <SelectTrigger className="w-full md:w-48">
            <Filter size={18} className="ml-2" />
            <SelectValue placeholder="جميع الفئات" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">جميع الفئات</SelectItem>
            {categories.map(cat => (
              <SelectItem key={cat} value={cat}>{cat}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Products View */}
      {viewMode === 'cards' ? (
        /* Products Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6 transition-all duration-300">
          {filteredProducts.map((product) => (
            <div key={product.id} className="glass-card rounded-xl overflow-hidden group">
              <div className="relative h-48 overflow-hidden bg-muted">
                <ProductImageCarousel
                  image={product.image}
                  alt={product.name}
                  productId={product.id}
                  className="w-full h-full"
                />
                {product.stock <= product.minStock && (
                  <Badge className="absolute top-3 left-3 bg-destructive text-destructive-foreground">
                    {t.lowStock[language]}
                  </Badge>
                )}
              </div>
              
              <div className="p-4 space-y-3 min-w-0">
                <div className="flex items-start gap-2">
                  <Package className="h-5 w-5 text-primary mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <Badge variant="outline" className="mb-2">{product.category}</Badge>
                    <h3 className="font-semibold text-foreground truncate">{product.name}</h3>
                    {product.barcode && (
                      <p className="text-xs text-muted-foreground">باركود: {product.barcode}</p>
                    )}
                    {product.versions && product.versions.length > 0 && (
                      <p className="text-xs text-muted-foreground mt-1">
                        الإصدارات: {product.versions.slice(0, 2).join("، ")}
                        {product.versions.length > 2 && (
                          <span className="text-primary"> +{product.versions.length - 2} أخرى</span>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-primary">{isRTL ? "السعر" : "Price"}:</span>
                    <span className="font-semibold">{product.price ?? product.priceVip ?? 0} د.أ</span>
                  </div>
                  {(product.discount ?? 0) > 0 && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-orange-500">{isRTL ? "الخصم" : "Discount"}:</span>
                      <span className="font-semibold text-orange-500">{product.discount}%</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-emerald-600">{isRTL ? "السعر النهائي" : "Final"}:</span>
                    <span className="font-semibold text-emerald-600">
                      {(() => {
                        const base = product.price ?? product.priceVip ?? 0;
                        const disc = product.discount ?? 0;
                        return (disc > 0 ? base * (1 - disc / 100) : base).toFixed(2);
                      })()} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>{isRTL ? "التكلفة" : "Cost"}:</span>
                    <span>{product.cost} د.أ</span>
                  </div>
                </div>
                <div className="text-left">
                  <p className="text-lg font-semibold">{product.stock}</p>
                  <p className="text-xs text-muted-foreground">في المخزون</p>
                </div>
                
                <div className="flex items-center gap-2 pt-2 border-t border-border">
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="flex-1"
                    onClick={() => {
                      setSelectedProduct(product);
                      setIsHistoryDialogOpen(true);
                    }}
                  >
                    <History size={16} className="ml-1" />
                    السجل
                  </Button>
                  {canDamageProducts && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-orange-600 hover:text-orange-600 hover:bg-orange-500/10"
                      onClick={() => openDamageDialog(product)}
                      title={isRTL ? "إتلاف الصنف" : "Damage product"}
                    >
                      <AlertTriangle size={16} className="ml-1" />
                      {isRTL ? "إتلاف" : "Damage"}
                    </Button>
                  )}
                  {(canEditProducts || canDeleteProducts) && (
                    <>
                  {canEditProducts && (
                  <Button 
                    variant="ghost" 
                    size="sm"
                    onClick={() => openEditDialog(product)}
                  >
                    <Edit size={16} />
                  </Button>
                  )}
                  {canDeleteProducts && (
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleDeleteProduct(product.id)}
                    disabled={deleteMutation.isPending}
                  >
                    {deleteMutation.isPending ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Trash2 size={16} />
                    )}
                  </Button>
                  )}
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Products Table */
        <div className="rounded-xl border border-border bg-card overflow-hidden transition-all duration-300">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="text-right whitespace-nowrap">الصورة</TableHead>
                  <TableHead className="text-right whitespace-nowrap">اسم المنتج</TableHead>
                  <TableHead className="text-right whitespace-nowrap">الفئة</TableHead>
                  <TableHead className="text-right whitespace-nowrap">{isRTL ? "السعر" : "Price"}</TableHead>
                  <TableHead className="text-right whitespace-nowrap">{isRTL ? "الخصم" : "Discount"}</TableHead>
                  <TableHead className="text-right whitespace-nowrap">{isRTL ? "النهائي" : "Final"}</TableHead>
                  <TableHead className="text-right whitespace-nowrap">{isRTL ? "التكلفة" : "Cost"}</TableHead>
                  <TableHead className="text-right whitespace-nowrap">الكمية</TableHead>
                  <TableHead className="text-right whitespace-nowrap">الحالة</TableHead>
                  <TableHead className="text-right whitespace-nowrap">الإجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProducts.map((product) => (
                  <TableRow key={product.id} className="hover:bg-muted/30 transition-colors">
                    <TableCell>
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-muted flex items-center justify-center shrink-0">
                        {product.image ? (
                          <img 
                            src={product.image} 
                            alt={product.name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                              const ph = e.currentTarget.nextElementSibling as HTMLElement;
                              if (ph) ph.classList.remove("hidden");
                            }}
                          />
                        ) : null}
                        <div className={`w-full h-full flex items-center justify-center ${product.image ? "hidden" : ""}`}>
                          <ImageIcon size={20} className="text-muted-foreground opacity-50" />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap">{product.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{product.category}</Badge>
                    </TableCell>
                    <TableCell className="font-semibold whitespace-nowrap">{product.price ?? product.priceVip ?? 0} د.أ</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {(product.discount ?? 0) > 0 ? (
                        <span className="text-orange-500">{product.discount}%</span>
                      ) : '—'}
                    </TableCell>
                    <TableCell className="font-semibold text-emerald-600 whitespace-nowrap">
                      {(() => {
                        const base = product.price ?? product.priceVip ?? 0;
                        const disc = product.discount ?? 0;
                        return (disc > 0 ? base * (1 - disc / 100) : base).toFixed(2);
                      })()} د.أ
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">{product.cost} د.أ</TableCell>
                    <TableCell className="font-medium">{product.stock}</TableCell>
                    <TableCell>
                      {product.stock <= product.minStock ? (
                        <Badge variant="destructive">منخفض</Badge>
                      ) : (
                        <Badge variant="secondary" className="bg-success/20 text-success">متوفر</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button 
                          variant="ghost" 
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            setSelectedProduct(product);
                            setIsHistoryDialogOpen(true);
                          }}
                          title="السجل"
                        >
                          <History size={16} />
                        </Button>
                        {canDamageProducts && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-orange-600 hover:text-orange-600"
                            onClick={() => openDamageDialog(product)}
                            title={isRTL ? "إتلاف الصنف" : "Damage"}
                          >
                            <AlertTriangle size={16} />
                          </Button>
                        )}
                        {(canEditProducts || canDeleteProducts) && (
                          <>
                        {canEditProducts && (
                        <Button 
                          variant="ghost" 
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEditDialog(product)}
                          title="تعديل"
                        >
                          <Edit size={16} />
                        </Button>
                        )}
                        {canDeleteProducts && (
                        <Button 
                          variant="ghost" 
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => handleDeleteProduct(product.id)}
                          disabled={deleteMutation.isPending}
                          title="حذف"
                        >
                          {deleteMutation.isPending ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <Trash2 size={16} />
                          )}
                        </Button>
                        )}
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Empty State */}
      {filteredProducts.length === 0 && (
        <div className="text-center py-16">
          <Package className="mx-auto text-muted-foreground mb-4" size={64} />
          <h3 className="text-xl font-semibold text-foreground">لا توجد منتجات</h3>
          <p className="text-muted-foreground mt-2">لم يتم العثور على منتجات تطابق البحث</p>
        </div>
      )}

      {/* Edit Product Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>تعديل المنتج</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div>
              <Label>اسم المنتج *</Label>
              <div className="flex gap-2">
                <Input 
                  value={editProduct.name}
                  onChange={(e) => setEditProduct({...editProduct, name: e.target.value})}
                  placeholder="اسم المنتج"
                  className="flex-1"
                  dir="auto"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  title={isRTL ? "قراءة الاسم بالكاميرا" : "Read name with camera"}
                  onClick={() => setNameOcrTarget("edit")}
                >
                  <Camera size={14} />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  title={isRTL ? "قراءة الاسم من صورة" : "Read name from image"}
                  onClick={() => editNameImageRef.current?.click()}
                >
                  <Type size={14} />
                </Button>
                <input
                  ref={editNameImageRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    await readNameFromImageFile(file, "edit");
                    if (editNameImageRef.current) editNameImageRef.current.value = "";
                  }}
                />
              </div>
            </div>
            <div>
              <Label>الفئة *</Label>
              <Select 
                value={editProduct.category}
                onValueChange={(value) => setEditProduct({...editProduct, category: value})}
              >
                <SelectTrigger>
                  <SelectValue placeholder="اختر الفئة" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map(cat => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Edit Pricing Fields */}
            <div className="border border-border rounded-lg p-3 space-y-3 bg-muted/20">
              <p className="text-xs font-semibold text-muted-foreground">التسعير والمخزون</p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-xs">سعر التكلفة</Label>
                  <Input 
                    type="number"
                    min={0}
                    step="0.01"
                    value={editProduct.cost}
                    onChange={(e) => setEditProduct({...editProduct, cost: clampNonNegative(e.target.value)})}
                    placeholder="0"
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs">الحد الأدنى للبيع</Label>
                  <Input 
                    type="number"
                    min={0}
                    step="0.01"
                    value={editProduct.minSellPrice}
                    onChange={(e) => setEditProduct({...editProduct, minSellPrice: clampNonNegative(e.target.value)})}
                    placeholder="0"
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs">سعر البيع *</Label>
                  <Input 
                    type="number"
                    min={0}
                    step="0.01"
                    value={editProduct.price}
                    onChange={(e) => setEditProduct({...editProduct, price: clampNonNegative(e.target.value)})}
                    placeholder="0"
                    className="h-9"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-xs flex items-center gap-1">
                    <span>{isRTL ? "الخصم %" : "Discount %"}</span>
                    {isAdmin && <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4">admin</Badge>}
                  </Label>
                  <div className="relative">
                    <Input 
                      type="number"
                      min={0}
                      max={100}
                      value={editProduct.discount}
                      onChange={(e) => setEditProduct({...editProduct, discount: clampNonNegative(e.target.value)})}
                      placeholder="0"
                      className="h-9 pe-6"
                      disabled={!isAdmin}
                    />
                    <span className="absolute end-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">الكمية</Label>
                  <Input 
                    type="number"
                    min={0}
                    value={editProduct.stock}
                    onChange={(e) => setEditProduct({...editProduct, stock: clampNonNegative(e.target.value, true)})}
                    placeholder="0"
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs">الحد الأدنى للمخزون</Label>
                  <Input 
                    type="number"
                    min={0}
                    value={editProduct.minStock}
                    onChange={(e) => setEditProduct({...editProduct, minStock: clampNonNegative(e.target.value, true)})}
                    placeholder="0"
                    className="h-9"
                  />
                </div>
              </div>
              {(() => {
                const p = parseFloat(editProduct.price) || 0;
                const d = parseFloat(editProduct.discount) || 0;
                if (p <= 0) return null;
                const finalPrice = d > 0 ? p * (1 - d / 100) : p;
                return (
                  <div className="p-2 bg-muted/30 rounded-md text-center">
                    <p className="text-xs text-muted-foreground">{isRTL ? "السعر النهائي" : "Final price"}</p>
                    <p className="font-bold text-emerald-600">{finalPrice.toFixed(2)} د.أ</p>
                  </div>
                );
              })()}
            </div>
            <div>
              <Label>{t.barcode[language]}</Label>
              <div className="flex gap-2">
                <Input 
                  value={editProduct.barcode}
                  onChange={(e) => setEditProduct({...editProduct, barcode: e.target.value})}
                  placeholder={isRTL ? "الباركود (أرقام أو نصوص)" : "Barcode (numeric or alphanumeric)"}
                  className="flex-1"
                  dir="ltr"
                />
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm"
                  onClick={handleGenerateEditBarcode}
                  className="shrink-0 gap-1"
                  title={isRTL ? "توليد باركود عشوائي" : "Generate random barcode"}
                >
                  <RefreshCw size={14} />
                </Button>
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm"
                  onClick={() => setScannerTarget("edit")}
                  className="shrink-0"
                  title={isRTL ? "مسح الباركود بالكاميرا" : "Scan barcode with camera"}
                >
                  <Camera size={14} />
                </Button>
                <input
                  ref={editBarcodeImageRef}
                  type="file"
                  accept="image/*"
                  onChange={handleEditBarcodeImageScan}
                  className="hidden"
                />
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm"
                  onClick={() => editBarcodeImageRef.current?.click()}
                  className="shrink-0"
                  title={isRTL ? "مسح الباركود من الصورة" : "Scan barcode from image"}
                >
                  <Scan size={14} />
                </Button>
              </div>
            </div>
            <VersionInput
              versions={editProduct.versions}
              onChange={(versions) => setEditProduct({...editProduct, versions})}
            />
            <div>
              <Label>{isRTL ? "صورة المنتج" : "Product Image"}</Label>
              <div className="space-y-3">
                <input
                  ref={editImageInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  onChange={handleEditImageChange}
                  className="hidden"
                />
                <div 
                  onClick={() => editImageInputRef.current?.click()}
                  className="border-2 border-dashed border-border rounded-lg p-4 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                >
                  {editImagePreview ? (
                    <div className="relative">
                      <img 
                        src={editImagePreview} 
                        alt="Preview" 
                        className="w-full h-32 object-cover rounded-lg"
                      />
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        className="absolute top-2 right-2 h-6 w-6"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearEditImage();
                        }}
                      >
                        <X size={14} />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <Upload size={24} />
                      <span className="text-sm">
                        {isRTL ? "اضغط لاختيار صورة" : "Click to select image"}
                      </span>
                      <span className="text-xs">
                        {isRTL ? `JPG, PNG, WEBP - الحد الأقصى ${MAX_UPLOAD_SIZE_MB}MB` : `JPG, PNG, WEBP - Max ${MAX_UPLOAD_SIZE_MB}MB`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <Button 
              onClick={handleEditProduct} 
              className="w-full"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                  جاري التعديل...
                </>
              ) : (
                "حفظ التعديلات"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* History Dialog - بيانات حقيقية من السحوبات والمبيعات */}
      <Dialog open={isHistoryDialogOpen} onOpenChange={setIsHistoryDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>سجل المنتج: {selectedProduct?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-4">
            {historyLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : productHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                لا توجد حركات مسجلة لهذا المنتج بعد (سحوبات، مبيعات أو مرتجعات)
              </p>
            ) : (
              productHistory.map((item: ProductHistoryItem, index: number) => (
                <div 
                  key={index}
                  className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border border-border/50"
                >
                  <div>
                    <p className="font-medium">{item.action}</p>
                    <p className="text-sm text-muted-foreground">{(item.date || '').slice(0, 16).replace('T', ' ')} — {item.user}</p>
                  </div>
                  <span className={`font-semibold ${item.quantity > 0 ? 'text-success' : 'text-destructive'}`}>
                    {item.quantity > 0 ? '+' : ''}{item.quantity}
                  </span>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isDamageDialogOpen} onOpenChange={setIsDamageDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isRTL ? "إتلاف الصنف" : "Damage product"}</DialogTitle>
          </DialogHeader>
          {selectedProduct && (
            <div className="space-y-4 mt-2">
              <p className="text-sm text-muted-foreground">
                {selectedProduct.name} — {isRTL ? "متوفر:" : "Available:"}{" "}
                <strong>{selectedProduct.stock}</strong>
              </p>
              <div>
                <Label>{isRTL ? "الكمية *" : "Quantity *"}</Label>
                <Input
                  type="number"
                  min={1}
                  max={selectedProduct.stock}
                  value={damageQuantity}
                  onChange={(e) => setDamageQuantity(e.target.value)}
                />
              </div>
              <div>
                <Label>{isRTL ? "السبب *" : "Reason *"}</Label>
                <Input
                  value={damageReason}
                  onChange={(e) => setDamageReason(e.target.value)}
                  placeholder={isRTL ? "مثال: تالف، منتهي الصلاحية..." : "e.g. damaged, expired..."}
                />
              </div>
              <div>
                <Label>{isRTL ? "ملاحظات" : "Notes"}</Label>
                <Textarea
                  value={damageNotes}
                  onChange={(e) => setDamageNotes(e.target.value)}
                  rows={2}
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setIsDamageDialogOpen(false)}>
                  {isRTL ? "إلغاء" : "Cancel"}
                </Button>
                <Button
                  variant="destructive"
                  onClick={submitDamage}
                  disabled={damageMutation.isPending}
                >
                  {damageMutation.isPending ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    isRTL ? "تأكيد الإتلاف" : "Confirm damage"
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <BarcodeScannerModal
        open={scannerTarget !== null}
        onClose={() => setScannerTarget(null)}
        onDetect={(code) => {
          if (scannerTarget === "add") {
            setNewProduct({ ...newProduct, barcode: code });
          } else if (scannerTarget === "edit") {
            setEditProduct({ ...editProduct, barcode: code });
          }
          setScannerTarget(null);
        }}
      />

      <TextOcrModal
        open={nameOcrTarget !== null}
        onClose={() => setNameOcrTarget(null)}
        onDetect={(text) => {
          if (nameOcrTarget) applyProductNameFromOcr(text, nameOcrTarget);
          setNameOcrTarget(null);
        }}
      />
      </div>
    </div>
  );
}
