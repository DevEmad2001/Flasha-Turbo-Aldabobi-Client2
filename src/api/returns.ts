// Returns API Endpoints

export interface ReturnProduct {
  productId: string;
  productName: string;
  quantity: number;
  availableStock?: number;
  invoiceId?: string;
  saleDate?: string;
  soldQuantity?: number;
  employeeId?: string;
  employeeName?: string;
  price?: number;
  cost?: number;
}

export interface Return {
  id: string;
  returnType: "مستودعي" | "عميل";
  products: ReturnProduct[];
  reason: string;
  damage_reason?: string;
  employeeId: string;
  employeeName: string;
  customerId?: string;
  customerName?: string;
  date: string;
  status: "معلق" | "مقبول" | "مقبول – تم الإخراج" | "مرفوض";
  adminAction?: "warehouse" | "discard" | "damage_warehouse" | "exchange_damage";
  employeeRole?: string;
}

import { API_BASE_URL } from './config';

// GET /returns
export const getReturns = async (employeeId?: string): Promise<Return[]> => {
  const url = employeeId 
    ? `${API_BASE_URL}/returns?employeeId=${employeeId}`
    : `${API_BASE_URL}/returns`;
  const response = await fetch(url);
  if (!response.ok) {
    return [];
  }
  return response.json();
};

// POST /returns
export const createReturn = async (ret: Omit<Return, 'id'>): Promise<Return> => {
  const response = await fetch(`${API_BASE_URL}/returns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ret)
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create return');
  }
  return response.json();
};

// PUT /returns/:id
export const updateReturn = async (id: string, ret: Partial<Return>): Promise<Return> => {
  const response = await fetch(`${API_BASE_URL}/returns/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ret)
  });
  if (!response.ok) throw new Error('Failed to update return');
  return response.json();
};

// PATCH /returns/:id/status
export const updateReturnStatus = async (id: string, status: string, adminAction?: string): Promise<Return> => {
  const response = await fetch(`${API_BASE_URL}/returns/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, adminAction })
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update return status');
  }
  return response.json();
};

export const deleteReturn = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/returns/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete return');
};
