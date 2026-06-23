import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { X, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

// Common device versions for auto-suggestions
const commonVersions = [
  // iPhone
  "iPhone 6", "iPhone 6 Plus", "iPhone 6s", "iPhone 6s Plus",
  "iPhone 7", "iPhone 7 Plus", "iPhone 8", "iPhone 8 Plus",
  "iPhone X", "iPhone XR", "iPhone XS", "iPhone XS Max",
  "iPhone 11", "iPhone 11 Pro", "iPhone 11 Pro Max",
  "iPhone 12", "iPhone 12 Mini", "iPhone 12 Pro", "iPhone 12 Pro Max",
  "iPhone 13", "iPhone 13 Mini", "iPhone 13 Pro", "iPhone 13 Pro Max",
  "iPhone 14", "iPhone 14 Plus", "iPhone 14 Pro", "iPhone 14 Pro Max",
  "iPhone 15", "iPhone 15 Plus", "iPhone 15 Pro", "iPhone 15 Pro Max",
  "iPhone 16", "iPhone 16 Plus", "iPhone 16 Pro", "iPhone 16 Pro Max",
  "iPhone 17", "iPhone 17 Pro", "iPhone 17 Pro Max",
  // Samsung Galaxy S Series
  "Galaxy S10", "Galaxy S10+", "Galaxy S10e",
  "Galaxy S20", "Galaxy S20+", "Galaxy S20 Ultra", "Galaxy S20 FE",
  "Galaxy S21", "Galaxy S21+", "Galaxy S21 Ultra", "Galaxy S21 FE",
  "Galaxy S22", "Galaxy S22+", "Galaxy S22 Ultra",
  "Galaxy S23", "Galaxy S23+", "Galaxy S23 Ultra", "Galaxy S23 FE",
  "Galaxy S24", "Galaxy S24+", "Galaxy S24 Ultra",
  // Samsung Galaxy A Series
  "Galaxy A12", "Galaxy A13", "Galaxy A14", "Galaxy A15",
  "Galaxy A22", "Galaxy A23", "Galaxy A24", "Galaxy A25",
  "Galaxy A32", "Galaxy A33", "Galaxy A34", "Galaxy A35",
  "Galaxy A52", "Galaxy A53", "Galaxy A54", "Galaxy A55",
  "Galaxy A72", "Galaxy A73", "Galaxy A74",
  // Samsung Note Series
  "Galaxy Note 10", "Galaxy Note 10+",
  "Galaxy Note 20", "Galaxy Note 20 Ultra",
  // Samsung Z Series
  "Galaxy Z Flip", "Galaxy Z Flip 3", "Galaxy Z Flip 4", "Galaxy Z Flip 5",
  "Galaxy Z Fold", "Galaxy Z Fold 3", "Galaxy Z Fold 4", "Galaxy Z Fold 5",
  // Xiaomi Redmi Note
  "Redmi Note 9", "Redmi Note 9 Pro", "Redmi Note 9S",
  "Redmi Note 10", "Redmi Note 10 Pro", "Redmi Note 10S",
  "Redmi Note 11", "Redmi Note 11 Pro", "Redmi Note 11S",
  "Redmi Note 12", "Redmi Note 12 Pro", "Redmi Note 12 Pro+",
  "Redmi Note 13", "Redmi Note 13 Pro", "Redmi Note 13 Pro+",
  // Xiaomi
  "Xiaomi 11", "Xiaomi 11 Pro", "Xiaomi 11 Ultra",
  "Xiaomi 12", "Xiaomi 12 Pro", "Xiaomi 12 Ultra",
  "Xiaomi 13", "Xiaomi 13 Pro", "Xiaomi 13 Ultra",
  "Xiaomi 14", "Xiaomi 14 Pro", "Xiaomi 14 Ultra",
  // Poco
  "Poco X3", "Poco X4", "Poco X5", "Poco X6",
  "Poco F3", "Poco F4", "Poco F5", "Poco F6",
  "Poco M3", "Poco M4", "Poco M5", "Poco M6",
  // Huawei
  "Huawei P30", "Huawei P30 Pro", "Huawei P30 Lite",
  "Huawei P40", "Huawei P40 Pro", "Huawei P40 Lite",
  "Huawei P50", "Huawei P50 Pro",
  "Huawei Mate 30", "Huawei Mate 30 Pro",
  "Huawei Mate 40", "Huawei Mate 40 Pro",
  "Huawei Nova 7", "Huawei Nova 8", "Huawei Nova 9", "Huawei Nova 10",
  // OPPO
  "OPPO A15", "OPPO A16", "OPPO A17", "OPPO A18",
  "OPPO A54", "OPPO A55", "OPPO A57", "OPPO A58",
  "OPPO A74", "OPPO A76", "OPPO A77", "OPPO A78",
  "OPPO Reno 5", "OPPO Reno 6", "OPPO Reno 7", "OPPO Reno 8", "OPPO Reno 9", "OPPO Reno 10",
  "OPPO Find X3", "OPPO Find X5", "OPPO Find X6",
  // Vivo
  "Vivo V21", "Vivo V23", "Vivo V25", "Vivo V27", "Vivo V29",
  "Vivo Y15", "Vivo Y16", "Vivo Y17", "Vivo Y18",
  "Vivo Y33", "Vivo Y35", "Vivo Y36",
  // Infinix
  "Infinix Hot 10", "Infinix Hot 11", "Infinix Hot 12", "Infinix Hot 20",
  "Infinix Note 10", "Infinix Note 11", "Infinix Note 12", "Infinix Note 30",
  "Infinix Smart 5", "Infinix Smart 6", "Infinix Smart 7", "Infinix Smart 8",
  // Tecno
  "Tecno Spark 7", "Tecno Spark 8", "Tecno Spark 9", "Tecno Spark 10",
  "Tecno Camon 18", "Tecno Camon 19", "Tecno Camon 20",
  "Tecno Pova 3", "Tecno Pova 4", "Tecno Pova 5",
  // Model numbers
  "X663B", "X671B", "X672B", "X688B", "X689B",
  "SM-A125", "SM-A135", "SM-A145",
  "SM-A325", "SM-A335", "SM-A345",
  "SM-A525", "SM-A535", "SM-A545",
];

interface VersionInputProps {
  versions: string[];
  onChange: (versions: string[]) => void;
  label?: string;
  placeholder?: string;
}

export default function VersionInput({
  versions,
  onChange,
  label = "الإصدارات المدعومة",
  placeholder = "أضف إصدار (مثال: iPhone 12 Pro)"
}: VersionInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    if (!inputValue.trim()) return [];
    const query = inputValue.toLowerCase();
    return commonVersions
      .filter(v =>
        v.toLowerCase().includes(query) &&
        !versions.includes(v)
      )
      .slice(0, 10);
  }, [inputValue, versions]);

  const updateDropdownPosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const maxH = Math.min(192, Math.max(spaceBelow - 8, 120));
    const openAbove = spaceBelow < 160 && rect.top > spaceBelow;
    setDropdownStyle({
      position: "fixed",
      left: rect.left,
      width: rect.width,
      top: openAbove ? rect.top - maxH - 4 : rect.bottom + 4,
      maxHeight: maxH,
      zIndex: 9999,
    });
  }, []);

  useEffect(() => {
    if (!showSuggestions || suggestions.length === 0) return;
    updateDropdownPosition();
    const onReflow = () => updateDropdownPosition();
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);
    return () => {
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [showSuggestions, suggestions.length, updateDropdownPosition]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setShowSuggestions(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, []);

  const addVersion = (version: string) => {
    const trimmed = version.trim();
    if (trimmed && !versions.includes(trimmed)) {
      onChange([...versions, trimmed]);
    }
    setInputValue("");
    setShowSuggestions(false);
    inputRef.current?.focus();
  };

  const removeVersion = (version: string) => {
    onChange(versions.filter(v => v !== version));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && inputValue.trim()) {
      e.preventDefault();
      addVersion(inputValue);
    } else if (e.key === "Backspace" && !inputValue && versions.length > 0) {
      removeVersion(versions[versions.length - 1]);
    }
  };

  return (
    <div className="space-y-2" ref={containerRef}>
      <Label>{label}</Label>

      {versions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-2 rounded-lg border border-border bg-muted/30">
          {versions.map((version, index) => (
            <Badge
              key={index}
              variant="secondary"
              className="gap-1 pl-2 pr-1 py-1 text-sm max-w-full"
            >
              <span className="truncate">{version}</span>
              <button
                type="button"
                onClick={() => removeVersion(version)}
                className="hover:bg-destructive/20 rounded-full p-0.5 transition-colors shrink-0"
                aria-label={`إزالة ${version}`}
              >
                <X size={12} />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <div className="relative">
        <div className="flex gap-2">
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => {
              setShowSuggestions(true);
              updateDropdownPosition();
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="flex-1 min-w-0"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="shrink-0"
            onClick={() => addVersion(inputValue)}
            disabled={!inputValue.trim()}
          >
            <Plus size={16} />
          </Button>
        </div>

        {showSuggestions && suggestions.length > 0 && (
          <div
            ref={dropdownRef}
            style={dropdownStyle}
            className="bg-popover border border-border rounded-lg shadow-lg overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]"
          >
            <div className="p-1">
              {suggestions.map((suggestion, index) => (
                <button
                  key={index}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    addVersion(suggestion);
                  }}
                  onClick={() => addVersion(suggestion)}
                  className="w-full text-right px-3 py-2.5 text-sm rounded hover:bg-muted active:bg-muted transition-colors touch-manipulation"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        اضغط Enter لإضافة إصدار أو اختر من الاقتراحات
      </p>
    </div>
  );
}
