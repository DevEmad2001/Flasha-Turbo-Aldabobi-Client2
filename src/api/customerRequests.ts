import { API_BASE_URL } from './config';
import { throwReadableUploadError } from './uploadErrors';

export interface CustomerRequest {
  id: string;
  customerName: string;
  customerPhone: string;
  productDescription: string;
  quantity: number;
  notes?: string;
  imageUrls?: string[];
  date: string;
  status: "معلق" | "قيد التوفير" | "متوفر" | "ملغي";
  requestedBy: string;
}

export const getCustomerRequests = async (): Promise<CustomerRequest[]> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests`);
  if (!response.ok) {
    throw new Error('Failed to fetch customer requests');
  }
  return response.json();
};

export const createCustomerRequest = async (request: Omit<CustomerRequest, 'id'>): Promise<CustomerRequest> => {
  const response = await fetch(`${API_BASE_URL}/customer-requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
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
    headers: {
      'Content-Type': 'application/json',
    },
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
