// Shared API configuration
export const getApiBaseUrl = (): string => {
  // 1. Optional explicit URL (e.g. CI). Empty string = treat as unset so PWA/mobile use same-origin /api.
  const envUrl = import.meta.env.VITE_API_URL;
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  if (envUrl != null && String(envUrl).trim() !== '') {
    const configuredUrl = String(envUrl).trim().replace(/\/+$/, '');
    const isLanPage =
      currentHost !== '' &&
      currentHost !== 'localhost' &&
      currentHost !== '127.0.0.1' &&
      currentHost !== '::1';
    if (isLanPage && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredUrl)) {
      return '/api';
    }
    return configuredUrl;
  }
  // 2. Local dev: direct backend (avoid baking localhost into production builds — breaks PWA on phones)
  if (currentHost === 'localhost') {
    return 'http://localhost:3001';
  }
  // 3. Production / PWA / LAN: same origin (Nginx + flasha-web proxy /api → API)
  return '/api';
};

export const API_BASE_URL = getApiBaseUrl();

let apiInterceptorInstalled = false;

const isValidSignedToken = (token: unknown): token is string => {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 2 && parts.every((part) => part.length > 0);
};

export const installApiAuthorization = (): void => {
  if (apiInterceptorInstalled || typeof window === 'undefined') return;
  apiInterceptorInstalled = true;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const apiUrl = new URL(API_BASE_URL, window.location.origin);
    const requestUrl = new URL(rawUrl, window.location.origin);
    const apiPath = apiUrl.pathname.replace(/\/+$/, '');
    const isApiPath =
      apiPath === '' ||
      requestUrl.pathname === apiPath ||
      requestUrl.pathname.startsWith(`${apiPath}/`);
    const isApiRequest = requestUrl.origin === apiUrl.origin && isApiPath;

    if (!isApiRequest) return nativeFetch(input, init);

    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    try {
      const saved = localStorage.getItem('flasha-user');
      const token = saved ? JSON.parse(saved)?.token : null;
      if (isValidSignedToken(token) && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      localStorage.removeItem('flasha-user');
    }

    const response = await nativeFetch(input, { ...init, headers });
    if (response.status === 401 && requestUrl.pathname !== `${apiUrl.pathname}/login`) {
      localStorage.removeItem('flasha-user');
      window.dispatchEvent(new Event('flasha:unauthorized'));
    }
    return response;
  };
};
