import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react";
import { fetchAppSettings } from "@/api/appSettings";
import { fetchCurrentUser } from "@/api/auth";
import { setInvoiceLogoUrl } from "@/lib/printSaleInvoice";

interface User {
  id: string;
  name: string;
  username: string;
  role: string;
  permissions?: string[];
  token: string;
  /** دقائق الخمول قبل تسجيل الخروج (من الخادم) */
  sessionIdleTimeoutMinutes?: number;
  /** شعار الفواتير القابل للتهيئة من الإعدادات */
  invoiceLogoUrl?: string;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  hasPermission: (permission: string) => boolean;
  login: (userData: User) => void;
  logout: () => void;
  /** مزامنة مدة الجلسة من الخادم (بعد تغيير الإعدادات أو عند الحاجة) */
  refreshSessionPolicy: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_SESSION_IDLE_MINUTES = 3;
const MAX_SESSION_IDLE_MINUTES = 24 * 60;

function clampSessionMinutes(raw: unknown): number {
  const n = typeof raw === "number" ? raw : parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n) || n < 1 || n > MAX_SESSION_IDLE_MINUTES) return DEFAULT_SESSION_IDLE_MINUTES;
  return n;
}

function hasValidSignedToken(token: unknown): token is string {
  return typeof token === "string" && token.split(".").length === 2;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem("flasha-user");
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved) as User & { lastActivity?: number };
      if (!hasValidSignedToken(parsed.token)) {
        localStorage.removeItem("flasha-user");
        return null;
      }
      const lastActivity = parsed.lastActivity || 0;
      const now = Date.now();
      const sessionM = clampSessionMinutes(parsed.sessionIdleTimeoutMinutes);
      const timeoutMs = sessionM * 60 * 1000;
      if (!lastActivity || now - lastActivity > timeoutMs) {
        localStorage.removeItem("flasha-user");
        return null;
      }
      const { lastActivity: _ignored, ...userData } = parsed;
      return { ...(userData as User), sessionIdleTimeoutMinutes: sessionM };
    } catch {
      localStorage.removeItem("flasha-user");
      return null;
    }
  });
  const [lastActivity, setLastActivity] = useState<number>(() => {
    const saved = localStorage.getItem("flasha-user");
    if (!saved) return Date.now();
    try {
      const parsed = JSON.parse(saved) as { lastActivity?: number };
      return parsed.lastActivity || Date.now();
    } catch {
      return Date.now();
    }
  });

  const isAuthenticated = !!user;

  const refreshSessionPolicy = useCallback(async () => {
    try {
      const s = await fetchAppSettings();
      const m = clampSessionMinutes(s.sessionIdleTimeoutMinutes);
      if (s.invoiceLogoUrl) setInvoiceLogoUrl(s.invoiceLogoUrl);
      setUser((u) => (u ? { ...u, sessionIdleTimeoutMinutes: m, invoiceLogoUrl: s.invoiceLogoUrl ?? u.invoiceLogoUrl } : null));
    } catch {
      /* keep current value */
    }
  }, []);

  useEffect(() => {
    if (!user?.token) return;
    fetchCurrentUser()
      .then((fresh) => {
        const freshLogo = (fresh as { invoiceLogoUrl?: string }).invoiceLogoUrl;
        if (freshLogo) setInvoiceLogoUrl(freshLogo);
        setUser((u) =>
          u
            ? {
                ...u,
                name: fresh.name,
                role: fresh.role,
                permissions: fresh.permissions,
                invoiceLogoUrl: freshLogo ?? u.invoiceLogoUrl,
              }
            : null
        );
      })
      .catch(() => {
        /* keep cached session */
      });
  }, [user?.token]);

  useEffect(() => {
    if (user) {
      const data = { ...user, lastActivity };
      localStorage.setItem("flasha-user", JSON.stringify(data));
    } else {
      localStorage.removeItem("flasha-user");
    }
  }, [user, lastActivity]);

  useEffect(() => {
    if (!user?.id) return;
    refreshSessionPolicy();
  }, [user?.id, refreshSessionPolicy]);

  useEffect(() => {
    const sessionM = clampSessionMinutes(user?.sessionIdleTimeoutMinutes);
    const timeoutMs = sessionM * 60 * 1000;

    const updateActivity = () => {
      setLastActivity(Date.now());
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
    const saved = localStorage.getItem("flasha-user");
        if (!saved) return;
        try {
          const parsed = JSON.parse(saved) as { lastActivity?: number; sessionIdleTimeoutMinutes?: number };
          const savedLast = parsed.lastActivity || 0;
          const now = Date.now();
          const visM = clampSessionMinutes(parsed.sessionIdleTimeoutMinutes);
          const visTimeoutMs = visM * 60 * 1000;
          if (!savedLast || now - savedLast > visTimeoutMs) {
            setUser(null);
            localStorage.removeItem("flasha-user");
          } else {
            setLastActivity(savedLast);
          }
        } catch {
          setUser(null);
          localStorage.removeItem("flasha-user");
        }
      }
    };

    window.addEventListener("mousemove", updateActivity);
    window.addEventListener("keydown", updateActivity);
    window.addEventListener("click", updateActivity);
    window.addEventListener("scroll", updateActivity);
    window.addEventListener("touchstart", updateActivity);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const interval = window.setInterval(() => {
      if (!user) return;
      const now = Date.now();
      if (now - lastActivity > timeoutMs) {
        setUser(null);
        localStorage.removeItem("flasha-user");
      }
    }, 30 * 1000);

    return () => {
      window.removeEventListener("mousemove", updateActivity);
      window.removeEventListener("keydown", updateActivity);
      window.removeEventListener("click", updateActivity);
      window.removeEventListener("scroll", updateActivity);
      window.removeEventListener("touchstart", updateActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(interval);
    };
  }, [user, lastActivity, user?.sessionIdleTimeoutMinutes]);

  useEffect(() => {
    const handleUnauthorized = () => setUser(null);
    window.addEventListener("flasha:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("flasha:unauthorized", handleUnauthorized);
  }, []);

  const hasPermission = (permission: string) => {
    if (!user) return false;
    const r = String(user.role || "").trim();
    if (/^admin$/i.test(r) || r === "مدير النظام") return true;
    if (user.permissions?.includes("all")) return true;
    return user.permissions?.includes(permission) || false;
  };

  const login = (userData: User) => {
    const sessionIdleTimeoutMinutes = clampSessionMinutes(userData.sessionIdleTimeoutMinutes);
    if (userData.invoiceLogoUrl) setInvoiceLogoUrl(userData.invoiceLogoUrl);
    const loggedInAt = Date.now();
    const normalizedUser = { ...userData, sessionIdleTimeoutMinutes };
    localStorage.setItem("flasha-user", JSON.stringify({ ...normalizedUser, lastActivity: loggedInAt }));
    setUser(normalizedUser);
    setLastActivity(loggedInAt);
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem("flasha-user");
  };

  return (
    <AuthContext.Provider
      value={{ user, isAuthenticated, hasPermission, login, logout, refreshSessionPolicy }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
