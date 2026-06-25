import { useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { updateAppSettingsSessionIdle, updateAppSettingsLogo } from "@/api/appSettings";
import { getInvoiceLogoUrl, setInvoiceLogoUrl } from "@/lib/printSaleInvoice";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNavigate } from "react-router-dom";
import { Settings, Loader2, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { DirectPrintSettingsCard } from "@/components/DirectPrintSettings";

const MIN_MINUTES = 1;
const MAX_MINUTES = 24 * 60;

export default function AppSettings() {
  const { t, isRTL } = useLanguage();
  const { user, refreshSessionPolicy } = useAuth();
  const navigate = useNavigate();
  const [minutes, setMinutes] = useState(String(user?.sessionIdleTimeoutMinutes ?? 3));
  const [saving, setSaving] = useState(false);
  const [logoUrl, setLogoUrl] = useState(user?.invoiceLogoUrl || getInvoiceLogoUrl());
  const [savingLogo, setSavingLogo] = useState(false);

  const isAdminUser =
    user?.role === "admin" || String(user?.role || "").trim() === "مدير النظام";

  if (!isAdminUser) {
    return (
      <div className="app-page-root max-w-lg mx-auto p-4 space-y-4" dir={isRTL ? "rtl" : "ltr"}>
        <p className="text-muted-foreground">{t("هذه الصفحة للمدير فقط.", "This page is for administrators only.")}</p>
        <Button variant="outline" onClick={() => navigate("/")}>
          {t("العودة للرئيسية", "Back to home")}
        </Button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(String(minutes).trim(), 10);
    if (!Number.isFinite(n) || n < MIN_MINUTES || n > MAX_MINUTES) {
      toast.error(t(`أدخل رقماً بين ${MIN_MINUTES} و ${MAX_MINUTES} (دقيقة).`, `Enter a number between ${MIN_MINUTES} and ${MAX_MINUTES} (minutes).`));
      return;
    }
    setSaving(true);
    try {
      await updateAppSettingsSessionIdle(n);
      await refreshSessionPolicy();
      toast.success(t("تم حفظ مدة الجلسة.", "Session duration saved."));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitLogo = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = String(logoUrl || "").trim();
    if (!url) {
      toast.error(t("أدخل رابط الشعار.", "Enter a logo URL."));
      return;
    }
    setSavingLogo(true);
    try {
      const res = await updateAppSettingsLogo(url);
      const saved = res.invoiceLogoUrl || url;
      setInvoiceLogoUrl(saved);
      setLogoUrl(saved);
      toast.success(t("تم حفظ شعار الفواتير.", "Invoice logo saved."));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
    } finally {
      setSavingLogo(false);
    }
  };

  return (
    <div className="app-page-root max-w-2xl mx-auto space-y-6 animate-fade-in px-2 sm:px-4" dir={isRTL ? "rtl" : "ltr"}>
      <div className="flex items-center gap-2">
        <Settings className="h-7 w-7 text-primary shrink-0" />
        <h1 className="text-xl font-bold">{t("إعدادات النظام", "System settings")}</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("مدة الجلسة (خمول)", "Session idle timeout")}</CardTitle>
          <CardDescription>
            {t(
              "بعد هذه المدة من دون نشاط (حركة، ضغط مفتاح، تمرير، لمس) يُسجَّل خروج المستخدم تلقائياً. القيمة بالدقائق (١–١٤٤٠).",
              "After this period with no activity (mouse, keys, scroll, touch), the user is logged out automatically. Value in minutes (1–1440).",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sessionMinutes">{t("الدقائق", "Minutes")}</Label>
              <Input
                id="sessionMinutes"
                type="number"
                min={MIN_MINUTES}
                max={MAX_MINUTES}
                inputMode="numeric"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("حفظ", "Save")}
              </Button>
              <Button type="button" variant="outline" onClick={() => navigate("/")} disabled={saving}>
                {t("إلغاء", "Cancel")}
                <ArrowRight className={`h-4 w-4 ${isRTL ? "rotate-180" : ""}`} />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("شعار الفواتير", "Invoice logo")}</CardTitle>
          <CardDescription>
            {t(
              "رابط صورة الشعار الذي يظهر على الفواتير والإيصالات المطبوعة. يمكنك تغييره في أي وقت.",
              "Image URL of the logo shown on printed invoices and receipts. You can change it anytime.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmitLogo} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="logoUrl">{t("رابط الشعار", "Logo URL")}</Label>
              <Input
                id="logoUrl"
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="/logorepictnew.png"
                disabled={savingLogo}
              />
            </div>
            {logoUrl ? (
              <div className="rounded-md border p-3 bg-muted/30">
                <p className="text-xs text-muted-foreground mb-2">{t("معاينة", "Preview")}</p>
                <img src={logoUrl} alt="logo preview" className="max-h-16 object-contain" />
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" disabled={savingLogo}>
                {savingLogo ? <Loader2 className="h-4 w-4 animate-spin" /> : t("حفظ الشعار", "Save logo")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <DirectPrintSettingsCard />
    </div>
  );
}
