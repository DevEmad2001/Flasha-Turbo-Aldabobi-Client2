// Products API Endpoints

import { API_BASE_URL } from './config';
import { throwReadableUploadError } from './uploadErrors';

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  discount: number;
  /** @deprecated Use price instead */
  priceVip?: number;
  /** @deprecated Use price instead */
  priceMid?: number;
  /** @deprecated Use price instead */
  priceLow?: number;
  minSellPrice: number;
  cost: number;
  stock: number;
  minStock: number;
  image?: string;
  barcode?: string;
  versions?: string[];
  createdAt: string;
  updatedAt: string;
}

// GET /products — lite=1 skips image blobs (safer on mobile PWA)
export const getProducts = async (options?: { lite?: boolean }): Promise<Product[]> => {
  const qs = options?.lite ? "?lite=1" : "";
  const response = await fetch(`${API_BASE_URL}/products${qs}`);
  if (!response.ok) throw new Error('Failed to fetch products');
  return response.json();
};

// GET /products/:id
export const getProduct = async (id: string): Promise<Product | undefined> => {
  const response = await fetch(`${API_BASE_URL}/products/${id}`);
  if (!response.ok) {
    if (response.status === 404) return undefined;
    throw new Error('Failed to fetch product');
  }
  return response.json();
};

/** GET /products/by-barcode/:code */
export const getProductByBarcode = async (code: string): Promise<Product | undefined> => {
  const trimmed = String(code || '').trim();
  if (!trimmed) return undefined;
  const response = await fetch(`${API_BASE_URL}/products/by-barcode/${encodeURIComponent(trimmed)}`);
  if (!response.ok) {
    if (response.status === 404) return undefined;
    throw new Error('Failed to fetch product by barcode');
  }
  return response.json();
};

export interface ProductHistoryItem {
  date: string;
  action: string;
  quantity: number;
  user: string;
}

// GET /products/:id/history
export const getProductHistory = async (id: string): Promise<ProductHistoryItem[]> => {
  const response = await fetch(`${API_BASE_URL}/products/${id}/history`);
  if (!response.ok) return [];
  return response.json();
};

// POST /products
export type CreateProductInput = Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;

export const createProduct = async (product: CreateProductInput): Promise<Product> => {
  const response = await fetch(`${API_BASE_URL}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(product)
  });
  if (!response.ok) await throwReadableUploadError(response, 'Failed to create product');
  return response.json();
};

// PUT /products/:id
export const updateProduct = async (id: string, product: Partial<Product>): Promise<Product> => {
  const response = await fetch(`${API_BASE_URL}/products/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(product)
  });
  if (!response.ok) await throwReadableUploadError(response, 'Failed to update product');
  return response.json();
};

export interface ProductStockSummary {
  productId: string;
  mainStock: number;
  employeeStock: number;
  totalStock: number;
}

// GET /products/stock-summary
export const getProductStockSummary = async (): Promise<ProductStockSummary[]> => {
  const response = await fetch(`${API_BASE_URL}/products/stock-summary`);
  if (!response.ok) throw new Error('Failed to fetch product stock summary');
  return response.json();
};

// DELETE /products/:id
export const deleteProduct = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!response.ok) {
    const body = await response.json().catch(() => ({} as { error?: string }));
    const msg = typeof body?.error === 'string' && body.error.trim() ? body.error : 'Failed to delete product';
    throw new Error(msg);
  }
};
