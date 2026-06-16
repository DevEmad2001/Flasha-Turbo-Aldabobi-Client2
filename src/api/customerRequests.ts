import { API_BASE_URL } from './config';
import { throwReadableUploadError } from './uploadErrors';

export interface PreparedProductLine {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
  cost?: number;
}

export interface CustomerRequest {
  id: string;
  customerName: string;
  customerPhone: string;
  productDescription: string;
  quantity: number;
  notes?: string;
  imageUrls?: string[];
  date: string;
  status: "معلق" | "قيد التوفير" | "متوفر" | "ملغي" | "بانتظار الموافقة" | "مكتمل" | "تم التوفير" | "لم يتم التوفير";
  requestedBy: string;
  employeeId?: string;
  employeeName?: string;
  requestType?: "warehouse" | "product_request" | "supply_request" | string;
  linkedSaleId?: string | null;
  preparedAt?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  rejectionReason?: string | null;
  preparedProducts?: PreparedProductLine[] | string | null;
}

export const getCustomerRequests = async (): Promise<CustomerRequest[]> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests`);
  if (!response.ok) {
    throw new Error('Failed to fetch customer requests');
  }
  const rows = await response.json();
  return (rows as CustomerRequest[]).map((r) => ({
    ...r,
    preparedProducts: typeof r.preparedProducts === 'string'
      ? (() => { try { return JSON.parse(r.preparedProducts); } catch { return []; } })()
      : r.preparedProducts,
  }));
};

export const createCustomerRequest = async (request: Omit<CustomerRequest, 'id'> & { preparedProducts?: PreparedProductLine[] }): Promise<CustomerRequest> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    await throwReadableUploadError(response, 'Failed to create customer request');
  }
  return response.json();
};

export const updateCustomerRequest = async (id: string, request: Partial<CustomerRequest>): Promise<CustomerRequest> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    await throwReadableUploadError(response, 'Failed to update customer request');
  }
  return response.json();
};

export const deleteCustomerRequest = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete customer request');
  }
};

export const prepareCustomerRequestInvoice = async (
  id: string,
  payload: {
    products: PreparedProductLine[];
    total: number;
    discount?: number;
    discount_percentage?: number;
    discount_amount?: number;
    final_total?: number;
    notes?: string;
    employeeId?: string;
    employeeName?: string;
  }
): Promise<{ saleId: string; requestId: string; status: string }> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests/${id}/prepare-invoice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Failed to prepare invoice');
  return data;
};

export const approveCustomerRequest = async (
  id: string,
  payload: {
    paymentMethod: string;
    paidAmount: number;
    remainingAmount: number;
    dueDate?: string | null;
    products?: PreparedProductLine[];
    total?: number;
    discount?: number;
    discount_percentage?: number;
    discount_amount?: number;
    final_total?: number;
  }
): Promise<{ saleId: string; requestId: string; status: string }> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests/${id}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Failed to approve request');
  return data;
};

export const rejectCustomerRequest = async (
  id: string,
  rejectionReason: string
): Promise<{ requestId: string; status: string; rejectionReason: string }> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests/${id}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rejectionReason }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Failed to reject request');
  return data;
};
