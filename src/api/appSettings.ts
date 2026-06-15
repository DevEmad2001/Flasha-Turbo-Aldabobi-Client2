import { API_BASE_URL } from "./config";

export type AppSettingsResponse = {
  sessionIdleTimeoutMinutes: number;
  /** شعار الفواتير القابل للتهيئة (requirement #15) */
  invoiceLogoUrl?: string;
};

export async function updateAppSettingsLogo(invoiceLogoUrl: string): Promise<AppSettingsResponse> {
  const response = await fetch(`${API_BASE_URL}/app-settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invoiceLogoUrl }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || "Failed to update logo");
  }
  return response.json();
}

export async function fetchAppSettings(): Promise<AppSettingsResponse> {
  const response = await fetch(`${API_BASE_URL}/app-settings`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || "Failed to load app settings");
  }
  return response.json();
}

export async function updateAppSettingsSessionIdle(
  sessionIdleTimeoutMinutes: number
): Promise<AppSettingsResponse> {
  const response = await fetch(`${API_BASE_URL}/app-settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionIdleTimeoutMinutes }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || "Failed to update settings");
  }
  return response.json();
}
