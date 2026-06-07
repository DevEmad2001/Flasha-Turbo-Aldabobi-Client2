import { useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { LayoutDashboard, Package, LogOut, Users, ShoppingCart, ScanLine, ArrowLeftRight, RotateCcw, Bell, ShoppingBag, ClipboardList, Wallet, Banknote, Calculator, Warehouse, Settings } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import flashaLogo from "@/assets/flasha-logo.svg";
import flashaIcon from "@/assets/flasha-icon.svg";

type HomePageCard = {
  nameAr: string;
  nameEn: string;
  path: string;
  permission: string;
  permissionOr?: string[];
  /** يظهر فقط لحساب المدير (admin / مدير النظام) */
  adminOnly?: boolean;
  icon: LucideIcon;
  color: string;
  bgColor: string;
};

const pages: HomePageCard[] = [{
  nameAr: "لوحة التحكم",
  nameEn: "Dashboard",
  path: "/dashboard",
  permission: "view_dashboard",
  icon: LayoutDashboard,
  color: "from-primary to-primary/60",
  bgColor: "bg-primary/10"
}, {
  nameAr: "المنتجات",
  nameEn: "Products",
  path: "/products",
  permission: "view_products",
  icon: Package,
  color: "from-blue-500 to-blue-400",
  bgColor: "bg-blue-500/10"
}, {
  nameAr: "المبيعات",
  nameEn: "Sales",
  path: "/sales",
  permission: "view_sales",
  icon: ShoppingCart,
  color: "from-green-500 to-emerald-400",
  bgColor: "bg-green-500/10"
}, {
  nameAr: "البيع السريع",
  nameEn: "Quick sale",
  path: "/pos",
  permission: "view_pos",
  icon: ScanLine,
  color: "from-lime-500 to-green-500",
  bgColor: "bg-lime-500/10"
}, {
  nameAr: "الموظفين",
  nameEn: "Employees",
  path: "/employees",
  permission: "view_employees",
  icon: Users,
  color: "from-purple-500 to-violet-400",
  bgColor: "bg-purple-500/10"
}, {
  nameAr: "السحوبات",
  nameEn: "Withdrawals",
  path: "/withdrawals",
  permission: "view_withdrawals",
  icon: LogOut,
  color: "from-orange-500 to-amber-400",
  bgColor: "bg-orange-500/10"
}, {
  nameAr: "مستودعات الموظفين",
  nameEn: "Employee Warehouses",
  path: "/employee-warehouses",
  permission: "view_employee_warehouses",
  icon: Warehouse,
  color: "from-teal-500 to-cyan-400",
  bgColor: "bg-teal-500/10"
}, {
  nameAr: "التحويلات",
  nameEn: "Transfers",
  path: "/transfers",
  permission: "view_transfers",
  icon: ArrowLeftRight,
  color: "from-cyan-500 to-sky-400",
  bgColor: "bg-cyan-500/10"
}, {
  nameAr: "المرتجعات",
  nameEn: "Returns",
  path: "/returns",
  permission: "view_returns",
  icon: RotateCcw,
  color: "from-red-500 to-rose-400",
  bgColor: "bg-red-500/10"
}, {
  nameAr: "الإشعارات",
  nameEn: "Notifications",
  path: "/notifications",
  permission: "view_notifications",
  icon: Bell,
  color: "from-yellow-500 to-amber-300",
  bgColor: "bg-yellow-500/10"
}, {
  nameAr: "المشتريات الخارجية",
  nameEn: "External Purchase",
  path: "/external-purchase",
  permission: "view_external_purchase",
  icon: ShoppingBag,
  color: "from-indigo-500 to-blue-400",
  bgColor: "bg-indigo-500/10"
}, {
  nameAr: "طلبات العملاء",
  nameEn: "Customer Requests",
  path: "/customer-requests",
  permission: "view_customer_requests",
  icon: ClipboardList,
  color: "from-pink-500 to-rose-400",
  bgColor: "bg-pink-500/10"
}, {
  nameAr: "المصاريف",
  nameEn: "Expenses",
  path: "/expenses",
  permission: "view_expenses",
  icon: Wallet,
  color: "from-rose-500 to-pink-400",
  bgColor: "bg-rose-500/10"
}, {
  nameAr: "الصندوق اليومي",
  nameEn: "Daily Cash",
  path: "/daily-cash",
  permission: "view_daily_cash",
  icon: Banknote,
  color: "from-emerald-500 to-green-400",
  bgColor: "bg-emerald-500/10"
}, {
  nameAr: "المحاسبة",
  nameEn: "Accounting",
  path: "/accounting",
  permission: "view_accounting",
  icon: Calculator,
  color: "from-violet-500 to-purple-400",
  bgColor: "bg-violet-500/10"
}, {
  nameAr: "إعدادات النظام",
  nameEn: "System settings",
  path: "/settings",
  permission: "view_settings",
  adminOnly: true,
  icon: Settings,
  color: "from-slate-500 to-zinc-400",
  bgColor: "bg-slate-500/10"
}];
export default function Home() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { hasPermission, user } = useAuth();
  const isAdminUser =
    user?.role === "admin" || String(user?.role || "").trim() === "مدير النظام";

  const visiblePages = pages.filter((page) => {
    if (page.adminOnly && !isAdminUser) return false;
    const primary = hasPermission(page.permission);
    const alt = page.permissionOr?.some((p) => hasPermission(p)) ?? false;
    return primary || alt;
  });

  return <div className="app-page-root min-h-dvh">
      {/* Animated Background */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute left-2 top-20 h-48 w-48 max-w-[90vw] rounded-full bg-primary/20 blur-3xl animate-pulse sm:left-10 sm:h-72 sm:w-72" />
        <div className="absolute bottom-20 right-2 h-56 w-56 max-w-[95vw] rounded-full bg-accent/20 blur-3xl animate-pulse animation-delay-200 sm:right-10 sm:h-96 sm:w-96" />
        <div className="absolute left-1/2 top-1/2 h-[min(100vw,600px)] w-[min(100vw,600px)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-r from-primary/10 to-accent/10 blur-3xl animate-spin-slow" />
      </div>

      <div className="max-w-full space-y-4 p-2 sm:space-y-10 sm:p-6">
        {/* Header with Lightning Animation */}
        <div className="text-center animate-fade-in relative">
          {/* Lightning Flash Effect */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[500px] h-40 bg-gradient-to-r from-transparent via-primary/50 to-transparent animate-lightning blur-3xl" />
          </div>
          
          <div className="relative mb-6">
            {/* Outer Glow */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 bg-gradient-to-r from-primary via-accent to-primary bg-[length:200%_auto] animate-gradient blur-[50px] opacity-40" />
            </div>
            
            {/* Logo Container with Animation */}
            <div className="relative inline-flex flex-col items-center group">
              {/* Pulsing Ring Effect */}
              <div className="absolute -inset-2 rounded-full bg-gradient-to-r from-primary via-yellow-400 to-accent opacity-30 blur-lg animate-pulse" />
              <div className="absolute -inset-4 rounded-full bg-gradient-to-r from-primary/20 via-accent/20 to-primary/20 animate-spin-slow" />
              
              {/* Logo Image */}
              <img 
                src={flashaIcon} 
                alt="FLASHA" 
                className="relative z-10 h-28 w-28 object-contain drop-shadow-[0_0_30px_rgba(33,150,243,0.5)] animate-float transition-transform duration-500 hover:scale-110"
              />

              {/* FLASHA Text */}
              <div className="relative z-10 flex flex-col items-center mt-3">
                <span className="text-3xl font-black tracking-[8px] bg-gradient-to-b from-white via-slate-200 to-slate-400 bg-clip-text text-transparent drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]">
                  FLASHA
                </span>
                <span className="text-xs font-medium text-muted-foreground tracking-[4px] uppercase mt-0.5">
                  FOR SOFTWARE PROJECT
                </span>
              </div>
              
              {/* Sparkle Dots */}
              <span className="absolute -top-2 -right-4 w-3 h-3 bg-yellow-400 rounded-full animate-ping" />
              <span className="absolute -bottom-1 -left-3 w-2 h-2 bg-primary rounded-full animate-ping animation-delay-200" />
              <span className="absolute top-1/2 -right-6 w-2 h-2 bg-accent rounded-full animate-ping animation-delay-100" />
            </div>
            
            {/* Underline Decoration */}
            <div className="mt-6 flex items-center justify-center gap-2">
              <div className="h-1 w-16 bg-gradient-to-r from-transparent to-primary rounded-full" />
              <div className="h-2 w-2 bg-primary rounded-full animate-pulse" />
              <div className="h-1 w-24 bg-gradient-to-r from-primary via-yellow-400 to-accent rounded-full" />
              <div className="h-2 w-2 bg-accent rounded-full animate-pulse animation-delay-100" />
              <div className="h-1 w-16 bg-gradient-to-l from-transparent to-accent rounded-full" />
            </div>
          </div>
          
          <p className="text-xl text-muted-foreground animate-fade-in animation-delay-100 relative">
            {t("اختر الصفحة المطلوبة للوصول السريع", "Select a page for quick access")}
          </p>
        </div>

        {/* Pages Grid with Staggered Animation */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          {visiblePages.map((page, index) => {
          const Icon = page.icon;
          return <Card key={page.path} className="group cursor-pointer relative overflow-hidden border-0 bg-card/50 backdrop-blur-sm hover:bg-card/80 transition-all duration-500 animate-scale-in" style={{
            animationDelay: `${index * 50}ms`,
            animationFillMode: 'backwards'
          }} onClick={() => navigate(page.path)}>
                {/* Gradient Border Effect */}
                <div className={`absolute inset-0 bg-gradient-to-br ${page.color} opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />
                <div className="absolute inset-[2px] bg-card rounded-lg" />
                
                {/* Hover Glow Effect */}
                <div className={`absolute inset-0 bg-gradient-to-br ${page.color} opacity-0 group-hover:opacity-20 blur-xl transition-all duration-500 group-hover:scale-150`} />
                
                <CardContent className="relative flex flex-col items-center justify-center gap-3 p-4 text-center sm:gap-4 sm:p-6">
                  {/* Shine Effect */}
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500">
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
                  </div>
                  
                  {/* Icon Container with Animation */}
                  <div className={`relative p-5 rounded-2xl bg-gradient-to-br ${page.color} shadow-lg group-hover:shadow-2xl group-hover:scale-110 transition-all duration-500`}>
                    {/* Pulsing Ring */}
                    <div className={`absolute -inset-1 rounded-2xl bg-gradient-to-r ${page.color} opacity-0 group-hover:opacity-50 blur-md group-hover:animate-pulse`} />
                    {/* Inner Glow */}
                    <div className="absolute inset-0 rounded-2xl bg-white/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                    <Icon size={36} className="relative z-10 text-white drop-shadow-lg transition-all duration-300 group-hover:scale-110 group-hover:rotate-12" />
                  </div>
                  
                  {/* Text with Enhanced Styling */}
                  <div className="space-y-1">
                    <h3 className="font-bold text-lg text-foreground group-hover:text-primary transition-all duration-300">
                      {t(page.nameAr, page.nameEn)}
                    </h3>
                    <div className={`h-0.5 w-0 mx-auto bg-gradient-to-r ${page.color} group-hover:w-full transition-all duration-500 rounded-full`} />
                  </div>
                  
                  {/* Corner Decorations */}
                  <div className={`absolute top-2 right-2 w-2 h-2 rounded-full bg-gradient-to-r ${page.color} opacity-0 group-hover:opacity-100 transition-all duration-300 group-hover:animate-ping`} />
                  <div className={`absolute bottom-2 left-2 w-2 h-2 rounded-full bg-gradient-to-r ${page.color} opacity-0 group-hover:opacity-100 transition-all duration-500 animation-delay-200 group-hover:animate-ping`} />
                </CardContent>
              </Card>;
        })}
        </div>

        {/* Footer Stats Animation */}
        <div className="flex justify-center gap-8 text-center animate-fade-in animation-delay-300">
          <div className="glass-card px-8 py-4 rounded-2xl">
            <p className="text-3xl font-bold text-primary">{visiblePages.length}</p>
            <p className="text-sm text-muted-foreground">{t("صفحة متاحة", "Available Pages")}</p>
          </div>
        </div>
      </div>
    </div>;
}