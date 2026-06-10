import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  ScanLine,
  Trash2,
  ShoppingCart,
  Camera,
  CameraOff,
  Search,
  Minus,
  Plus,
  Banknote,
  CreditCard,
  Split,
  MousePointerClick,
  XCircle,
  Printer,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getProducts, getProductByBarcode, type Product } from "@/api/products";
import { getEmployees } from "@/api/employees";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { createSale, type Sale } from "@/api/sales";
import { getCustomers } from "@/api/customers";
import { printPosSaleReceipt } from "@/lib/posInvoicePrint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import { cn } from "@/lib/utils";

type CartLine = {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  cost: number;
};

type PosPaymentMethod = "cash" | "card" | "click" | "split";

/** سعر العرض/العادي في النظام = price (مخصوماً منه الخصم) مع fallback للحقول القديمة */
function posRegularShelfPrice(p: Product): number {
  const base = Number(p.price) || Number(p.priceLow) || Number(p.priceMid) || Number(p.priceVip) || 0;
  const disc = Number(p.discount) || 0;
  return Math.max(0, base - disc);
}

/** الحد الأدنى للبيع للوحدة (حقل المنتج فقط) — التحقق عند إتمام البيع يعتمد عليه وحده، لا على سعر العادي */
function productMinSellUnit(p: Product | undefined): number {
  if (!p) return 0;
  return Math.max(0, Math.round((Number(p.minSellPrice) || 0) * 100) / 100);
}

/**
 * سعر الوحدة الابتدائي عند إضافة سطر: سعر العرض/العادي إن وُجد، وإلا الحد الأدنى.
 * إن كان العادي أقل من minSellPrice يُرفع إلى الحد الأدنى؛ يمكن للمستخدم خفض السعر لاحقاً في السلة إلى أي قيمة ≥ minSellPrice.
 */
function posUnitPrice(p: Product): { unit: number; valid: boolean } {
  const regular = posRegularShelfPrice(p);
  const minSell = productMinSellUnit(p);
  if (regular <= 0 && minSell <= 0) return { unit: 0, valid: false };
  let unit = regular > 0 ? regular : minSell;
  if (minSell > 0) unit = Math.max(unit, minSell);
  return { unit, valid: unit > 0 };
}

function categoryEmoji(label: string): string {
  const key = label.toLowerCase();
  if (/مشروب|beverage|drink|شراب/.test(key)) return "🥤";
  if (/وجبة|snack|مقرمشات/.test(key)) return "🍿";
  if (/ألبان|dairy|حليب|لبن/.test(key)) return "🥛";
  if (/مخبز|bakery|خبز/.test(key)) return "🥖";
  if (/لحم|meat|دجاج/.test(key)) return "🥩";
  if (/فاكهة|fruit|خضار/.test(key)) return "🍎";
  if (/منزل|house|تنظيف/.test(key)) return "🧹";
  return "📦";
}

function displayInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1 && parts[0].length >= 2) return parts[0].slice(0, 2).toUpperCase();
  return "?";
}

