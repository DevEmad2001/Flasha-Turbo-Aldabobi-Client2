import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Package,
  ArrowDownToLine,
  Users,
  ShoppingCart,
  ScanLine,
  ArrowLeftRight,
  RotateCcw,
  PackageX,
  CalendarDays,
  Bell,
  ShoppingBag,
  FileText,
  Wallet,
  Calculator,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Banknote,
  Warehouse,
  LogOut,
  Home,
  BarChart3,
  Tags,
  Shield,
  SearchX,
  UserCircle,
  Settings,
} from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useSidebarContext } from "@/contexts/SidebarContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import flashaLogo from "@/assets/flasha-icon.svg";

type MenuItem = {
  titleAr: string;
  titleEn: string;
  url: string;
  icon: LucideIcon;
  permission: string;
  /** صلاحيات بديلة (أيّها كافٍ مع permission) — للتوافق مع أدوار قديمة */
  permissionOr?: string[];
  /** يظهر في القائمة للمدير فقط */
  adminOnly?: boolean;
};

const menuItems: MenuItem[] = [
  { titleAr: "القائمة", titleEn: "Home", url: "/", icon: Home, permission: "view_dashboard" },
  { titleAr: "لوحة التحكم", titleEn: "Dashboard", url: "/dashboard", icon: BarChart3, permission: "view_dashboard" },
  { titleAr: "المنتجات", titleEn: "Products", url: "/products", icon: Package, permission: "view_products" },
  { titleAr: "الفئات", titleEn: "Categories", url: "/categories", icon: Tags, permission: "view_categories" },
  { titleAr: "السحوبات", titleEn: "Withdrawals", url: "/withdrawals", icon: ArrowDownToLine, permission: "view_withdrawals" },
  { titleAr: "مستودعات الموظفين", titleEn: "Employee Warehouses", url: "/employee-warehouses", icon: Warehouse, permission: "view_employee_warehouses" },
  { titleAr: "الموظفين", titleEn: "Employees", url: "/employees", icon: Users, permission: "view_employees" },
  { titleAr: "الأدوار", titleEn: "Roles", url: "/roles", icon: Shield, permission: "view_roles" },
  { titleAr: "المبيعات", titleEn: "Sales", url: "/sales", icon: ShoppingCart, permission: "view_sales" },
  {
    titleAr: "البيع السريع",
    titleEn: "Quick sale",
    url: "/pos",
    icon: ScanLine,
    permission: "view_pos",
  },
  { titleAr: "التحويلات", titleEn: "Transfers", url: "/transfers", icon: ArrowLeftRight, permission: "view_transfers" },
  { titleAr: "المرتجعات", titleEn: "Returns", url: "/returns", icon: RotateCcw, permission: "view_returns" },
  { titleAr: "مستودع الإتلاف", titleEn: "Damage Warehouse", url: "/damage-warehouse", icon: PackageX, permission: "view_damage_warehouse" },
  { titleAr: "العناصر المفقودة", titleEn: "Lost Items", url: "/lost-items", icon: SearchX, permission: "admin" },
  { titleAr: "ملخص مبيعات اليوم", titleEn: "Daily Sales", url: "/daily-sales-summary", icon: CalendarDays, permission: "view_daily_sales_summary" },
  { titleAr: "الإشعارات", titleEn: "Notifications", url: "/notifications", icon: Bell, permission: "view_notifications" },
  { titleAr: "الشراء الخارجي", titleEn: "External Purchase", url: "/external-purchase", icon: ShoppingBag, permission: "view_external_purchase" },
  { titleAr: "العملاء", titleEn: "Customers", url: "/customers", icon: Users, permission: "view_customers" },
  { titleAr: "طلبات العملاء", titleEn: "Customer Requests", url: "/customer-requests", icon: FileText, permission: "view_customer_requests" },
  { titleAr: "المصروفات", titleEn: "Expenses", url: "/expenses", icon: Wallet, permission: "view_expenses" },
  { titleAr: "فئات المصروفات", titleEn: "Expense Categories", url: "/expense-categories", icon: Tags, permission: "view_expenses" },
  { titleAr: "الكاش اليومي", titleEn: "Daily Cash", url: "/daily-cash", icon: Banknote, permission: "view_daily_cash" },
  { titleAr: "المحاسبة والجرد", titleEn: "Accounting", url: "/accounting", icon: Calculator, permission: "view_accounting" },
  {
    titleAr: "إعدادات النظام",
    titleEn: "System settings",
    url: "/settings",
    icon: Settings,
    permission: "view_settings",
    adminOnly: true,
  },
];

