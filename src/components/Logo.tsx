import { cn } from "@/lib/utils";
import { useLanguage } from "@/contexts/LanguageContext";
import { APP_MARK_URL, getAppLogoUrl } from "@/lib/appLogo";

type LogoVariant = "sidebar" | "auth" | "mark";

const variantClass: Record<LogoVariant, string> = {
  sidebar: "h-auto w-full max-w-[13.5rem] object-contain",
  auth: "h-auto w-full max-w-[28rem] object-contain",
  mark: "h-12 w-12 object-contain",
};

interface LogoProps {
  variant?: LogoVariant;
  className?: string;
  alt?: string;
}

export function Logo({ variant = "sidebar", className, alt }: LogoProps) {
  const { language, t } = useLanguage();
  const src = variant === "mark" ? APP_MARK_URL : getAppLogoUrl(language);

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
