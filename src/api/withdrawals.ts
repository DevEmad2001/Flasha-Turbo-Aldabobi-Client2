import { API_BASE_URL } from './config';

export interface WithdrawalProduct {
  productId: string;
  name: string;
  quantity: number;
  price: number;
  minSellPrice: number;
}

export interface Withdrawal {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeRole: string;
  products: WithdrawalProduct[];
  date: string;
  status: "مسحوب" | "مباع جزئياً" | "مباع كلياً";
  totalValue: number;
  soldValue: number;
}

export const getWithdrawals = async (employeeId?: string): Promise<Withdrawal[]> => {
  const url = employeeId 
    ? `${API_BASE_URL}/withdrawals?employeeId=${encodeURIComponent(employeeId)}`
    : `${API_BASE_URL}/withdrawals`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`فشل تحميل السحوبات: ${response.status}`);
  }
  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

export const createWithdrawal = async (withdrawal: Omit<Withdrawal, 'id'>): Promise<Withdrawal> => {
  const response = await fetch(`${API_BASE_URL}/withdrawals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withdrawal),
  });
  if (!response.ok) throw new Error('Failed to create withdrawal');
  return response.json();
};

export const updateWithdrawal = async (id: string, withdrawal: Partial<Withdrawal>): Promise<Withdrawal> => {
  const response = await fetch(`${API_BASE_URL}/withdrawals/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withdrawal),
  });
  if (!response.ok) throw new Error('Failed to update withdrawal');
  return response.json();
};

export const deleteWithdrawal = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/withdrawals/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete withdrawal');
};
