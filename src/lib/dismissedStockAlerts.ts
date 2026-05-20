const STORAGE_KEY = "flasha-dismissed-stock-alert-keys";

export function stockAlertKeyMain(productId: string | number): string {
  return `main:${String(productId)}`;
}

export function stockAlertKeyEmployee(warehouseId: string | number, productId: string | number): string {
  return `emp:${String(warehouseId)}:${String(productId)}`;
}

export function loadDismissedStockAlertKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

export function saveDismissedStockAlertKeys(keys: Set<string>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys]));
}

/** Keep dismissals only while the same low-stock condition is still active; clear when stock recovers. */
export function pruneDismissedAgainstActiveKeys(
  dismissed: Set<string>,
  activeLowStockKeys: Set<string>
): Set<string> {
  const next = new Set<string>();
  for (const k of dismissed) {
    if (activeLowStockKeys.has(k)) next.add(k);
  }
  return next;
}
