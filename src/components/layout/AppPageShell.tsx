import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface AppPageShellProps {
  children: ReactNode;
  className?: string;
}

/** Routed page wrapper: same as `.app-page-root` in `index.css`, for use when a component needs a shell. */
export function AppPageShell({ children, className }: AppPageShellProps) {
  return <div className={cn("app-page-root", className)}>{children}</div>;
}
