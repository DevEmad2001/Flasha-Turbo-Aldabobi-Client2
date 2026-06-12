/** يستخرج اسم المنتج فقط من نص OCR (بدون أرقام أو باركود بعد الشرطة) */
export function extractProductNameFromOcr(raw: string): string {
  const lines = String(raw || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const letterScore = (text: string) => {
    const letters = (text.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length;
    const digits = (text.match(/\d/g) || []).length;
    return letters * 2 - digits;
  };

  const stripTrailingCodes = (text: string) =>
    text
      .replace(/\s*[-–—|]\s*[\d\s./:]+$/, "")
      .replace(/\s+\d{4,}[\d\s./-]*$/, "")
      .replace(/\s{2,}/g, " ")
      .trim();

  const pickFromLine = (line: string) => {
    const dashSplit = line.split(/\s*[-–—|]\s+/);
    if (dashSplit.length > 1) {
      const first = dashSplit[0].trim();
      const second = dashSplit[1]?.trim() || "";
      if (letterScore(first) >= letterScore(second) && /[\u0600-\u06FFa-zA-Z]/.test(first)) {
        return stripTrailingCodes(first);
      }
    }
    return stripTrailingCodes(line);
  };

  let best = "";
  let bestScore = -Infinity;
  for (const line of lines) {
    const candidate = pickFromLine(line);
    if (!candidate || !/[\u0600-\u06FFa-zA-Z]/.test(candidate)) continue;
    const score = letterScore(candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  if (!best && lines.length) {
    best = pickFromLine(lines.join(" "));
  }

  return best.replace(/\s{2,}/g, " ").trim();
}
