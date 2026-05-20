import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

interface PermissionGuardProps {
  permission: string;
  permissionOr?: string[];
  children: React.ReactNode;
}

export function PermissionGuard({ permission, permissionOr, children }: PermissionGuardProps) {
  const { hasPermission } = useAuth();

  const allowed = hasPermission(permission) || (permissionOr?.some(p => hasPermission(p)) ?? false);
  if (!allowed) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
