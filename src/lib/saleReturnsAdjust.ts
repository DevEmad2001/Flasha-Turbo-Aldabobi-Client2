import type { Return } from "@/api/returns";

const approvedReturnStatus = (st: string) => st === "مقبول" || st === "مقبول – تم الإخراج";

export function buildSaleStatusById(sales: { id: string; status?: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const s of sales) {
    m.set(String(s.id), String(s.status || ""));
  }
  return m;
}

export function isCancelledSaleStatus(status: string | undefined): boolean {
  return status === "cancelled" || status === "ملغي";
}

/** مرتجعات عميل مقبولة مربوطة بفاتورة → كمية مرتجعة لكل منتج */
export function returnedQtyByInvoiceFromReturns(returns: Return[]): Map<string, Map<string, number>> {
  const m = new Map<string, Map<string, number>>();
  for (const r of returns) {
    if (r.returnType !== "عميل" || !approvedReturnStatus(r.status || "") || !r.products?.length) continue;
    for (const p of r.products) {
      const inv = p.invoiceId ? String(p.invoiceId).trim() : "";
      if (!inv) continue;
      if (!m.has(inv)) m.set(inv, new Map());
      const pm = m.get(inv)!;
      const pid = String(p.productId);
      pm.set(pid, (pm.get(pid) || 0) + (Number(p.quantity) || 0));
    }
  }
  return m;
}

export function getReturnedQtyForInvoice(
  returnedQtyByInvoice: Map<string, Map<string, number>>,
  invoiceId: string,
  productId: string
): number {
  return returnedQtyByInvoice.get(String(invoiceId))?.get(String(productId)) ?? 0;
}

type SaleLine = { productId: string; quantity?: number; price?: number };

type SaleLike = {
  id: string;
  status?: string;
  total?: number;
  paidAmount?: number;
  products?: SaleLine[];
};

/** إجمالي ومتبقٍ بعد خصم مرتجعات العميل المقبولة (نفس منطق صفحة المبيعات) */
export function adjustedSaleTotals(
  sale: SaleLike,
  returnedQtyByInvoice: Map<string, Map<string, number>>
): { total: number; remainingAmount: number; paidAmount: number } {
  if (isCancelledSaleStatus(sale.status)) {
    return {
      total: 0,
      remainingAmount: 0,
      paidAmount: Number(sale.paidAmount) || 0,
    };
  }
  let returnVal = 0;
  const invMap = returnedQtyByInvoice.get(String(sale.id));
  if (sale.products && invMap) {
    for (const p of sale.products) {
      const retQty = invMap.get(String(p.productId)) || 0;
      if (retQty > 0) {
        returnVal += retQty * (Number(p.price) || 0);
      }
    }
  }
  const total = Math.max(0, (Number(sale.total) || 0) - returnVal);
  const paid = Number(sale.paidAmount) || 0;
  const remaining = Math.max(0, total - paid);
  return { total, remainingAmount: remaining, paidAmount: paid };
}

type ReturnLine = { invoiceId?: string; price?: number; quantity?: number; cost?: number };

/**
 * لا نخصم من الإيراد مرتجع مربوط بفاتورة ملغاة (البيع أصلاً خارج الإجمالي).
 * مرتجع المستودع لا يُخصم من الإيراد.
 */
export function customerReturnLineCountsTowardRevenue(
  ret: Pick<Return, "returnType" | "status">,
  item: ReturnLine,
  saleStatusById: Map<string, string>
): boolean {
  if (!approvedReturnStatus(ret.status || "") || ret.returnType !== "عميل") return false;
  const inv = item.invoiceId ? String(item.invoiceId).trim() : "";
  if (inv && isCancelledSaleStatus(saleStatusById.get(inv))) return false;
  return true;
}

export function customerReturnLineRevenue(
  ret: Pick<Return, "returnType" | "status">,
  item: ReturnLine,
  saleStatusById: Map<string, string>
): number {
  if (!customerReturnLineCountsTowardRevenue(ret, item, saleStatusById)) return 0;
  return (Number(item.price) || 0) * (Number(item.quantity) || 0);
}

export function customerReturnLineProfit(
  ret: Pick<Return, "returnType" | "status">,
  item: ReturnLine,
  saleStatusById: Map<string, string>
): number {
  if (!customerReturnLineCountsTowardRevenue(ret, item, saleStatusById)) return 0;
  const price = Number(item.price) || 0;
  const cost = Number(item.cost) || 0;
  return (price - cost) * (Number(item.quantity) || 0);
}

export function customerReturnLineQty(
  ret: Pick<Return, "returnType" | "status">,
  item: ReturnLine,
  saleStatusById: Map<string, string>
): number {
  if (!customerReturnLineCountsTowardRevenue(ret, item, saleStatusById)) return 0;
  return Number(item.quantity) || 0;
}

/** توزيع قيمة المرتجعات على دفع فوري vs ذمة حسب فاتورة البيع الأصلية */
export function splitCustomerReturnValueByPaymentMethod(
  returns: Return[],
  sales: { id: string; paymentMethod?: string }[],
  saleStatusById: Map<string, string>
): { immediate: number; credit: number } {
  const methodBySaleId = new Map(sales.map((s) => [String(s.id), s.paymentMethod || ""]));
  const immediateMethods = new Set(["cash", "card", "wallet", "split", "click"]);
  let immediate = 0;
  let credit = 0;
  for (const r of returns) {
    if (!approvedReturnStatus(r.status || "")) continue;
    for (const p of r.products || []) {
      if (!customerReturnLineCountsTowardRevenue(r, p, saleStatusById)) continue;
      const val = (Number(p.price) || 0) * (Number(p.quantity) || 0);
      const inv = p.invoiceId ? String(p.invoiceId).trim() : "";
      const method = inv ? methodBySaleId.get(inv) : "";
      if (method === "credit") credit += val;
      else if (immediateMethods.has(method || "")) immediate += val;
      else immediate += val;
    }
  }
  return { immediate, credit };
}
