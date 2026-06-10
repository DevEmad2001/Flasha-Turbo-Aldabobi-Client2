import { cn } from "@/lib/utils";
import logoNew from "@/assets/logonew.png";

/** Public URL for print windows and PWA (same file in /public). */
export const LOGO_PUBLIC_URL = "/logonew.png";

type LogoVariant = "sidebar" | "auth" | "print";

const variantClass: Record<LogoVariant, string> = {
  sidebar: "h-[5.5rem] w-auto max-w-[10rem] object-contain",
  auth: "h-52 w-auto max-w-[14rem] object-contain",
  print: "h-14 w-auto max-w-[9rem] object-contain",
};

interface LogoProps {
  variant?: LogoVariant;
  className?: string;
  alt?: string;
}

export function Logo({ variant = "sidebar", className, alt = "FLASHA" }: LogoProps) {
  return (
    <img
      src={logoNew}
      alt={alt}
      className={cn(variantClass[variant], "object-contain", className)}
    />
  );
}
