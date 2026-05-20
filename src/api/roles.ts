import { API_BASE_URL } from './config';

export interface Role {
  id: string;
  name: string;
  permissions: string[];
}

export const getRoles = async (): Promise<Role[]> => {
  const response = await fetch(`${API_BASE_URL}/roles`);
  if (!response.ok) throw new Error('Failed to fetch roles');
  return response.json();
};

export const createRole = async (role: Omit<Role, 'id'>): Promise<Role> => {
  const response = await fetch(`${API_BASE_URL}/roles`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(role),
  });
  if (!response.ok) throw new Error('Failed to create role');
  return response.json();
};

export const updateRole = async (id: string, role: Partial<Omit<Role, 'id'>>): Promise<Role> => {
  const response = await fetch(`${API_BASE_URL}/roles/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(role),
  });
  if (!response.ok) throw new Error('Failed to update role');
  return response.json();
};

export const deleteRole = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/roles/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to delete role');
};
