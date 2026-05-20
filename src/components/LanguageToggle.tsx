import { Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

export function LanguageToggle() {
  const { language, toggleLanguage } = useLanguage();

  return (
    <Button
      variant="outline"
      size="icon"
      onClick={toggleLanguage}
      className={cn(
        "relative w-10 h-10 rounded-full border-2 border-primary/30 bg-background/80 backdrop-blur-sm",
        "hover:border-primary hover:bg-primary/10 hover:scale-110",
        "transition-all duration-500 ease-out",
        "shadow-lg hover:shadow-primary/20"
      )}
      aria-label={language === "ar" ? "Switch to English" : "التبديل إلى العربية"}
    >
      <div className="relative flex items-center justify-center">
        <Languages className="h-5 w-5 text-primary transition-transform duration-300" />
        <span className="absolute -bottom-0.5 -right-0.5 text-[8px] font-bold text-primary">
          {language === "ar" ? "EN" : "ع"}
        </span>
      </div>
    </Button>
  );
}
