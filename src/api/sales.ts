// Sales API Endpoints

import { API_BASE_URL } from './config';

/** سطور دفع اختيارية عند البيع المقسّم من نقطة البيع */
export type SalePaymentLineInput = { method: string; amount: number };

export interface Sale {
  id: string;
  createdAt?: string;
  total: number;
  discount?: number;
  discount_percentage?: number;
  discount_amount?: number;
  final_total?: number;
  paymentMethod?: string;
  paidAmount?: number;
  remainingAmount?: number;
  paymentLines?: SalePaymentLineInput[];
  employeeId?: string;
  employeeName?: string;
  customerId?: string;
  customerName?: string;
  products?: Array<{
    productId: string;
    productName: string;
    quantity: number;
    price: number;
    cost?: number;
  }>;
  dueDate?: string | null;
  lastPaymentDate?: string | null;
  status?: string;
  notes?: string;
  payments?: Array<{
    id: string;
    amount: number;
    date: string;
    employeeId?: string | null;
    employeeName?: string | null;
    dueAfterPayment?: string | null;
    payMethod?: string | null;
  }>;
}

// GET /sales
export const getSales = async (employeeId?: string): Promise<Sale[]> => {
  const url = employeeId 
    ? `${API_BASE_URL}/sales?employeeId=${encodeURIComponent(employeeId)}`
    : `${API_BASE_URL}/sales`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    const err = new Error(`فشل تحميل المبيعات: ${response.status}`);
    throw err;
  }
  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

// GET /sales/:id
export const getSale = async (id: string): Promise<Sale | undefined> => {
  const response = await fetch(`${API_BASE_URL}/sales/${encodeURIComponent(id)}`);
  if (!response.ok) {
    if (response.status === 404) return undefined;
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error || 'Failed to fetch sale');
  }
  return response.json();
};

// POST /sales
export const createSale = async (sale: Omit<Sale, 'id' | 'createdAt'>): Promise<Sale> => {
  const response = await fetch(`${API_BASE_URL}/sales`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sale)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = typeof data?.error === 'string' ? data.error : 'فشل إتمام عملية البيع';
    throw new Error(msg);
  }
  return data as Sale;
};

// PUT /sales/:id
export const updateSale = async (id: string, sale: Partial<Sale>): Promise<Sale> => {
  const response = await fetch(`${API_BASE_URL}/sales/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sale)
  });
  if (!response.ok) throw new Error('Failed to update sale');
  return response.json();
};

// POST /sales/:id/cancel-suspended — إلغاء فاتورة معلقة وإرجاع المخزون
export const cancelSuspendedSale = async (id: string): Promise<Sale> => {
  const response = await fetch(`${API_BASE_URL}/sales/${encodeURIComponent(id)}/cancel-suspended`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = typeof (data as { error?: string }).error === 'string'
      ? (data as { error: string }).error
      : 'فشل إلغاء الفاتورة المعلقة';
    throw new Error(msg);
  }
  return data as Sale;
};

// DELETE /sales/:id
export const deleteSale = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/sales/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete sale');
};

// GET /sales/daily - مبيعات اليوم
export const getDailySales = async (date?: string): Promise<Sale[]> => {
  const targetDate = date || new Date().toISOString().split('T')[0];
  const response = await fetch(`${API_BASE_URL}/sales/daily?date=${targetDate}`);
  if (!response.ok) throw new Error('Failed to fetch daily sales');
  return response.json();
};

export interface DailySalesSummary {
  date: string;
  invoiceCount: number;
  grossSales: number;
  totalDiscounts: number;
  netSales: number;
  totalPaid: number;
  returnsCount: number;
  returnsValue: number;
  salesByPaymentMethod: { method: string; count: number; amount: number }[];
  topProducts: { productId: string; productName: string; quantity: number; revenue: number }[];
}

export const getDailySalesSummary = async (date?: string): Promise<DailySalesSummary> => {
  const targetDate = date || new Date().toISOString().split('T')[0];
  const response = await fetch(`${API_BASE_URL}/sales/daily-summary?date=${encodeURIComponent(targetDate)}`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to fetch daily sales summary');
  }
  return response.json();
};

export type SaleExchangeLine = {
  productId: string;
  productName: string;
  soldQuantity: number;
  exchangedQuantity: number;
  remainingExchangeable: number;
  availableStock: number;
};

export type SaleExchangeEligibility = {
  saleId: string;
  items: SaleExchangeLine[];
};

export const getSaleExchangeEligibility = async (saleId: string): Promise<SaleExchangeEligibility> => {
  const response = await fetch(`${API_BASE_URL}/sales/${encodeURIComponent(saleId)}/exchange-eligibility`);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || 'Failed to load exchange eligibility');
  }
  return response.json();
};

export const createSaleExchange = async (
  saleId: string,
  body: {
    reason: string;
    notes?: string;
    items: Array<{ productId: string; productName?: string; quantity: number }>;
  }
): Promise<{ saleId: string; reason: string; records: Array<{ id: string; productId: string; productName?: string; quantity: number }> }> => {
  const response = await fetch(`${API_BASE_URL}/sales/${encodeURIComponent(saleId)}/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const serverError = (body as { error?: string }).error;
    if (typeof serverError === 'string' && serverError.trim()) {
      throw new Error(serverError);
    }
    if (response.status === 404) {
      throw new Error('مسار الاستبدال غير متوفر على الخادم — يرجى تحديث النظام (API)');
    }
    if (response.status === 403) {
      throw new Error('غير مسموح — لا يمكنك استبدال فاتورة موظف آخر');
    }
    throw new Error(`فشل تنفيذ الاستبدال (${response.status})`);
  }
  return response.json();
};

// GET /sales/employee/:id - مبيعات موظف
export const getEmployeeSales = async (employeeId: string): Promise<Sale[]> => {
  const response = await fetch(`${API_BASE_URL}/sales/employee/${employeeId}`);
  if (!response.ok) throw new Error('Failed to fetch employee sales');
  return response.json();
};
