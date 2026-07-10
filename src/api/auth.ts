// Use environment variable or fallback to production backend
import { API_BASE_URL } from './config';

const readJsonResponse = async (response: Response) => {
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  if (!contentType.includes('application/json')) {
    const startsWithHtml = /^\s*</.test(text);
    throw new Error(
      startsWithHtml
        ? `Login API returned HTML instead of JSON. Check API URL: ${API_BASE_URL}`
        : text || 'Login failed'
    );
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Login API returned invalid JSON');
  }
};

export const loginUser = async (username: string, password: string) => {
  const response = await fetch(`${API_BASE_URL}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await readJsonResponse(response);
  
  if (!response.ok) {
    throw new Error(data.error || 'Login failed');
  }
  
  return data;
};

export const fetchCurrentUser = async () => {
  const response = await fetch(`${API_BASE_URL}/me`);
  if (!response.ok) throw new Error('Failed to fetch session');
  return response.json() as Promise<{ id: string; name: string; username: string; role: string; permissions: string[] }>;
};
