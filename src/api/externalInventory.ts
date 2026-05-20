// External Inventory API
export interface ExternalInventoryItem {
  id: string; // 'ext:<purchaseId>'
  purchaseId: string;
  name: string;
  remaining: number;
  date: string;
  priceMin?: number;
  priceVip?: number;
  priceMid?: number;
  priceLow?: number;
}

import { API_BASE_URL } from './config';

export const getEmployeeExternalInventory = async (employeeId: string): Promise<ExternalInventoryItem[]> => {
  const response = await fetch(`${API_BASE_URL}/employees/${employeeId}/external-inventory`);
  if (!response.ok) throw new Error('Failed to fetch external inventory');
  return response.json();
};