export function AppSidebar() {
  const { isCollapsed, setIsCollapsed, isMobileOpen, setIsMobileOpen } = useSidebarContext();
  const { t, isRTL } = useLanguage();
  const { logout, hasPermission, user } = useAuth();
  const navigate = useNavigate();

  const sessionName = user?.name || user?.username || "";
  const isAdminUser =
    user?.role === "admin" || String(user?.role || "").trim() === "مدير النظام";

  const filteredMenuItems = menuItems.filter((item) => {
    if (item.adminOnly && !isAdminUser) return false;
    if (!item.permission) return true;
    if (item.permission === "view_external_purchase") {
      return hasPermission("view_external_purchase") || hasPermission("view_employee_warehouses");
    }
    const primary = hasPermission(item.permission);
    const alt = item.permissionOr?.some((p) => hasPermission(p)) ?? false;
    return primary || alt;
  });


  const handleLogout = () => {
    logout();
    setIsMobileOpen(false);
    navigate("/login");
  };

  return (
    <>
      {/* Mobile Toggle Button */}
      <button
        onClick={() => setIsMobileOpen(!isMobileOpen)}
        className={cn(
          "lg:hidden fixed top-3 z-50 rounded-xl p-2.5 shadow-lg transition-all duration-500 start-2 sm:start-4 sm:top-4 sm:p-3",
          isMobileOpen
            ? "bg-destructive text-destructive-foreground"
            : "bg-primary text-primary-foreground hover:shadow-glow",
        )}
        aria-label={isMobileOpen ? t("إغلاق القائمة", "Close Menu") : t("فتح القائمة", "Open Menu")}
      >
        {isMobileOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {/* Mobile Overlay */}
      <div
        className={cn(
          "lg:hidden fixed inset-0 bg-foreground/60 backdrop-blur-sm z-40 transition-opacity duration-500",
          isMobileOpen ? "opacity-100 visible" : "opacity-0 invisible",
        )}
        onClick={() => setIsMobileOpen(false)}
      />

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed top-0 z-40 h-[100dvh] max-h-[100dvh] overflow-x-hidden overflow-y-hidden bg-sidebar text-sidebar-foreground transition-all duration-500 ease-in-out [contain:paint]",
          // Position based on language
          isRTL ? "right-0" : "left-0",
          // Mobile
          "lg:translate-x-0",
          isMobileOpen ? "translate-x-0" : isRTL ? "translate-x-full" : "-translate-x-full",
          // Desktop
          isCollapsed ? "lg:w-20" : "lg:w-72",
          // Mobile width
          "w-72",
        )}
      >
        <div className="flex h-full min-h-0 flex-col">
          {/* Logo + session + customers shortcut */}
          <div className="shrink-0 border-b border-sidebar-border transition-all duration-500">
              <div
                className={cn(
                  "flex items-center gap-3 py-4",
                  isCollapsed ? "lg:flex-col lg:gap-1 lg:py-3 lg:px-2" : "px-4",
                )}
              >
                <div className={cn(
                  "relative shrink-0",
                  isCollapsed ? "lg:h-10 lg:w-10" : "h-14 w-14",
                )}>
                  <img
                    src={flashaLogo}
                    alt="FLASHA"
                    className={cn(
                      "w-full h-full object-contain transition-all duration-500",
                    )}
                  />
                  {!isCollapsed && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-gradient-to-r from-transparent via-sidebar-foreground/40 to-transparent rounded-full" />
                  )}
                </div>
                {!isCollapsed && (
                  <div className="flex flex-col leading-tight">
                    <span className="text-sm font-bold bg-gradient-to-b from-white via-slate-200 to-slate-400 bg-clip-text text-transparent tracking-wider">
                      FLASHA
                    </span>
                    <span className="text-[9px] font-medium text-sidebar-foreground/50 tracking-[2px] uppercase">
                      FOR SOFTWARE PROJECT
                    </span>
                  </div>
                )}
              </div>

            {user && (
              <div
                className={cn(
                  "flex items-center gap-2 px-3 pb-3",
                  isCollapsed && "lg:flex-col lg:gap-1.5 lg:px-2 lg:pb-3",
                )}
              >
                <span
                  className="flex shrink-0 cursor-default items-center justify-center rounded-xl p-2 text-sidebar-foreground/75 select-none"
                  title={t("العملاء", "Customers")}
                  aria-hidden
                >
                  <UserCircle size={22} className="shrink-0" strokeWidth={2} />
                </span>

                {sessionName ? (
                  <div
                    className={cn(
                      "min-w-0 flex-1 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 px-2.5 py-1.5",
                      isCollapsed && "lg:hidden",
                    )}
                    dir={isRTL ? "rtl" : "ltr"}
                  >
                    <p className="truncate text-xs font-semibold text-sidebar-foreground" title={sessionName}>
                      {sessionName}
                    </p>
                    <p className="truncate text-[10px] text-sidebar-foreground/70">
                      {isAdminUser ? t("مدير النظام", "Administrator") : t("موظف", "Staff")}
                    </p>
                  </div>
                ) : null}

                {sessionName && isCollapsed ? (
                  <div
                    className="hidden min-w-0 max-w-full flex-col items-center gap-0.5 lg:flex"
                    title={sessionName}
                  >
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-sidebar-accent/40 text-xs font-bold text-sidebar-foreground"
                      aria-hidden
                    >
                      {sessionName.trim().charAt(0).toUpperCase() || "•"}
                    </span>
                    <span className="max-w-[4.5rem] truncate text-center text-[9px] text-sidebar-foreground/65 leading-tight">
                      {isAdminUser ? t("مدير", "Admin") : t("موظف", "Staff")}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Desktop Collapse Button */}
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="hidden lg:flex absolute top-6 w-8 h-8 rounded-full bg-primary text-primary-foreground items-center justify-center shadow-lg hover:shadow-glow transition-all duration-500 hover:scale-110 -left-4"
            style={{ marginLeft: "30px" }}
            aria-label={isCollapsed ? t("توسيع القائمة", "Expand Menu") : t("تصغير القائمة", "Collapse Menu")}
          >
            {isRTL ? (
              isCollapsed ? (
                <ChevronRight size={16} />
              ) : (
                <ChevronLeft size={16} />
              )
            ) : isCollapsed ? (
              <ChevronLeft size={16} />
            ) : (
              <ChevronRight size={16} />
            )}
          </button>

          {/* Navigation */}
          <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-4 px-3 custom-scrollbar">
            <ul className="space-y-1">
              {filteredMenuItems.map((item, index) => (
                <li key={item.url} className="animate-fade-in" style={{ animationDelay: `${index * 50}ms` }}>
                  <NavLink
                    to={item.url}
                    end={item.url === "/"}
                    className={cn(
                      "sidebar-item text-sidebar-foreground/80 group",
                      isCollapsed && "lg:justify-center lg:px-2",
                    )}
                    activeClassName="sidebar-item-active"
                    onClick={() => setIsMobileOpen(false)}
                  >
                    <item.icon size={22} className="shrink-0 transition-transform duration-300 group-hover:scale-110" />
                    <span
                      className={cn(
                        "transition-all duration-500 whitespace-nowrap",
                        isCollapsed && "lg:hidden lg:opacity-0 lg:w-0",
                      )}
                    >
                      {t(item.titleAr, item.titleEn)}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          {/* Logout Button */}
          <div className="px-3 pb-2">
            <button
              onClick={handleLogout}
              className={cn(
                "sidebar-item text-sidebar-foreground/80 hover:bg-destructive/20 hover:text-destructive w-full group",
                isCollapsed && "lg:justify-center lg:px-2",
              )}
            >
              <LogOut size={22} className="shrink-0 transition-transform duration-300 group-hover:scale-110" />
              <span
                className={cn(
                  "transition-all duration-500 whitespace-nowrap",
                  isCollapsed && "lg:hidden lg:opacity-0 lg:w-0",
                )}
              >
                {t("تسجيل الخروج", "Logout")}
              </span>
            </button>
          </div>

          {/* Footer */}
          <div
            className={cn(
              "p-4 border-t border-sidebar-border text-center text-xs text-sidebar-foreground/50 transition-all duration-500",
              isCollapsed && "lg:px-2",
            )}
          >
            {isCollapsed ? <span className="hidden lg:block">©</span> : <p>© 2026 FLASHA ERP</p>}
          </div>
        </div>
      </aside>
    </>
  );
}
