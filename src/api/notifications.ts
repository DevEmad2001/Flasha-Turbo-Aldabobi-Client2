
import { API_BASE_URL } from './config';

export interface Notification {
  id: string;
  type: "payment_due" | "low_stock" | "system";
  titleAr: string;
  titleEn: string;
  messageAr: string;
  messageEn: string;
  date: string;
  isRead: boolean;
  priority: "high" | "medium" | "low";
  relatedId?: string;
}

export const getNotifications = async (params?: { employeeId?: string; isAdmin?: boolean }): Promise<Notification[]> => {
  const search = new URLSearchParams();
  if (params?.employeeId) search.set('employeeId', params.employeeId);
  if (params?.isAdmin) search.set('isAdmin', 'true');
  const url = `${API_BASE_URL}/notifications${search.toString() ? '?' + search.toString() : ''}`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Failed to fetch notifications');
  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

export const createNotification = async (notification: Omit<Notification, 'id'>): Promise<Notification> => {
  const response = await fetch(`${API_BASE_URL}/notifications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(notification)
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create notification');
  }
  return response.json();
};

export const markNotificationRead = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/notifications/${id}/read`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to mark notification as read');
  }
};

export const markAllNotificationsRead = async (params?: { employeeId?: string; isAdmin?: boolean }): Promise<void> => {
  const search = new URLSearchParams();
  if (params?.employeeId) search.set('employeeId', params.employeeId);
  if (params?.isAdmin) search.set('isAdmin', 'true');
  const url = `${API_BASE_URL}/notifications/read-all${search.toString() ? '?' + search.toString() : ''}`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to mark all notifications as read');
  }
};

export const deleteNotification = async (id: string): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/notifications/${id}`, {
    method: 'DELETE'
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete notification');
  }
};
