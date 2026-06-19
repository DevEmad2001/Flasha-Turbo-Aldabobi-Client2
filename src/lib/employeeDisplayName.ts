/** Returns a single display name, avoiding duplicate identical labels (e.g. name + username). */
export function pickEmployeeDisplayName(
  ...sources: (string | null | undefined)[]
): string {
  const seen = new Set<string>();
  for (const source of sources) {
    const trimmed = String(source ?? "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    return trimmed;
  }
  return "";
}

/** Fixes labels accidentally stored/displayed doubled (e.g. محمدمحمد → محمد). */
export function normalizeEmployeeDisplayLabel(
  ...sources: (string | null | undefined)[]
): string {
  const raw = pickEmployeeDisplayName(...sources);
  if (!raw) return "";
  if (raw.length >= 2 && raw.length % 2 === 0) {
    const half = raw.length / 2;
    const head = raw.slice(0, half);
    const tail = raw.slice(half);
    if (head === tail) return head;
  }
  return raw;
}
