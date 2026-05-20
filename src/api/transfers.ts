import { API_BASE_URL } from './config';

export interface TransferProduct {
  productId: string;
  name: string;
  quantity: number;
  availableStock: number;
}

export interface Transfer {
  id: string;
  fromEmployeeId: string;
  fromEmployeeName: string;
  toEmployeeId: string;
  toEmployeeName: string;
  products: TransferProduct[];
  date: string;
  status: "طلب" | "مكتمل" | "مرفوض";
}

/** listAll: قائمة كاملة (أدمن / manage_transfers فقط من الواجهة). بدون ذلك يُمرَّر employeeId. */
export const getTransfers = async (options?: {
  employeeId?: string;
  listAll?: boolean;
}): Promise<Transfer[]> => {
  const qs = new URLSearchParams();
  if (options?.listAll) qs.set('listAll', '1');
  else if (options?.employeeId != null && String(options.employeeId).trim() !== '') {
    qs.set('employeeId', String(options.employeeId));
  }
  const q = qs.toString();
  const url = q ? `${API_BASE_URL}/transfers?${q}` : `${API_BASE_URL}/transfers`;
  const response = await fetch(url);
  if (!response.ok) {
    return [];
  }
  return response.json();
};

export const createTransfer = async (transfer: Omit<Transfer, 'id' | 'date'>): Promise<Transfer> => {
  const response = await fetch(`${API_BASE_URL}/transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(transfer),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create transfer');
  }
  return response.json();
};

export const updateTransferStatus = async (id: string, status: Transfer['status'], employeeId?: string): Promise<Transfer> => {
  const response = await fetch(`${API_BASE_URL}/transfers/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, employeeId }),
  });
  if (!response.ok) throw new Error('Failed to update transfer status');
  return response.json();
};

export const deleteTransfer = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/transfers/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete transfer');
};
