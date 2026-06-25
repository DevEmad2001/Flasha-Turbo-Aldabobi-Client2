import { useCallback, useEffect, useState } from "react";
import { Bluetooth, Loader2, Printer, CheckCircle2 } from "lucide-react";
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
  isWebSerialSupported,
  isWebUsbSupported,
  printDirectTestReceipt,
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
        t("استخدم طباعة النظام", "Use system print"),
        {
          description: t(
            "USB و Serial وطابعة النظام تستخدم نافذة الطباعة الافتراضية للمتصفح.",
            "USB, Serial, and system printer use the browser print dialog."
          ),
        }
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      toast.error(t("البلوتوث غير مدعوم في هذا المتصفح", "Bluetooth is not supported in this browser"));
      return;
    }
    setConnecting(true);
    try {
      const name = await connectBluetoothPrinter();
      setDeviceLabel(name);
      toast.success(t("تم ربط الطابعة", "Printer connected"), { description: name });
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
      toast.message(
        t("طباعة اختبار", "Test print"),
        {
          description: t(
            "فعّل الطباعة المباشرة مع بلوتوث لإرسال اختبار ESC/POS، أو استخدم أي زر طباعة في النظام مع طابعة النظام.",
            "Enable direct print with Bluetooth for ESC/POS test, or use any print button with system printer."
          ),
        }
      );
      return;
    }
    setTesting(true);
    try {
      await printDirectTestReceipt(language === "ar" ? "ar" : "en");
      toast.success(t("تم إرسال طباعة الاختبار", "Test print sent"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("فشلت طباعة الاختبار", "Test print failed"));
    } finally {
      setTesting(false);
    }
  };

  const connectionHint: Record<PrinterConnectionType, string> = {
    bluetooth: t(
      "طابعات 58/80mm عبر BLE — يطلب الاختيار مرة كل جلسة",
      "58/80mm printers via BLE — select once per session"
    ),
    usb: t("USB عبر WebUSB (Chrome/Edge) — قد يطلب إذن الجهاز", "USB via WebUSB (Chrome/Edge) — may prompt for device"),
    serial: t("Serial عبر Web Serial API", "Serial via Web Serial API"),
    system: t("نافذة طباعة المتصفح (أي طابعة مثبتة)", "Browser print dialog (any installed printer)"),
  };

  const displayDevice =
    deviceLabel ||
    settings.deviceName ||
    t("غير مربوطة", "Not connected");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bluetooth className="h-5 w-5 text-primary shrink-0" />
          {t("الطباعة المباشرة", "Direct printing")}
        </CardTitle>
        <CardDescription>
          {t(
            "يدعم بلوتوث، USB، Serial، وطابعة النظام لأي ورق. اختر النوع المناسب لطابعتك.",
            "Supports Bluetooth, USB, Serial, and system printer for any paper. Choose the type that fits your printer."
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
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
                {t("بلوتوث حراري (ESC/POS)", "Thermal Bluetooth (ESC/POS)")}
              </SelectItem>
              <SelectItem value="usb" disabled={!isWebUsbSupported()}>
                USB {isWebUsbSupported() ? "" : `(${t("غير مدعوم", "unsupported")})`}
              </SelectItem>
              <SelectItem value="serial" disabled={!isWebSerialSupported()}>
                Serial {isWebSerialSupported() ? "" : `(${t("غير مدعوم", "unsupported")})`}
              </SelectItem>
              <SelectItem value="system">
                {t("طابعة النظام", "System printer")}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{connectionHint[settings.connectionType]}</p>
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
                "عند التفعيل، أي زر طباعة في النظام يرسل الفاتورة مباشرة عبر الوسيلة المختارة (بلوتوث مربوط).",
                "When enabled, any print button sends the invoice directly via the selected method (connected Bluetooth)."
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
                <SelectItem value="80">80 mm</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t(
                "ملاحظة: المتصفح قد يطلب اختيار الجهاز عند أول طباعة في الجلسة",
                "Note: the browser may ask to pick the device on the first print in a session"
              )}
            </p>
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
          disabled={testing}
          onClick={() => void handleTestPrint()}
        >
          {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {t("طباعة اختبار", "Test print")}
        </Button>
      </CardContent>
    </Card>
  );
}
