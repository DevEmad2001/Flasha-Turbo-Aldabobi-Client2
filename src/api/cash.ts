// Cash API Endpoints

export interface CashEntry {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  description: string;
  category: string;
  date: string;
  createdAt: string;
  employeeId?: string | null;
  employeeName?: string | null;
}

import { API_BASE_URL } from './config';

// GET /cash
export const getCashEntries = async (): Promise<CashEntry[]> => {
  const response = await fetch(`${API_BASE_URL}/cash`);
  if (!response.ok) throw new Error('Failed to fetch cash entries');
  return response.json();
};

// GET /cash/daily
export const getDailyCash = async (date?: string): Promise<CashEntry[]> => {
  const targetDate = date || new Date().toISOString().split('T')[0];
  const response = await fetch(`${API_BASE_URL}/cash/daily?date=${targetDate}`);
  if (!response.ok) throw new Error('Failed to fetch daily cash');
  return response.json();
};

// POST /cash
export const createCashEntry = async (entry: Omit<CashEntry, 'id' | 'createdAt'>): Promise<CashEntry> => {
  const response = await fetch(`${API_BASE_URL}/cash`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry)
  });
  if (!response.ok) throw new Error('Failed to create cash entry');
  return response.json();
};

// DELETE /cash/:id
export const deleteCashEntry = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/cash/${id}`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Failed to delete cash entry');
};

// GET /cash/summary
export const getCashSummary = async (date?: string): Promise<{ totalIncome: number; totalExpense: number; balance: number }> => {
  const entries = await getDailyCash(date);
  const totalIncome = entries.filter(e => e.type === 'income').reduce((sum, e) => sum + e.amount, 0);
  const totalExpense = entries.filter(e => e.type === 'expense').reduce((sum, e) => sum + e.amount, 0);
  
  return { totalIncome, totalExpense, balance: totalIncome - totalExpense };
};
