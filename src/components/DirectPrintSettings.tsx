import { useCallback, useEffect, useState } from "react";
import { Bluetooth, Loader2, Printer, CheckCircle2, Smartphone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "sonner";
import {
  type DirectPrintSettings,
  type PaperWidthMm,
  type PrinterConnectionType,
  connectBluetoothPrinter,
  disconnectPrinter,
  getConnectedPrinterLabel,
  getDirectPrintSettings,
  isPrinterConnected,
  isWebBluetoothSupported,
  printDirectTestInvoice,
  saveDirectPrintSettings,
} from "@/lib/directPrint";

export function DirectPrintSettingsCard() {
  const { t, language } = useLanguage();
  const [settings, setSettings] = useState<DirectPrintSettings>(() => getDirectPrintSettings());
  const [connecting, setConnecting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState<string | null>(() => getConnectedPrinterLabel());

  const refreshConnection = useCallback(() => {
    setDeviceLabel(getConnectedPrinterLabel());
  }, []);

  useEffect(() => {
    refreshConnection();
    const id = window.setInterval(refreshConnection, 2000);
    return () => window.clearInterval(id);
  }, [refreshConnection]);

  const patch = (partial: Partial<DirectPrintSettings>) => {
    const next = saveDirectPrintSettings(partial);
    setSettings(next);
  };

  const handleConnect = async () => {
    if (settings.connectionType !== "bluetooth") {
      toast.message(
        t("استخدم بلوتوث حراري", "Use thermal Bluetooth"),
        {
          description: t(
            "طابعات 80mm المحمولة تعمل عبر بلوتوث ESC/POS — لا حاجة لتطبيق خارجي.",
            "80mm portable printers work via Bluetooth ESC/POS — no external app needed."
          ),
        }
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      toast.error(
        t("استخدم متصفح Chrome", "Use Chrome browser"),
        {
          description: t(
            "Web Bluetooth غير مدعوم في Safari أو Firefox. افتح النظام من Chrome على الجوال أو الكمبيوتر.",
            "Web Bluetooth is not supported in Safari or Firefox. Open the app in Chrome on phone or PC."
          ),
        }
      );
      return;
    }
    setConnecting(true);
    try {
      const name = await connectBluetoothPrinter();
      setDeviceLabel(name);
      setSettings(getDirectPrintSettings());
      toast.success(t("تم ربط الطابعة", "Printer connected"), {
        description: t(
          `${name} — أي زر طباعة في النظام سيرسل الفاتورة مباشرة`,
          `${name} — any print button will send receipts directly`
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel|abort/i.test(msg)) {
        toast.error(t("فشل الربط", "Connection failed"), { description: msg });
      }
    } finally {
      setConnecting(false);
      refreshConnection();
    }
  };

  const handleDisconnect = async () => {
    await disconnectPrinter();
    setDeviceLabel(null);
    toast.message(t("تم فصل الطابعة", "Printer disconnected"));
    refreshConnection();
  };

  const handleTestPrint = async () => {
    if (settings.connectionType === "bluetooth" && !isPrinterConnected()) {
      toast.error(t("اربط الطابعة أولاً", "Connect the printer first"));
      return;
    }
    if (settings.connectionType !== "bluetooth") {
      toast.message(t("اختر بلوتوث حراري", "Select thermal Bluetooth"));
      return;
    }
    setTesting(true);
    try {
      await printDirectTestInvoice(language === "ar" ? "ar" : "en");
      toast.success(t("تم إرسال فاتورة الاختبار للطابعة", "Test invoice sent to printer"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("فشل اختبار الطابعة", "Printer test failed"));
    } finally {
      setTesting(false);
    }
  };

  const displayDevice =
    deviceLabel ||
    settings.deviceName ||
    t("غير مربوطة", "Not connected");

  const setupSteps = [
    t("شغّل الطابعة وفعّل البلوتوث عليها", "Turn on the printer and enable Bluetooth"),
    t("افتح النظام من Chrome (جوال أو كمبيوتر)", "Open the app in Chrome (phone or PC)"),
    t("اختر «بلوتوث حراري» واضغط «ربط الطابعة»", "Select Thermal Bluetooth and tap Connect printer"),
    t("اضبط عرض الورق 58/80 mm ثم اضغط «اختبار الطابعة»", "Set paper width to 58/80 mm then Test printer"),
    t("اطبع من أي صفحة: مبيعات، POS، عملاء، ملخص يومي", "Print from any page: Sales, POS, Customers, daily summary"),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bluetooth className="h-5 w-5 text-primary shrink-0" />
          {t("الطباعة المباشرة — طابعة 80mm محمولة", "Direct printing — 80mm portable")}
        </CardTitle>
        <CardDescription>
          {t(
            "لا تحتاج برنامج Xprinter منفصل: النظام يتكلم ESC/POS مباشرة. على الكمبيوتر يمكنك تثبيت Bill product driver من موقع Xprinter للطباعة عبر USB فقط.",
            "No separate Xprinter app needed: the system speaks ESC/POS directly. On PC you may install Bill product driver from Xprinter site for USB printing only."
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 space-y-2">
          <p className="text-sm font-medium flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-primary" />
            {t("خطوات الإعداد (مرة واحدة لكل جلسة)", "Setup steps (once per session)")}
          </p>
          <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
            {setupSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>

        <div className="space-y-2">
          <Label>{t("نوع الطابعة", "Printer type")}</Label>
          <Select
            value={settings.connectionType}
            onValueChange={(v) => patch({ connectionType: v as PrinterConnectionType })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bluetooth">
                {t("بلوتوث حراري ESC/POS (موصى به)", "Thermal Bluetooth ESC/POS (recommended)")}
              </SelectItem>
              <SelectItem value="system">
                {t("طابعة النظام (طابعات مكتبية فقط)", "System printer (office printers only)")}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {settings.connectionType === "bluetooth"
              ? t(
            "طابعات 58/80mm المحمولة (Xprinter وغيرها) — يطلب اختيار الجهاز مرة كل جلسة متصفح",
            "58/80mm portable printers (Xprinter etc.) — select device once per browser session"
                )
              : t(
                  "لا تستخدم طابعة النظام للطابعات الحرارية — النص العربي يظهر مشوّهاً",
                  "Do not use system print for thermal printers — Arabic text will be garbled"
                )}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{t("الجهاز الحالي", "Current device")}</p>
            <p className="font-medium truncate flex items-center gap-2">
              <Printer className="h-4 w-4 shrink-0 text-muted-foreground" />
              {displayDevice}
              {isPrinterConnected() && (
                <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {isPrinterConnected() ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void handleDisconnect()}>
                {t("فصل", "Disconnect")}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              className="gap-2"
              disabled={connecting || settings.connectionType !== "bluetooth"}
              onClick={() => void handleConnect()}
            >
              {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bluetooth className="h-4 w-4" />}
              {t("ربط الطابعة", "Connect printer")}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 p-3">
          <div className="space-y-0.5">
            <Label htmlFor="direct-print-enabled">{t("تفعيل الطباعة المباشرة", "Enable direct printing")}</Label>
            <p className="text-xs text-muted-foreground max-w-md">
              {t(
                "يُفعَّل تلقائياً عند ربط الطابعة. أي زر طباعة في المبيعات أو POS أو العملاء يرسل الفاتورة مباشرة.",
                "Enabled automatically when you connect. Any print button in Sales, POS, or Customers sends directly."
              )}
            </p>
          </div>
          <Switch
            id="direct-print-enabled"
            checked={settings.enabled}
            onCheckedChange={(checked) => patch({ enabled: checked })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{t("عرض الورق", "Paper width")}</Label>
            <Select
              value={String(settings.paperWidthMm)}
              onValueChange={(v) => patch({ paperWidthMm: Number(v) as PaperWidthMm })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="58">58 mm</SelectItem>
                <SelectItem value="80">80 mm {t("(طابعة محمولة)", "(portable)")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
            <div>
              <Label htmlFor="cut-paper">{t("قص الورق بعد الطباعة", "Cut paper after print")}</Label>
              <p className="text-xs text-muted-foreground">
                {settings.cutAfterPrint ? t("مفعّل", "Enabled") : t("معطّل", "Disabled")}
              </p>
            </div>
            <Switch
              id="cut-paper"
              checked={settings.cutAfterPrint}
              onCheckedChange={(checked) => patch({ cutAfterPrint: checked })}
            />
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          className="gap-2"
          disabled={testing || settings.connectionType !== "bluetooth" || !isPrinterConnected()}
          onClick={() => void handleTestPrint()}
        >
          {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {t("اختبار الطابعة", "Test printer")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {t(
            "ينشئ النظام فاتورة تجريبية كصورة ثم يرسلها مباشرة للطابعة المربوطة حالياً.",
            "The system creates a sample invoice image and sends it directly to the currently connected printer."
          )}
        </p>
      </CardContent>
    </Card>
  );
}
