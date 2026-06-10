import { API_BASE_URL } from './config';

export interface DamageRecord {
  id: string;
  productId: string;
  productName?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  reason?: string;
  sourceType: 'Product' | 'Return' | string;
  sourceId?: string;
  createdBy?: string;
  createdAt: string;
  notes?: string;
}

export const getDamageRecords = async (params?: {
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  productId?: string;
}): Promise<DamageRecord[]> => {
  const q = new URLSearchParams();
  if (params?.date) q.set('date', params.date);
  if (params?.dateFrom) q.set('dateFrom', params.dateFrom);
  if (params?.dateTo) q.set('dateTo', params.dateTo);
  if (params?.productId) q.set('productId', params.productId);
  const suffix = q.toString() ? `?${q.toString()}` : '';
  const response = await fetch(`${API_BASE_URL}/damage-records${suffix}`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to fetch damage records');
  }
  return response.json();
};

export const createDamageFromProduct = async (payload: {
  productId: string;
  quantity: number;
  reason: string;
  notes?: string;
  createdBy?: string;
}): Promise<DamageRecord> => {
  const response = await fetch(`${API_BASE_URL}/damage-records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to record damage');
  }
  return response.json();
};