/** فراغ = 0 إذا emptyAsZero؛ وإلا null للقيم الفارغة (حقل مبلغ واحد). */
function parseDecimalInput(raw: string, emptyAsZero = false): number | null {
  const normalized = String(raw || "")
    .replace(/,/g, ".")
    .replace(/[^\d.-]/g, "")
    .trim();
  if (normalized === "" || normalized === "-") return emptyAsZero ? 0 : null;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export default function PosCheckout() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";
  const canSell = isAdmin || hasPermission("manage_sales") || hasPermission("create_sales");

  const [selectedSellerId, setSelectedSellerId] = useState(user?.id || "");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("__all__");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  /** مبلغ نقدي يدفعه العميل — يُسمح أن يكون أكبر من الإجمالي (باقي) */
  const [paidReceivedInput, setPaidReceivedInput] = useState("");
  const [paidReceivedError, setPaidReceivedError] = useState<string | null>(null);
  const [posPaymentMethod, setPosPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [splitCash, setSplitCash] = useState("");
  const [splitCard, setSplitCard] = useState("");
  const [splitClick, setSplitClick] = useState("");
  const [splitError, setSplitError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState("__cash__");
  const barcodeRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number>(0);
  /** يُضبط قبل mutate: طباعة الفاتورة فقط عند الضغط على زر «إتمام البيع مع طباعة» */
  const printInvoiceAfterSaleRef = useRef(false);

  const adminSellingFromMainStock =
    isAdmin && String(selectedSellerId || "") === String(user?.id || "");

  const { data: apiProducts = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts });
  const { data: apiEmployees = [] } = useQuery({ queryKey: ["employees"], queryFn: getEmployees });
  const { data: sellerWarehouses = [] } = useQuery({
    queryKey: ["employeeWarehouses", "employee", selectedSellerId],
    queryFn: () => getEmployeeWarehouses(selectedSellerId || ""),
    enabled: !!selectedSellerId && !adminSellingFromMainStock,
  });
  const canPickCustomer = hasPermission("view_customers");
  const { data: apiCustomers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: getCustomers,
    enabled: canPickCustomer,
  });

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const p of apiProducts) {
      const c = String(p.category || "").trim();
      if (c) s.add(c);
    }
    return ["__all__", ...Array.from(s).sort((a, b) => a.localeCompare(b, "ar"))];
  }, [apiProducts]);

  const filteredProducts = useMemo(() => {
    let list = apiProducts;
    if (activeCategory !== "__all__") {
      list = list.filter((p) => String(p.category || "").trim() === activeCategory);
    }
    const q = productSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          String(p.barcode || "")
            .toLowerCase()
            .includes(q) ||
          String(p.category || "")
            .toLowerCase()
            .includes(q)
      );
    }
    return list;
  }, [apiProducts, activeCategory, productSearch]);

  const availableByProductId = useMemo(() => {
    const map: Record<string, number> = {};
    if (adminSellingFromMainStock) {
      for (const p of apiProducts) {
        const pid = String(p.id);
        const n = Number(p.stock) || 0;
        if (n > 0) map[pid] = n;
      }
      return map;
    }
    const wh =
      sellerWarehouses.find((w) => String(w.id) === String(selectedSellerId)) ?? sellerWarehouses[0];
    (wh?.products || []).forEach((item) => {
      if (item.status !== "withdrawn") return;
      const pid = String(item.productId);
      map[pid] = (map[pid] || 0) + (Number(item.quantity) || 0);
    });
    return map;
  }, [adminSellingFromMainStock, apiProducts, sellerWarehouses, selectedSellerId]);

  const cartCount = useMemo(() => cart.reduce((s, l) => s + l.quantity, 0), [cart]);

  const addOrIncrement = useCallback(
    (p: Product) => {
      const pid = String(p.id);
      const avail = availableByProductId[pid] ?? 0;
      if (avail <= 0) {
        toast({
          title: "لا يوجد مخزون",
          description: adminSellingFromMainStock
            ? "الرصيد في المخزون العام صفر لهذا المنتج."
            : "لا يوجد رصيد مسحوب لهذا الموظف — استخدم السحوبات أو اختر موظفاً آخر.",
          variant: "destructive",
        });
        return;
      }
      const { unit: price, valid } = posUnitPrice(p);
      if (!valid || price <= 0) {
        toast({
          title: t("سعر غير صالح", "Invalid price"),
          description: t(
            "لا يوجد سعر عادي أو حد أدنى للبيع معرّف لهذا المنتج.",
            "This product has no regular price or minimum sell price."
          ),
          variant: "destructive",
        });
        return;
      }
      const cost = Number(p.cost) || 0;
      setCart((prev) => {
        const i = prev.findIndex((x) => x.productId === pid);
        if (i >= 0) {
          const line = prev[i];
          if (line.quantity >= avail) {
            toast({ title: "الحد الأقصى", description: `المتاح: ${avail}`, variant: "destructive" });
            return prev;
          }
          const next = [...prev];
          /* احتفظ بسعر الوحدة الذي اختاره المستخدم؛ لا تُجبَر على سعر العادي عند زيادة الكمية */
          next[i] = { ...line, quantity: line.quantity + 1 };
          return next;
        }
        return [...prev, { productId: pid, productName: p.name, quantity: 1, price, cost }];
      });
    },
    [adminSellingFromMainStock, availableByProductId, toast, t]
  );

  const incrementLine = useCallback(
    (pid: string) => {
      const p = apiProducts.find((x) => String(x.id) === pid);
      if (p) addOrIncrement(p);
    },
    [apiProducts, addOrIncrement]
  );

  const decrementLine = useCallback((pid: string) => {
    setCart((prev) => {
      const i = prev.findIndex((x) => x.productId === pid);
      if (i < 0) return prev;
      const line = prev[i];
      if (line.quantity <= 1) return prev.filter((x) => x.productId !== pid);
      const next = [...prev];
      next[i] = { ...line, quantity: line.quantity - 1 };
      return next;
    });
  }, []);

  const processScan = useCallback(
    async (raw: string) => {
      const code = String(raw || "").trim();
      if (!code) return;
      try {
        let p = await getProductByBarcode(code);
        if (!p) {
          p = apiProducts.find(
            (x) => String(x.barcode || "").trim() === code || String(x.id) === code
          );
        }
        if (!p) {
          toast({ title: "غير موجود", description: `لا منتج بهذا الباركود: ${code}`, variant: "destructive" });
          return;
        }
        addOrIncrement(p);
        setBarcodeInput("");
        barcodeRef.current?.focus();
      } catch (e) {
        toast({
          title: "خطأ",
          description: e instanceof Error ? e.message : "فشل البحث",
          variant: "destructive",
        });
      }
    },
    [addOrIncrement, apiProducts, toast]
  );

  const saleMutation = useMutation({
    mutationFn: createSale,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["employeeWarehouses"] });
      queryClient.invalidateQueries({ queryKey: ["withdrawnSummary"] });
      queryClient.invalidateQueries({ queryKey: ["accountingDashboard"] });
      const shouldPrint = printInvoiceAfterSaleRef.current;
      printInvoiceAfterSaleRef.current = false;
      if (shouldPrint) {
        printPosSaleReceipt(data as Sale, language);
        toast({
          title: t("تم البيع", "Sale complete"),
          description: t(
            "تم تسجيل الفاتورة. إن لم يظهر مربع الطباعة، اسمح بالنوافذ المنبثقة للموقع.",
            "Sale saved. If the print dialog did not open, allow pop-ups for this site."
          ),
        });
      } else {
        toast({
          title: t("تم البيع", "Sale complete"),
          description: t("تم تسجيل الفاتورة بنجاح.", "Invoice saved successfully."),
        });
      }
      setCart([]);
    },
    onError: (e) => {
      printInvoiceAfterSaleRef.current = false;
      toast({
        title: "فشل البيع",
        description: e instanceof Error ? e.message : "خطأ غير معروف",
        variant: "destructive",
      });
    },
  });

  const total = useMemo(
    () => Math.round(cart.reduce((s, l) => s + l.price * l.quantity, 0) * 100) / 100,
    [cart]
  );

  useEffect(() => {
    if (cart.length === 0) {
      setPaidReceivedInput("");
      setPaidReceivedError(null);
      setPosPaymentMethod("cash");
      setSplitCash("");
      setSplitCard("");
      setSplitClick("");
      setSplitError(null);
      return;
    }
    if (posPaymentMethod !== "split") {
      setPaidReceivedInput(total.toFixed(2));
    }
    setPaidReceivedError(null);
  }, [cart, total, posPaymentMethod]);

  const parsePaidReceived = (): number | null => parseDecimalInput(paidReceivedInput, false);

  const paidParsed = posPaymentMethod === "split" ? null : parsePaidReceived();
  const changeDue =
    posPaymentMethod !== "split" && paidParsed != null && paidParsed >= total
      ? Math.round((paidParsed - total) * 100) / 100
      : null;

  const splitSumPreview = useMemo(() => {
    if (posPaymentMethod !== "split") return null;
    const a = parseDecimalInput(splitCash, true) ?? 0;
    const b = parseDecimalInput(splitCard, true) ?? 0;
    const c = parseDecimalInput(splitClick, true) ?? 0;
    return Math.round((a + b + c) * 100) / 100;
  }, [posPaymentMethod, splitCash, splitCard, splitClick]);

  const completeSale = (withPrintInvoice = false) => {
    if (!canSell || cart.length === 0) return;
    for (const l of cart) {
      const prod = apiProducts.find((x) => String(x.id) === l.productId);
      const minFloor = productMinSellUnit(prod);
      if (minFloor <= 0) continue;
      const lineUnit = Math.round(l.price * 100) / 100;
      if (lineUnit + 1e-9 < minFloor) {
        const msg = t(
          `سطر «${l.productName}»: السعر ${lineUnit.toFixed(2)} أقل من الحد الأدنى للبيع ${minFloor.toFixed(2)} (يُطبَّق الحد الأدنى فقط، لا سعر العادي).`,
          `Line «${l.productName}»: ${lineUnit.toFixed(2)} is below minimum sell ${minFloor.toFixed(2)} (min. sell only—not regular shelf).`
        );
        toast({
          title: t("الحد الأدنى للبيع", "Minimum sell price"),
          description: msg,
          variant: "destructive",
        });
        return;
      }
    }

    const seller = apiEmployees.find((e) => e.id === selectedSellerId);
    const effectiveSellerId = isAdmin ? selectedSellerId || user?.id || "" : user?.id || "";
    const pickedCustomer = apiCustomers.find((c) => c.id === selectedCustomerId);
    const basePayload = {
      products: cart.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        quantity: l.quantity,
        price: l.price,
        cost: l.cost,
      })),
      total,
      discount: 0,
      remainingAmount: 0,
      employeeId: effectiveSellerId,
      employeeName: seller?.name || user?.name || user?.username || "POS",
      customerId: pickedCustomer?.id || "",
      customerName: pickedCustomer?.name || t("عميل نقدي", "Walk-in customer"),
    };

    if (posPaymentMethod === "split") {
      setSplitError(null);
      const sc = parseDecimalInput(splitCash, true);
      const sr = parseDecimalInput(splitCard, true);
      const sk = parseDecimalInput(splitClick, true);
      if (sc == null || sr == null || sk == null) {
        toast({ title: t("مبالغ غير صالحة", "Invalid amounts"), variant: "destructive" });
        return;
      }
      const sum = Math.round((sc + sr + sk) * 100) / 100;
      if (Math.abs(sum - total) > 0.02) {
        const msg = t(
          `مجموع التقسيم (${sum.toFixed(2)}) يجب أن يساوي الإجمالي (${total.toFixed(2)})`,
          `Split total (${sum.toFixed(2)}) must equal invoice total (${total.toFixed(2)})`
        );
        setSplitError(msg);
        toast({ title: t("خطأ في التقسيم", "Split error"), description: msg, variant: "destructive" });
        return;
      }
      const paymentLines = [
        sc > 0 ? { method: "cash" as const, amount: sc } : null,
        sr > 0 ? { method: "card" as const, amount: sr } : null,
        sk > 0 ? { method: "click" as const, amount: sk } : null,
      ].filter(Boolean) as { method: string; amount: number }[];
      if (paymentLines.length < 2) {
        const msg = t(
          "حدّد طريقتين على الأقل (نقدي / بطاقة / كليك) بمبالغ أكبر من صفر.",
          "Use at least two methods (cash / card / Cliq) with amounts greater than zero."
        );
        setSplitError(msg);
        toast({ title: t("تقسيم غير مكتمل", "Incomplete split"), description: msg, variant: "destructive" });
        return;
      }
      printInvoiceAfterSaleRef.current = withPrintInvoice;
      saleMutation.mutate({
        ...basePayload,
        paymentMethod: "split",
        paidAmount: total,
        paymentLines,
      } as Parameters<typeof createSale>[0]);
      return;
    }

    const paid = parsePaidReceived();
    if (paid == null) {
      setPaidReceivedError(t("أدخل مبلغاً صالحاً", "Enter a valid amount"));
      toast({
        title: t("مبلغ غير صالح", "Invalid amount"),
        variant: "destructive",
      });
      return;
    }
    if (paid + 1e-9 < total) {
      const msg = t(
        `المبلغ المستلم يجب ألا يقل عن الإجمالي (${total.toFixed(2)})`,
        `Received amount must be at least the total (${total.toFixed(2)})`
      );
      setPaidReceivedError(msg);
      toast({ title: t("مبلغ غير كافٍ", "Insufficient amount"), description: msg, variant: "destructive" });
      return;
    }
    setPaidReceivedError(null);
    printInvoiceAfterSaleRef.current = withPrintInvoice;
    saleMutation.mutate({
      ...basePayload,
      paymentMethod: posPaymentMethod,
      paidAmount: paid,
    } as Parameters<typeof createSale>[0]);
  };

  useEffect(() => {
    if (!selectedSellerId && user?.id) setSelectedSellerId(user.id);
  }, [user?.id, selectedSellerId]);

  useEffect(() => {
    return () => {
      if (scanLoopRef.current) cancelAnimationFrame(scanLoopRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopCamera = () => {
    setCameraOn(false);
    if (scanLoopRef.current) cancelAnimationFrame(scanLoopRef.current);
    scanLoopRef.current = 0;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const startCamera = async () => {
    const BD =
      typeof window !== "undefined"
        ? (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector
        : undefined;
    if (
      !BD ||
      typeof (
        BD as new (o: unknown) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
      ).prototype?.detect !== "function"
    ) {
      toast({
        title: "الكاميرا غير مدعومة",
        description: "استخدم قارئ باركود USB أو أدخل الرقم يدوياً. (BarcodeDetector يعمل في Chrome/Edge حديث)",
        variant: "destructive",
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      const Detector = BD as new (opts: { formats: string[] }) => {
        detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
      };
      const detector = new Detector({
        formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"],
      });
      const tick = async () => {
        const v = videoRef.current;
        if (!v?.srcObject) return;
        try {
          const codes = await detector.detect(v);
          if (codes?.length && codes[0]?.rawValue) {
            await processScan(codes[0].rawValue);
          }
        } catch {
          /* ignore frame errors */
        }
        scanLoopRef.current = requestAnimationFrame(tick);
      };
      scanLoopRef.current = requestAnimationFrame(tick);
    } catch {
      toast({ title: "تعذر فتح الكاميرا", description: "تحقق من الأذونات", variant: "destructive" });
    }
  };

  useEffect(() => {
    if (!cameraOn && scanLoopRef.current) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = 0;
    }
  }, [cameraOn]);

  const cashierLabel = user?.name || user?.username || "—";
  const currency = t("د.أ", "JD");

  if (!canSell) {
    return (
      <PageWrapper title={t("البيع السريع", "Quick sale")} description="POS">
        <p className="text-muted-foreground">{t("ليس لديك صلاحية إنشاء مبيعات.", "You cannot create sales.")}</p>
      </PageWrapper>
    );
  }

  return (
    <div
      className={cn(
        "app-page-root animate-fade-in",
        /* ارتفاع ثابت ≈ النافذة ناقص شريط التثبّت + app-main padding — بدونه لا يقيد flex-1 ولا scroll داخل مربع المنتجات */
        "min-h-0 w-full max-w-full overflow-hidden",
        "h-[calc(100dvh-7.25rem)] max-h-[calc(100dvh-7.25rem)]",
        "sm:h-[calc(100dvh-7.5rem)] sm:max-h-[calc(100dvh-7.5rem)]",
        "lg:h-[calc(100dvh-5.25rem)] lg:max-h-[calc(100dvh-5.25rem)]"
      )}
    >
      <div
        className={cn(
          "h-full min-h-0 w-full max-w-full overflow-hidden rounded-2xl border border-border/80 bg-card/60 shadow-soft backdrop-blur-sm",
          "flex flex-col"
        )}
      >
        {/* Top bar — status + cashier (project theme) */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-card/80 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-success shadow-sm ring-2 ring-success/30"
              aria-hidden
            />
            <span className="text-sm font-medium text-muted-foreground">{t("متصل", "Online")}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-end">
              <p className="text-xs text-muted-foreground">{t("أمين الصندوق", "Cashier")}</p>
              <p className="text-sm font-semibold text-foreground">{cashierLabel}</p>
            </div>
            <Avatar className="h-10 w-10 border border-border shadow-sm">
              <AvatarFallback className="bg-primary/15 text-sm font-bold text-primary">
                {displayInitials(cashierLabel)}
              </AvatarFallback>
            </Avatar>
          </div>
        </header>

        <div
          className={cn(
            /* موبايل: عمودي flex — الوسط (منتجات) flex-1 + min-h-0 = scroll داخلي. ديسكتوب: grid بثلاثة أعمدة بارتفاع الصف */
            "flex min-h-0 flex-1 flex-col overflow-hidden",
            "lg:grid lg:min-h-0 lg:max-h-full lg:grid-cols-[minmax(220px,260px)_1fr_minmax(300px,380px)] lg:grid-rows-1",
            "lg:items-stretch lg:auto-rows-[minmax(0,1fr)]"
          )}
        >
          {/* Left rail: filters */}
          <aside
            className={cn(
              "flex shrink-0 flex-col gap-4 overflow-y-auto overflow-x-hidden border-b border-border/80 bg-muted/30 p-4",
              "max-h-[min(42dvh,22rem)] lg:max-h-full lg:min-h-0 lg:shrink lg:border-b-0 lg:border-e lg:border-border/80"
            )}
          >
            {isAdmin && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t("الموظف البائع", "Seller")}</Label>
                <Select value={selectedSellerId} onValueChange={setSelectedSellerId}>
                  <SelectTrigger className="h-10 rounded-xl bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {apiEmployees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {adminSellingFromMainStock && (
                  <p className="text-[10px] text-muted-foreground">
                    {t("الخصم من المخزون العام (بدون سحب).", "Deducting from main stock (no withdrawal).")}
                  </p>
                )}
              </div>
            )}

            <div className="relative">
              <ScanLine className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="pos-barcode"
                ref={barcodeRef}
                dir="ltr"
                className="h-11 rounded-xl border-border bg-background ps-10 font-mono text-sm"
                placeholder={t("امسح الباركود...", "Scan barcode...")}
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void processScan(barcodeInput);
                  }
                }}
                autoComplete="off"
              />
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 rounded-xl border-border bg-background ps-10 text-sm"
                placeholder={t("ابحث عن منتج...", "Search products...")}
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                autoComplete="off"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={() => barcodeRef.current?.focus()}
              >
                {t("تركيز المسح", "Focus scan")}
              </Button>
              {!cameraOn ? (
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => void startCamera()}>
                  <Camera className="h-4 w-4" />
                  {t("كاميرا", "Camera")}
                </Button>
              ) : (
                <Button type="button" variant="secondary" size="sm" className="rounded-lg" onClick={stopCamera}>
                  <CameraOff className="h-4 w-4" />
                  {t("إيقاف", "Stop")}
                </Button>
              )}
            </div>

            {cameraOn && (
              <video ref={videoRef} className="max-h-40 w-full rounded-xl bg-black object-cover" playsInline muted />
            )}

            <div className="flex min-h-32 flex-1 flex-col lg:min-h-0">
              <p className="mb-2 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("التصنيفات", "Categories")}
              </p>
              <nav className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto lg:min-h-0">
                {categories.map((cat) => {
                  const active = activeCategory === cat;
                  const label = cat === "__all__" ? t("الكل", "All") : cat;
                  const icon = cat === "__all__" ? "🏷️" : categoryEmoji(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={cn(
                        "flex items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm transition-all",
                        active
                          ? "bg-primary font-medium text-primary-foreground shadow-md shadow-primary/25"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <span className="text-base">{icon}</span>
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </aside>

          {/* Product grid: min-h-0 + overflow-y = التمرير هنا فقط — الصفحة لا تطول */}
          <section
            className={cn(
              "flex w-full min-w-0 flex-1 flex-col overflow-hidden border-b border-border/80 bg-background/40",
              "min-h-[10rem] md:min-h-[12rem] lg:min-h-0",
              "lg:h-full lg:max-h-full lg:border-b-0"
            )}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/80 px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                {t("المنتجات", "Products")}{" "}
                <span className="font-normal text-muted-foreground">({filteredProducts.length})</span>
              </h2>
            </div>
            <div className="pos-product-grid-scroll custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
              <div
                className={cn(
                  "grid auto-rows-min grid-cols-2 content-start items-start gap-3",
                  "sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
                )}
              >
              {filteredProducts.map((p) => {
                const pid = String(p.id);
                const avail = availableByProductId[pid] ?? 0;
                const inCart = cart.find((c) => c.productId === pid);
                const qty = inCart?.quantity ?? 0;
                const { unit: price, valid: priceOk } = posUnitPrice(p);
                const out = avail <= 0;
                const noPrice = !priceOk;
                const low = avail > 0 && avail <= Math.max(Number(p.minStock) || 0, 8);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addOrIncrement(p)}
                    disabled={out || noPrice}
                    className={cn(
                      "relative h-auto min-h-0 self-start flex flex-col rounded-2xl border border-border/80 bg-card p-3 text-start shadow-sm transition-all",
                      "hover:border-primary/40 hover:shadow-md hover:shadow-primary/5",
                      (out || noPrice) && "cursor-not-allowed opacity-50 hover:border-border/80 hover:shadow-sm"
                    )}
                  >
                    {qty > 0 && (
                      <span className="absolute end-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground shadow-sm">
                        {qty}
                      </span>
                    )}
                    <div className="mb-2 flex h-12 shrink-0 items-center justify-center text-3xl opacity-90">
                      {categoryEmoji(String(p.category || ""))}
                    </div>
                    <p className="line-clamp-2 shrink-0 text-xs font-medium leading-snug text-card-foreground">{p.name}</p>
                    <div className="mt-2 flex shrink-0 items-end justify-between gap-2 border-t border-border/40 pt-2">
                      <span className="text-sm font-semibold tabular-nums text-primary">
                        {priceOk ? price.toFixed(2) : "—"}{" "}
                        <span className="text-[10px] font-normal opacity-80">{currency}</span>
                      </span>
                      {noPrice ? (
                        <span className="text-[10px] font-medium text-destructive">{t("لا سعر", "No price")}</span>
                      ) : out ? (
                        <span className="text-[10px] font-medium text-destructive">{t("نفد", "Out")}</span>
                      ) : low ? (
                        <span className="text-[10px] font-medium text-warning">{t("منخفض", "Low")}</span>
                      ) : (
                        <span className="text-[10px] tabular-nums text-muted-foreground">{avail}</span>
                      )}
                    </div>
                  </button>
                );
              })}
              </div>
            </div>
          </section>

          {/* Cart — على الموبايل: حد أقصى للعمود حتى يبقى مربع المنتجات (flex-1) هو المتحكم */}
          <aside
            className={cn(
              "flex min-h-0 w-full min-w-0 shrink-0 flex-col overflow-hidden border-border/80 bg-muted/20",
              "max-h-[min(48dvh,26rem)] sm:max-h-[min(50dvh,28rem)]",
              "lg:max-h-full lg:h-full lg:min-w-0 lg:shrink lg:border-s"
            )}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                <span className="font-semibold text-foreground">{t("السلة", "Cart")}</span>
                {cartCount > 0 && (
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
                    {cartCount}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={cart.length === 0}
                className="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setCart([])}
              >
                {t("إفراغ", "Clear")}
              </Button>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
              {cart.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground">
                  {t("امسح أو اختر منتجاً لإضافته.", "Scan or tap a product to add.")}
                </p>
              ) : (
                cart.map((l) => {
                  const lineTotal = Math.round(l.price * l.quantity * 100) / 100;
                  const avail = availableByProductId[l.productId] ?? 0;
                  const lineProd = apiProducts.find((x) => String(x.id) === l.productId);
                  const minUnit = productMinSellUnit(lineProd);
                  return (
                    <div key={l.productId} className="rounded-xl border border-border/80 bg-card p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 truncate text-sm font-medium text-card-foreground">{l.productName}</p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 text-destructive hover:bg-destructive/10"
                          onClick={() => setCart((c) => c.filter((x) => x.productId !== l.productId))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <div className="space-y-0.5">
                          <p className="text-[10px] font-medium text-muted-foreground">
                            {t("سعر الوحدة", "Unit price")}
                            {minUnit > 0 ? (
                              <span className="tabular-nums"> ({t("الحد الأدنى", "min")} {minUnit.toFixed(2)})</span>
                            ) : null}
                          </p>
                          <Input
                            key={`${l.productId}-${l.price}-${l.quantity}`}
                            dir="ltr"
                            inputMode="decimal"
                            className="h-9 w-[5.5rem] rounded-lg tabular-nums text-sm"
                            defaultValue={l.price.toFixed(2)}
                            onBlur={(e) => {
                              const parsed = parseDecimalInput(e.target.value, false);
                              if (parsed == null || parsed <= 0) {
                                toast({
                                  title: t("سعر غير صالح", "Invalid price"),
                                  variant: "destructive",
                                });
                                e.currentTarget.value = l.price.toFixed(2);
                                return;
                              }
                              const rounded = Math.round(parsed * 100) / 100;
                              if (minUnit > 0 && rounded + 1e-9 < minUnit) {
                                toast({
                                  title: t("الحد الأدنى للبيع", "Minimum sell price"),
                                  description: t(
                                    `لا يقل عن ${minUnit.toFixed(2)} ${currency}`,
                                    `Must be at least ${minUnit.toFixed(2)} ${currency}`
                                  ),
                                  variant: "destructive",
                                });
                                e.currentTarget.value = l.price.toFixed(2);
                                return;
                              }
                              setCart((prev) =>
                                prev.map((row) =>
                                  row.productId === l.productId ? { ...row, price: rounded } : row
                                )
                              );
                            }}
                          />
                        </div>
                        <p className="pb-2 text-xs text-muted-foreground tabular-nums">
                          × {l.quantity} = {lineTotal.toFixed(2)} {currency}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/50 p-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => decrementLine(l.productId)}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <span className="min-w-[1.5rem] text-center text-sm tabular-nums">{l.quantity}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            disabled={l.quantity >= avail}
                            onClick={() => incrementLine(l.productId)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-foreground">{lineTotal.toFixed(2)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="shrink-0 space-y-3 border-t border-border/80 bg-card/50 p-4">
              <div className="flex justify-between border-b border-border/80 pb-2 text-base font-bold text-foreground">
                <span>{t("الإجمالي", "Total")}</span>
                <span className="tabular-nums text-primary">{total.toFixed(2)} {currency}</span>
              </div>

              {canPickCustomer && (
                <div>
                  <Label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("العميل", "Customer")}
                  </Label>
                  <Select value={selectedCustomerId} onValueChange={setSelectedCustomerId}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder={t("عميل نقدي", "Walk-in customer")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__cash__">{t("عميل نقدي", "Walk-in customer")}</SelectItem>
                      {apiCustomers.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}{c.phone ? ` — ${c.phone}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t("طريقة الدفع", "Payment method")}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: "cash" as const, icon: Banknote, label: t("نقدي", "Cash") },
                      { id: "card" as const, icon: CreditCard, label: t("بطاقة", "Card") },
                      { id: "click" as const, icon: MousePointerClick, label: t("كليك", "Cliq") },
                      { id: "split" as const, icon: Split, label: t("مقسّم", "Split") },
                    ] as const
                  ).map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      disabled={cart.length === 0}
                      onClick={() => {
                        if (cart.length === 0) return;
                        setPosPaymentMethod(id);
                        setSplitError(null);
                        if (id === "split") {
                          setSplitCash(total.toFixed(2));
                          setSplitCard("");
                          setSplitClick("");
                        }
                      }}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-xl border-2 py-2.5 text-xs font-medium transition-colors",
                        posPaymentMethod === id
                          ? "border-primary bg-primary/10 text-primary shadow-sm"
                          : "border-border bg-muted/30 text-muted-foreground hover:bg-muted/60",
                        cart.length === 0 && "cursor-not-allowed opacity-45"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {posPaymentMethod === "split" ? (
                <div className="space-y-2 rounded-xl border border-border/80 bg-muted/20 p-3">
                  <p className="text-xs font-medium text-foreground">
                    {t("قسّم المبلغ على الطرق (مجموعها = الإجمالي)", "Split amounts (must sum to total)")}
                  </p>
                  <div className="grid gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-muted-foreground">{t("نقدي", "Cash")}</Label>
                      <Input
                        dir="ltr"
                        inputMode="decimal"
                        className={cn("h-10 rounded-lg tabular-nums", splitError && "border-destructive")}
                        value={splitCash}
                        onChange={(e) => {
                          setSplitCash(e.target.value);
                          setSplitError(null);
                        }}
                        placeholder="0"
                        disabled={cart.length === 0}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-muted-foreground">{t("بطاقة", "Card")}</Label>
                      <Input
                        dir="ltr"
                        inputMode="decimal"
                        className={cn("h-10 rounded-lg tabular-nums", splitError && "border-destructive")}
                        value={splitCard}
                        onChange={(e) => {
                          setSplitCard(e.target.value);
                          setSplitError(null);
                        }}
                        placeholder="0"
                        disabled={cart.length === 0}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-muted-foreground">{t("كليك", "Cliq")}</Label>
                      <Input
                        dir="ltr"
                        inputMode="decimal"
                        className={cn("h-10 rounded-lg tabular-nums", splitError && "border-destructive")}
                        value={splitClick}
                        onChange={(e) => {
                          setSplitClick(e.target.value);
                          setSplitError(null);
                        }}
                        placeholder="0"
                        disabled={cart.length === 0}
                      />
                    </div>
                  </div>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {t("المجموع", "Sum")}: {splitSumPreview != null ? splitSumPreview.toFixed(2) : "—"} {currency}{" "}
                    / {t("المطلوب", "Due")}: {total.toFixed(2)} {currency}
                  </p>
                  {splitError && <p className="text-xs text-destructive">{splitError}</p>}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="pos-paid-received" className="text-xs text-muted-foreground">
                    {posPaymentMethod === "cash"
                      ? t("المبلغ المستلم (نقدي)", "Cash received")
                      : posPaymentMethod === "card"
                        ? t("المبلغ المدفوع (بطاقة)", "Amount paid (card)")
                        : t("المبلغ المدفوع (كليك)", "Amount paid (Cliq)")}
                  </Label>
                  <Input
                    id="pos-paid-received"
                    dir="ltr"
                    inputMode="decimal"
                    className={cn(
                      "h-11 rounded-xl tabular-nums",
                      paidReceivedError && "border-destructive focus-visible:ring-destructive"
                    )}
                    value={paidReceivedInput}
                    onChange={(e) => {
                      setPaidReceivedInput(e.target.value);
                      setPaidReceivedError(null);
                    }}
                    placeholder={t("أدخل المبلغ...", "Enter amount...")}
                    disabled={cart.length === 0}
                  />
                  {paidReceivedError && (
                    <p className="text-xs text-destructive">{paidReceivedError}</p>
                  )}
                  {changeDue != null && changeDue > 0 && !paidReceivedError && cart.length > 0 && (
                    <p className="text-xs font-medium text-success">
                      {t("الباقي للعميل", "Change due")}: {changeDue.toFixed(2)} {currency}
                    </p>
                  )}
                </div>
              )}

              <Button
                className="h-12 w-full rounded-xl text-base font-semibold shadow-md shadow-primary/20"
                size="lg"
                disabled={cart.length === 0 || saleMutation.isPending}
                onClick={() => completeSale(false)}
              >
                {saleMutation.isPending ? t("جاري التسجيل...", "Saving...") : t("إتمام البيع", "Complete Sale")}
              </Button>

              <Button
                type="button"
                variant="secondary"
                className="h-12 w-full rounded-xl text-base font-semibold gap-2 border border-border"
                size="lg"
                disabled={cart.length === 0 || saleMutation.isPending}
                onClick={() => completeSale(true)}
              >
                <Printer className="h-5 w-5 shrink-0" />
                {saleMutation.isPending
                  ? t("جاري التسجيل...", "Saving...")
                  : t("إتمام البيع مع طباعة الفاتورة", "Complete sale & print invoice")}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full rounded-xl text-destructive hover:bg-destructive/10"
                onClick={() => navigate("/")}
              >
                <XCircle className="h-4 w-4" />
                {t("إلغاء", "Cancel")}
              </Button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
