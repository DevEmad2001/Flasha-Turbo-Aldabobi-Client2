// Shared API configuration
export const getApiBaseUrl = (): string => {
  // 1. Optional explicit URL (e.g. CI). Empty string = treat as unset so PWA/mobile use same-origin /api.
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl != null && String(envUrl).trim() !== '') {
    return String(envUrl).replace(/\/+$/, '');
  }
  // 2. Local dev: direct backend (avoid baking localhost into production builds — breaks PWA on phones)
  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    return 'http://localhost:3001';
  }
  // 3. Production / PWA / LAN: same origin (Nginx + flasha-web proxy /api → API)
  return '/api';
};

export const API_BASE_URL = getApiBaseUrl();
