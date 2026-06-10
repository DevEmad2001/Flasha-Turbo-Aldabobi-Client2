// Employees API Endpoints

import { API_BASE_URL } from './config';

export interface Employee {
  id: string;
  name: string;
  username: string;
  phone: string;
  role: string;
  salary: number;
  startDate: string;
  status: 'active' | 'inactive';
  totalSales?: number;
}

export interface CreateEmployeeInput extends Omit<Employee, 'id'> {
  password: string;
}

// GET /employees
export const getEmployees = async (): Promise<Employee[]> => {
  const response = await fetch(`${API_BASE_URL}/employees`);
  if (!response.ok) throw new Error('Failed to fetch employees');
  return response.json();
};

// GET /employees/:id
export const getEmployee = async (id: string): Promise<Employee | undefined> => {
  const response = await fetch(`${API_BASE_URL}/employees/${id}`);
  if (!response.ok) {
    if (response.status === 404) return undefined;
    throw new Error('Failed to fetch employee');
  }
  return response.json();
};

// POST /employees
export const createEmployee = async (employee: CreateEmployeeInput): Promise<Employee> => {
  const response = await fetch(`${API_BASE_URL}/employees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(employee)
  });
  const data = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = data && typeof data.error === 'string' ? data.error : 'فشل إنشاء الموظف';
    throw new Error(message);
  }
  return data as Employee;
};

// PUT /employees/:id
export const updateEmployee = async (id: string, employee: Partial<Employee>): Promise<Employee> => {
  const response = await fetch(`${API_BASE_URL}/employees/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(employee)
  });
  if (!response.ok) throw new Error('Failed to update employee');
  return response.json();
};

// DELETE /employees/:id
export const deleteEmployee = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/employees/${id}`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Failed to delete employee');
};
