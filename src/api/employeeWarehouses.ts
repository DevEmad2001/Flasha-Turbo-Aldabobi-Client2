// Employee Warehouses API Endpoints

export interface WarehouseProduct {
  id?: string;
  productId: string;
  name?: string;
  nameAr?: string;
  nameEn?: string;
  category?: string;
  image?: string | null;
  quantity: number;
  cost?: number;
  costPrice?: number;
  soldPrice?: number;
  priceVip?: number;
  priceMid?: number;
  priceLow?: number;
  withdrawDate?: string;
  status?: 'withdrawn' | 'sold' | 'external' | 'suspended';
  saleId?: string | null;
}

export interface EmployeeWarehouse {
  id: string;
  employeeId?: string;
  employeeName?: string;
  employeeRole?: string;
  nameAr?: string;
  nameEn?: string;
  roleAr?: string;
  roleEn?: string;
  products: WarehouseProduct[];
}

export interface EmployeeWithdrawnSummary {
  productId: string;
  productName?: string;
  available: number;
}

import { API_BASE_URL } from './config';

// GET /employee-warehouses
export const getEmployeeWarehouses = async (employeeId?: string | number | null): Promise<EmployeeWarehouse[]> => {
  const id = (employeeId != null && employeeId !== '' && typeof employeeId !== 'object')
    ? String(employeeId)
    : undefined;
  const url = id
    ? `${API_BASE_URL}/employee-warehouses?employeeId=${encodeURIComponent(id)}`
    : `${API_BASE_URL}/employee-warehouses`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load employee warehouses: ${response.status}`);
  return response.json();
};

export const getEmployeeWithdrawnSummary = async (employeeId: string): Promise<EmployeeWithdrawnSummary[]> => {
  const response = await fetch(`${API_BASE_URL}/employees/${employeeId}/withdrawn-summary`);
  if (!response.ok) throw new Error('Failed to fetch employee withdrawn summary');
  return response.json();
};

export interface EmployeeRecord {
  withdrawals: Array<{ id: string; products: any[]; date: string; totalValue?: number }>;
  sales: Array<{ id: string; products: any[]; createdAt: string; total?: number }>;
  transfersOut: Array<{ id: string; products: any[]; date: string; toEmployeeName?: string }>;
  transfersIn: Array<{ id: string; products: any[]; date: string; fromEmployeeName?: string }>;
  returns: Array<{ id: string; products: any[]; date: string; returnType?: string }>;
  currentInventory: Array<{ productId: string; productName: string; quantity: number; cost: number; totalValue: number }>;
}

export const getEmployeeRecord = async (employeeId: string): Promise<EmployeeRecord> => {
  const response = await fetch(`${API_BASE_URL}/employees/${employeeId}/record`);
  if (!response.ok) throw new Error('Failed to fetch employee record');
  return response.json();
};

export const deleteEmployeeWarehouseData = async (employeeId: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/employees/${employeeId}/warehouse-data`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Failed to delete employee warehouse data');
};
