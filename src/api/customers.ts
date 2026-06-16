import { API_BASE_URL } from './config';

export interface Customer {
  id: string;
  name: string;
  phone: string;
  shopName?: string;
  email?: string;
  address?: string;
  notes?: string;
  employeeId?: string;
  employeeName?: string;
  totalPurchases?: number;
  lastPurchaseDate?: string;
}

export const getCustomers = async (): Promise<Customer[]> => {
  const response = await fetch(`${API_BASE_URL}/customers`);
  if (!response.ok) throw new Error('Failed to fetch customers');
  return response.json();
};

export const createCustomer = async (customer: Omit<Customer, 'id' | 'totalPurchases' | 'lastPurchaseDate'>): Promise<Customer> => {
  const response = await fetch(`${API_BASE_URL}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customer),
  });
  if (!response.ok) throw new Error('Failed to create customer');
  return response.json();
};

export const updateCustomer = async (id: string, customer: Partial<Customer>): Promise<Customer> => {
  const response = await fetch(`${API_BASE_URL}/customers/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customer),
  });
  if (!response.ok) throw new Error('Failed to update customer');
  return response.json();
};

export const deleteCustomer = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/customers/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete customer');
};

export interface CustomerStatementTransaction {
  date: string;
  type: 'invoice' | 'payment';
  invoiceId: string;
  description: string;
  paymentMethod?: string | null;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatement {
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    shopName: string | null;
  };
  dateFrom: string | null;
  dateTo: string | null;
  openingBalance: number;
  transactions: CustomerStatementTransaction[];
  totals: { debit: number; credit: number };
  closingBalance: number;
}

export const getCustomerStatement = async (
  id: string,
  params?: { dateFrom?: string; dateTo?: string }
): Promise<CustomerStatement> => {
  const search = new URLSearchParams();
  if (params?.dateFrom) search.set('dateFrom', params.dateFrom);
  if (params?.dateTo) search.set('dateTo', params.dateTo);
  const suffix = search.toString() ? `?${search.toString()}` : '';
  const response = await fetch(`${API_BASE_URL}/customers/${id}/statement${suffix}`);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || 'Failed to fetch customer statement');
  }
  return response.json();
};
