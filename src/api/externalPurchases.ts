// External Purchases API Endpoints

export interface ExternalPurchase {
  id: string;
  productName: string;
  quantity: number;
  totalCost: number;
  supplier: string;
  invoiceNumber?: string;
  invoiceFile?: { name: string; url: string };
  invoiceImage?: string;
  date: string;
  notes?: string;
  status: "مكتمل" | "معلق" | "مرفوض" | "قيد التنفيذ" | "ملغي";
  employeeId?: string;
  employeeName?: string;
  priceMin?: number;
  priceVip?: number;
  priceMid?: number;
  priceLow?: number;
}

import { API_BASE_URL } from './config';
import { throwReadableUploadError } from './uploadErrors';

/** طلبات بانتظار موافقة الإدارة — لا يُضاف مخزون حتى التأكيد */
export const EXTERNAL_PURCHASE_AWAITING_STATUSES = ['معلق', 'قيد التنفيذ'] as const;

export const isExternalPurchaseAwaitingApproval = (status: string | undefined) =>
  EXTERNAL_PURCHASE_AWAITING_STATUSES.includes(status as (typeof EXTERNAL_PURCHASE_AWAITING_STATUSES)[number]);

// GET /external-purchases
export const getExternalPurchases = async (employeeId?: string): Promise<ExternalPurchase[]> => {
  const url = employeeId
    ? `${API_BASE_URL}/external-purchases?employeeId=${encodeURIComponent(employeeId)}`
    : `${API_BASE_URL}/external-purchases`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Failed to fetch external purchases');
  return response.json();
};

// POST /external-purchases
export const createExternalPurchase = async (purchase: Omit<ExternalPurchase, 'id'>): Promise<ExternalPurchase> => {
  const response = await fetch(`${API_BASE_URL}/external-purchases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(purchase)
  });
  if (!response.ok) {
    await throwReadableUploadError(response, 'Failed to create external purchase');
  }
  return response.json();
};

// PUT /external-purchases/:id
export const updateExternalPurchase = async (id: string, purchase: Partial<ExternalPurchase>): Promise<ExternalPurchase> => {
  const response = await fetch(`${API_BASE_URL}/external-purchases/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(purchase)
  });
  if (!response.ok) {
    await throwReadableUploadError(response, 'Failed to update external purchase');
  }
  return response.json();
};

// DELETE /external-purchases/:id
export const deleteExternalPurchase = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/external-purchases/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete external purchase');
  }
};
