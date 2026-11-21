import { useAuth } from "@/_core/hooks/useAuth";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { useEffect } from "react";
import { useLocation } from "wouter";

/**
 * Wraps a page component and redirects unauthenticated users to /signin.
 * Preserves the current path as a `return` query param so users land back
 * where they intended after signing in.
 *
 * adminOnly: allows users with role === "admin" OR isSuperAdmin === true
 */
export function ProtectedRoute({
  component: Component,
  adminOnly = false,
}: {
  component: React.ComponentType;
  adminOnly?: boolean;
}) {
  const { user, loading } = useAuth();
  const [location, navigate] = useLocation();

  const isAdminOrSuper = user?.role === "admin" || user?.isSuperAdmin === true;

  useEffect(() => {
    if (!loading && !user) {
      navigate(`/signin?return=${encodeURIComponent(location)}`, { replace: true });
    }
    if (!loading && user && adminOnly && !isAdminOrSuper) {
      navigate("/app", { replace: true });
    }
  }, [loading, user, location, navigate, adminOnly, isAdminOrSuper]);

  if (loading) return <DashboardLayoutSkeleton />;
  if (!user) return null;
  if (adminOnly && !isAdminOrSuper) return null;

  return <Component />;
}
