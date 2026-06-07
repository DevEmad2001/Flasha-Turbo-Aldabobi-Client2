import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { SidebarProvider } from "@/contexts/SidebarContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { PermissionGuard } from "@/components/PermissionGuard";
import { MainLayout } from "@/components/layout/MainLayout";
import Home from "./pages/Home";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Categories from "./pages/Categories";
import Withdrawals from "./pages/Withdrawals";
import Employees from "./pages/Employees";
import Roles from "./pages/Roles";
import EmployeeWarehouses from "./pages/EmployeeWarehouses";
import Sales from "./pages/Sales";
import PosCheckout from "./pages/PosCheckout";
import Transfers from "./pages/Transfers";
import Returns from "./pages/Returns";
import Notifications from "./pages/Notifications";
import ExternalPurchase from "./pages/ExternalPurchase";
import CustomerRequests from "./pages/CustomerRequests";
import Expenses from "./pages/Expenses";
import ExpenseCategories from "./pages/ExpenseCategories";
import DailyCash from "./pages/DailyCash";
import Accounting from "./pages/Accounting";
import DamageWarehouse from "./pages/DamageWarehouse";
import LostItems from "./pages/LostItems";
import Customers from "./pages/Customers";
import DailySalesSummary from "./pages/DailySalesSummary";
import AppSettings from "./pages/AppSettings";
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <LanguageProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <SidebarProvider>
            <AuthProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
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
                            <Route path="/products" element={<PermissionGuard permission="view_products"><Products /></PermissionGuard>} />
                            <Route path="/categories" element={<PermissionGuard permission="view_categories"><Categories /></PermissionGuard>} />
                            <Route path="/withdrawals" element={<PermissionGuard permission="view_withdrawals"><Withdrawals /></PermissionGuard>} />
                            <Route path="/employees" element={<PermissionGuard permission="view_employees"><Employees /></PermissionGuard>} />
                            <Route path="/roles" element={<PermissionGuard permission="view_roles"><Roles /></PermissionGuard>} />
                            <Route path="/employee-warehouses" element={<PermissionGuard permission="view_employee_warehouses"><EmployeeWarehouses /></PermissionGuard>} />
                            <Route path="/sales" element={<PermissionGuard permission="view_sales"><Sales /></PermissionGuard>} />
                            <Route path="/pos" element={<PermissionGuard permission="view_pos"><PosCheckout /></PermissionGuard>} />
                            <Route path="/transfers" element={<PermissionGuard permission="view_transfers"><Transfers /></PermissionGuard>} />
                            <Route path="/returns" element={<PermissionGuard permission="view_returns"><Returns /></PermissionGuard>} />
                            <Route path="/damage-warehouse" element={<PermissionGuard permission="view_damage_warehouse"><DamageWarehouse /></PermissionGuard>} />
                            <Route path="/lost-items" element={<PermissionGuard permission="admin"><LostItems /></PermissionGuard>} />
                            <Route path="/daily-sales-summary" element={<PermissionGuard permission="view_daily_sales_summary"><DailySalesSummary /></PermissionGuard>} />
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
              </BrowserRouter>
            </AuthProvider>
          </SidebarProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </LanguageProvider>
  </ThemeProvider>
);

export default App;
