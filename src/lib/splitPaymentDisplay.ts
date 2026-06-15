/** تسميات طرق الدفع للعرض على الفاتورة والواجهة */

export function payMethodLabelAr(code: string | null | undefined): string {
  const c = String(code || "").trim().toLowerCase();
  const map: Record<string, string> = {
    cash: "نقدي",
    card: "بطاقة",
    click: "كليك",
    wallet: "محفظة",
    split: "مقسّم",
    credit: "ذمة",
    suspended: "فاتورة معلقة",
    pending: "بانتظار الموافقة",
  };
  return map[c] || (c || "—");
}

export function payMethodLabelEn(code: string | null | undefined): string {
  const c = String(code || "").trim().toLowerCase();
  const map: Record<string, string> = {
    cash: "Cash",
    card: "Card",
    click: "Cliq",
    wallet: "Wallet",
    split: "Split",
    credit: "Credit",
    suspended: "Suspended invoice",
    pending: "Pending approval",
  };
  return map[c] || (c || "—");
}

export function formatMoneyJod(n: number): string {
  return (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
}

type PayLine = { amount?: number; payMethod?: string | null; method?: string };

/** سطر واحد للفاتورة: «نقدي 2.50 د.أ — كليك 2.50 د.أ» */
export function formatPaymentBreakdownDisplay(lines: PayLine[] | undefined, lang: "ar" | "en"): string {
  const label = lang === "ar" ? payMethodLabelAr : payMethodLabelEn;
  const sep = lang === "ar" ? " — " : " · ";
  const currency = lang === "ar" ? "د.أ" : "JOD";
  const parts = (lines || [])
    .map((l) => ({
      amt: Math.round((Number(l.amount) || 0) * 100) / 100,
      method: String(l.payMethod ?? l.method ?? "").trim().toLowerCase(),
    }))
    .filter((l) => l.amt > 0 && l.method)
    .map((l) => `${label(l.method)} ${formatMoneyJod(l.amt)} ${currency}`);
  return parts.join(sep);
}
