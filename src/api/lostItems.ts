export interface LostItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  dateLost: string;
  notes: string;
  createdBy: string;
  createdAt: string;
  status?: string;
  employeeId?: string;
  employeeName?: string;
  costPrice?: number;
  salePrice?: number;
}

export interface SellerAvailableProduct {
  id: string;
  name: string;
  cost?: number;
  price?: number;
  availableStock: number;
  isExternal?: boolean;
}

import { API_BASE_URL } from './config';

export const getLostItems = async (): Promise<LostItem[]> => {
  const response = await fetch(`${API_BASE_URL}/lost-items`);
  if (!response.ok) return [];
  return response.json();
};

export const createLostItem = async (item: Omit<LostItem, 'id' | 'createdAt'> & { mainStock?: boolean }): Promise<LostItem> => {
  const response = await fetch(`${API_BASE_URL}/lost-items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || 'Failed to create lost item');
  }
  return response.json();
};

export const getSellerAvailableProducts = async (employeeId: string): Promise<SellerAvailableProduct[]> => {
  const response = await fetch(`${API_BASE_URL}/employees/${employeeId}/available-products`);
  if (!response.ok) return [];
  return response.json();
};

export type StatusUpdatePayload = Partial<LostItem> & { action?: 'restock' | 'delete' };

export const updateLostItem = async (id: string, payload: StatusUpdatePayload): Promise<LostItem> => {
  const response = await fetch(`${API_BASE_URL}/lost-items/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body?.error || 'Failed to update lost item');
  }
  return response.json();
};

export const deleteLostItem = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/lost-items/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete lost item');
};
