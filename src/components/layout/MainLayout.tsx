import { AppSidebar } from "./AppSidebar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageToggle } from "@/components/LanguageToggle";
import { AlertsBar } from "@/components/AlertsBar";
import { PwaInstallButton } from "@/components/PwaInstallButton";
import { useSidebarContext } from "@/contexts/SidebarContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

interface MainLayoutProps {
  children: React.ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const { isCollapsed } = useSidebarContext();
  const { isRTL } = useLanguage();

  return (
    <div
      className={cn(
        "flex min-h-dvh w-full max-w-full min-w-0 items-start overflow-x-clip overscroll-x-none bg-background transition-all duration-500",
      )}
      dir={isRTL ? "rtl" : "ltr"}
    >
      <AppSidebar />
      
      {/* Controls — logical inline-end so RTL/LTR stay correct */}
      <div className="fixed end-2 top-3 z-50 flex items-center gap-1.5 transition-all duration-500 sm:end-4 sm:top-4 sm:gap-2">
        <AlertsBar />
        <PwaInstallButton />
        <LanguageToggle />
        <ThemeToggle />
      </div>
      
      <main
        className={cn(
          "relative min-h-0 min-w-0 w-full max-w-full flex-1 overflow-x-hidden transition-all duration-500",
          isRTL 
            ? (isCollapsed ? "lg:mr-20" : "lg:mr-72")
            : (isCollapsed ? "lg:ml-20" : "lg:ml-72")
        )}
      >
        <div className="app-main-inner w-full max-w-full min-w-0 px-3 py-3 sm:px-6 sm:py-6 lg:px-8 lg:py-8 pt-[3.75rem] sm:pt-20 lg:pt-8 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </main>
    </div>
  );
}
