import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './auth-context.js';

/**
 * Gates a route subtree on an active session. While session restore is in
 * flight (`status === 'loading'`), renders nothing rather than flashing a
 * redirect-then-back — that flash is exactly the bug session restore
 * exists to prevent. On `unauthenticated`, redirects to `/login`,
 * preserving the attempted path in router state so login can send the
 * founder back where they meant to go.
 *
 * Two usage shapes: as a layout route (`<ProtectedRoute />` renders an
 * `<Outlet />` for nested routes) or wrapping a single element
 * (`<ProtectedRoute><Page /></ProtectedRoute>`).
 */
export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return null;
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}
