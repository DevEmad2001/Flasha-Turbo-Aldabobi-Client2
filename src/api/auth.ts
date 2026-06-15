// Use environment variable or fallback to production backend
import { API_BASE_URL } from './config';

export const loginUser = async (username: string, password: string) => {
  const response = await fetch(`${API_BASE_URL}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || 'Login failed');
  }
  
  return response.json();
};

export const fetchCurrentUser = async () => {
  const response = await fetch(`${API_BASE_URL}/me`);
  if (!response.ok) throw new Error('Failed to fetch session');
  return response.json() as Promise<{ id: string; name: string; username: string; role: string; permissions: string[] }>;
};
