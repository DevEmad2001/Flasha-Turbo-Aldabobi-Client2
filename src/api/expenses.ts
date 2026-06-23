// Expenses API Endpoints

export interface Expense {
  id: string;
  description: string;
  amount: number;
  category: string;
  date: string;
  employeeId?: string;
  employeeName?: string;
  notes?: string;
}

export interface ExpenseCategory {
  id: string;
  nameAr: string;
  nameEn: string;
}

import { API_BASE_URL } from './config';

// GET /expenses
export const getExpenses = async (): Promise<Expense[]> => {
  const response = await fetch(`${API_BASE_URL}/expenses`);
  if (!response.ok) throw new Error('Failed to fetch expenses');
  return response.json();
};

// POST /expenses
export const createExpense = async (expense: Omit<Expense, 'id'>): Promise<Expense> => {
  const response = await fetch(`${API_BASE_URL}/expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expense)
  });
  if (!response.ok) throw new Error('Failed to create expense');
  return response.json();
};

// PUT /expenses/:id
export const updateExpense = async (id: string, expense: Partial<Omit<Expense, 'id'>>): Promise<Expense> => {
  const response = await fetch(`${API_BASE_URL}/expenses/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expense),
  });
  if (!response.ok) throw new Error('Failed to update expense');
  return response.json();
};

// DELETE /expenses/:id
export const deleteExpense = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/expenses/${id}`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Failed to delete expense');
};

// GET /expenses/categories
export const getExpenseCategories = async (): Promise<ExpenseCategory[]> => {
  const response = await fetch(`${API_BASE_URL}/expenses/categories`);
  if (!response.ok) throw new Error('Failed to fetch categories');
  return response.json();
};

// POST /expenses/categories
export const createExpenseCategory = async (category: Omit<ExpenseCategory, 'id'>): Promise<ExpenseCategory> => {
  const response = await fetch(`${API_BASE_URL}/expenses/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(category)
  });
  if (!response.ok) throw new Error('Failed to create category');
  return response.json();
};

// DELETE /expenses/categories/:id
export const deleteExpenseCategory = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/expenses/categories/${id}`, {
    method: 'DELETE'
  });
  if (!response.ok) throw new Error('Failed to delete category');
};
