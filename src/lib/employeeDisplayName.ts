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
