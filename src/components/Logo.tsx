import { cn } from "@/lib/utils";
import { useLanguage } from "@/contexts/LanguageContext";
import { getAppLogoUrl } from "@/lib/appLogo";

type LogoVariant = "sidebar" | "auth";

const variantClass: Record<LogoVariant, string> = {
  sidebar: "h-[5.5rem] w-auto max-w-[10rem] object-contain",
  auth: "h-52 w-auto max-w-[14rem] object-contain",
};

interface LogoProps {
  variant?: LogoVariant;
  className?: string;
  alt?: string;
}

export function Logo({ variant = "sidebar", className, alt }: LogoProps) {
  const { language, t } = useLanguage();
  const src = getAppLogoUrl(language);

  return (
    <img
      key={src}
      src={src}
      alt={alt ?? t("توربو ERP", "Turbo ERP")}
      className={cn(
        variantClass[variant],
        "object-contain transition-opacity duration-300 ease-out animate-in fade-in",
        className,
      )}
    />
  );
}
