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
