
import { API_BASE_URL } from './config';


export interface FinancialSummary {
  totalSales: number;
  cashSales: number;
  installmentSales: number;
  totalExpenses: number;
  totalCosts: number;
  grossProfit: number;
  netProfit: number;
  receivables: number;
  payables: number;
  returns: number;
  discounts: number;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  stock: number;
  costPrice: number;
  sellPrice: number;
  totalValue: number;
}

export interface CategoryBreakdown {
  name: string;
  amount: number;
}

export interface MonthlyPerformance {
  month: string;
  sales: number;
  expenses: number;
  costs: number;
  profit: number;
}

export const getFinancialSummary = async (employeeId: string = 'all', period: string = 'thisMonth'): Promise<FinancialSummary> => {
  const queryParams = new URLSearchParams({ employeeId, period });
  const response = await fetch(`${API_BASE_URL}/accounting/financial?${queryParams}`);
  if (!response.ok) {
    throw new Error('Failed to fetch financial summary');
  }
  return response.json();
};

export const getInventorySummary = async (employeeId: string = 'all'): Promise<InventoryItem[]> => {
  const queryParams = new URLSearchParams({ employeeId });
  const response = await fetch(`${API_BASE_URL}/accounting/inventory?${queryParams}`);
  if (!response.ok) {
    throw new Error('Failed to fetch inventory summary');
  }
  return response.json();
};

export const getExpenseBreakdown = async (period: string = 'thisMonth'): Promise<CategoryBreakdown[]> => {
  const queryParams = new URLSearchParams({ period });
  const response = await fetch(`${API_BASE_URL}/accounting/expenses-breakdown?${queryParams}`);
  if (!response.ok) {
    throw new Error('Failed to fetch expense breakdown');
  }
  return response.json();
};

export const getRevenueBreakdown = async (period: string = 'thisMonth'): Promise<CategoryBreakdown[]> => {
  const queryParams = new URLSearchParams({ period });
  const response = await fetch(`${API_BASE_URL}/accounting/revenue-breakdown?${queryParams}`);
  if (!response.ok) {
    throw new Error('Failed to fetch revenue breakdown');
  }
  return response.json();
};

export const getMonthlyPerformance = async (): Promise<MonthlyPerformance[]> => {
  const response = await fetch(`${API_BASE_URL}/accounting/monthly-performance`);
  if (!response.ok) {
    throw new Error('Failed to fetch monthly performance');
  }
  return response.json();
};

// ─── Dashboard (new Accounting UI) ───
export interface AdminFinancial {
  purchaseCosts: number;
  expensesCosts: number;
  adminWarehouseValue: number;
  adminSales: number;
  adminProfit: number;
  adminReturns: number;
  adminExternalPurchases: number;
  /** مشتريات خارجية معلّقة (مستحقات) */
  adminExternalPurchasePayable?: number;
  adminExternalSales: number;
  adminCustomerDebts: number;
  lostItemsValue?: number;
  damageValue?: number;
  lossesValue?: number;
}

export interface EmployeeFinancial {
  id: string;
  name: string;
  /** دور الموظف (يُستبعد أدمن/مدير النظام من بطاقات المحاسبة) */
  role?: string;
  expenses: number;
  profit: number;
  returnsValue: number;
  transfersReceived: number;
  salesFromTransfers: number;
  externalPurchaseValue: number;
  /** مشتريات خارجية معلّقة */
  externalPurchasePayable?: number;
  externalSalesValue: number;
  customerDebts: number;
  totalSales: number;
  totalCosts: number;
  warehouseValue: number;
  /** قيمة المفقودات على جرد الموظف (تكلفة × كمية) */
  lostItemsValue?: number;
  /** قيمة الإتلاف من مستودع الموظف (تكلفة) */
  damageValue?: number;
  /** المفقودات + الإتلاف — تُخصم من الربح */
  lossesValue?: number;
}

export interface DashboardInventoryItem {
  id?: string;
  name: string;
  category: string;
  stock: number;
  minStock: number;
  costPrice: number;
  /** سعر متوسط مرجعي (priceMid) */
  sellPrice: number;
  /** حد أدنى للبيع — قيمة الجرد تُحسب به عند التوفر */
  minSellPrice: number;
}

export type LedgerSaleType = 'normal' | 'external' | 'transfer';

export interface LedgerSaleItem {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  cost?: number;
}

export interface LedgerSaleLine {
  id: string;
  total: number;
  grossTotal?: number;
  date: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerShopName?: string;
  paymentMethod?: string;
  type: LedgerSaleType;
  items?: LedgerSaleItem[];
}

export interface LedgerExpenseLine {
  id: string;
  amount: number;
  description: string;
  category: string;
  date: string;
  employeeId: string;
  employeeName?: string;
  notes?: string;
}

export interface LedgerReturnItem {
  invoiceId?: string;
  productId: string;
  productName: string;
  quantity: number;
}

export interface LedgerReturnLine {
  id: string;
  amount: number;
  date: string;
  returnType: string;
  employeeId: string;
  invoiceId?: string;
  customerName?: string;
  items?: LedgerReturnItem[];
}

export interface AccountLedger {
  sales: LedgerSaleLine[];
  expenses: LedgerExpenseLine[];
  returns: LedgerReturnLine[];
}

export interface AccountingOverview {
  totalSales: number;
  totalCustomerDebts: number;
  totalProductCosts: number;
  totalInventoryCost: number;
  /** قيمة المفقودات (تكلفة) — للعرض والشفافية */
  lostItemsValue?: number;
  /** قيمة الإتلاف (تكلفة) */
  damageValue?: number;
  /** المفقودات + الإتلاف — تُخصم من صافي الربح */
  lossesValue?: number;
  totalExpenses: number;
  totalReturns: number;
  /** صافي الربح بعد المرتجعات والمصروفات (أدمن + موظفين) */
  totalNetProfit?: number;
}

export interface AdminFinancialWithLedger extends AdminFinancial {
  ledger?: AccountLedger;
}

export interface EmployeeFinancialWithLedger extends EmployeeFinancial {
  ledger?: AccountLedger;
}

export interface AccountingDashboard {
  admin: AdminFinancialWithLedger;
  employees: EmployeeFinancialWithLedger[];
  inventory: DashboardInventoryItem[];
  overview?: AccountingOverview;
}

export const getAccountingDashboard = async (
  period: string = 'thisMonth',
  dateFrom?: string,
  dateTo?: string
): Promise<AccountingDashboard> => {
  const params = new URLSearchParams({ period });
  if (dateFrom) params.set('dateFrom', dateFrom);
  if (dateTo) params.set('dateTo', dateTo);
  const response = await fetch(`${API_BASE_URL}/accounting/dashboard?${params}`);
  if (!response.ok) throw new Error('Failed to fetch accounting dashboard');
  return response.json();
};
