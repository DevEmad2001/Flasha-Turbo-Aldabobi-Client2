import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { SidebarProvider } from "@/contexts/SidebarContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppBrandingSync } from "@/components/AppBrandingSync";
import { AuthProvider } from "@/contexts/AuthContext";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PermissionGuard } from "@/components/PermissionGuard";
import { MainLayout } from "@/components/layout/MainLayout";
const Home = lazy(() => import("./pages/Home"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Products = lazy(() => import("./pages/Products"));
const Categories = lazy(() => import("./pages/Categories"));
const Withdrawals = lazy(() => import("./pages/Withdrawals"));
const Employees = lazy(() => import("./pages/Employees"));
const Roles = lazy(() => import("./pages/Roles"));
const EmployeeWarehouses = lazy(() => import("./pages/EmployeeWarehouses"));
const Sales = lazy(() => import("./pages/Sales"));
const PosCheckout = lazy(() => import("./pages/PosCheckout"));
const Transfers = lazy(() => import("./pages/Transfers"));
const Returns = lazy(() => import("./pages/Returns"));
const Notifications = lazy(() => import("./pages/Notifications"));
const ExternalPurchase = lazy(() => import("./pages/ExternalPurchase"));
const CustomerRequests = lazy(() => import("./pages/CustomerRequests"));
const Expenses = lazy(() => import("./pages/Expenses"));
const ExpenseCategories = lazy(() => import("./pages/ExpenseCategories"));
const DailyCash = lazy(() => import("./pages/DailyCash"));
const Accounting = lazy(() => import("./pages/Accounting"));
const DamageWarehouse = lazy(() => import("./pages/DamageWarehouse"));
const LostItems = lazy(() => import("./pages/LostItems"));
const Customers = lazy(() => import("./pages/Customers"));
const DailySalesSummary = lazy(() => import("./pages/DailySalesSummary"));
const AppSettings = lazy(() => import("./pages/AppSettings"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Login = lazy(() => import("./pages/Login"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

const pageFallback = (
  <div className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
    Loading...
  </div>
);

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <LanguageProvider>
      <AppBrandingSync />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <SidebarProvider>
            <AuthProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <Suspense fallback={pageFallback}>
                <Routes>
                  {/* Public Route */}
                  <Route path="/login" element={<Login />} />

                  {/* Protected Routes */}
                  <Route
                    path="/*"
                    element={
                      <ProtectedRoute>
                        <MainLayout>
                          <Routes>
                            <Route path="/" element={<Home />} />
                            <Route path="/dashboard" element={<PermissionGuard permission="view_dashboard"><Dashboard /></PermissionGuard>} />
                            <Route path="/products" element={<PermissionGuard permission="view_products"><ErrorBoundary><Products /></ErrorBoundary></PermissionGuard>} />
                            <Route path="/categories" element={<PermissionGuard permission="view_categories"><Categories /></PermissionGuard>} />
                            <Route path="/withdrawals" element={<PermissionGuard permission="view_withdrawals"><Withdrawals /></PermissionGuard>} />
                            <Route path="/employees" element={<PermissionGuard permission="view_employees"><Employees /></PermissionGuard>} />
                            <Route path="/roles" element={<PermissionGuard permission="view_roles"><Roles /></PermissionGuard>} />
                            <Route path="/employee-warehouses" element={<PermissionGuard permission="view_employee_warehouses"><EmployeeWarehouses /></PermissionGuard>} />
                            <Route path="/sales" element={<PermissionGuard permission="view_sales"><Sales /></PermissionGuard>} />
                            <Route path="/pos" element={<PermissionGuard permission="view_pos"><ErrorBoundary><PosCheckout /></ErrorBoundary></PermissionGuard>} />
                            <Route path="/transfers" element={<PermissionGuard permission="view_transfers"><Transfers /></PermissionGuard>} />
                            <Route path="/returns" element={<PermissionGuard permission="view_returns"><Returns /></PermissionGuard>} />
                            <Route path="/damage-warehouse" element={<PermissionGuard permission="view_damage_warehouse"><DamageWarehouse /></PermissionGuard>} />
                            <Route path="/lost-items" element={<PermissionGuard permission="view_lost_items" permissionOr={["manage_lost_items"]}><LostItems /></PermissionGuard>} />
                            <Route path="/daily-sales-summary" element={<PermissionGuard permission="view_daily_sales_summary" permissionOr={["view_sales"]}><DailySalesSummary /></PermissionGuard>} />
                            <Route path="/customers" element={<PermissionGuard permission="view_customers"><Customers /></PermissionGuard>} />
                            <Route path="/notifications" element={<PermissionGuard permission="view_notifications"><Notifications /></PermissionGuard>} />
                            <Route path="/external-purchase" element={<PermissionGuard permission="view_external_purchase" permissionOr={["view_employee_warehouses"]}><ExternalPurchase /></PermissionGuard>} />
                            <Route path="/customer-requests" element={<PermissionGuard permission="view_customer_requests"><CustomerRequests /></PermissionGuard>} />
                            <Route path="/expenses" element={<PermissionGuard permission="view_expenses"><Expenses /></PermissionGuard>} />
                            <Route path="/expense-categories" element={<PermissionGuard permission="view_expenses"><ExpenseCategories /></PermissionGuard>} />
                            <Route path="/daily-cash" element={<PermissionGuard permission="view_daily_cash"><DailyCash /></PermissionGuard>} />
                            <Route path="/accounting" element={<PermissionGuard permission="view_accounting"><Accounting /></PermissionGuard>} />
                            <Route path="/settings" element={<PermissionGuard permission="view_settings"><AppSettings /></PermissionGuard>} />
                            <Route path="*" element={<NotFound />} />
                          </Routes>
                        </MainLayout>
                      </ProtectedRoute>
                    }
                  />
                </Routes>
                </Suspense>
              </BrowserRouter>
            </AuthProvider>
          </SidebarProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </LanguageProvider>
  </ThemeProvider>
);

export default App;
