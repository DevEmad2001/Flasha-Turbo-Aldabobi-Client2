// API Endpoints Index
// هذا الملف يجمع كل الـ endpoints في مكان واحد

import { getApiBaseUrl } from './config';

export * from './products';
export * from './employees';
export * from './sales';
export * from './expenses';
export * from './cash';
export * from './categories';
export * from './config';

export const API_CONFIG = {
  baseUrl: getApiBaseUrl(),
  timeout: 10000,
};
