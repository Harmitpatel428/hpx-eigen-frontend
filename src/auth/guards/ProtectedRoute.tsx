import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { Wanted } from '../session';
import { CannotStart } from '../../connection/CannotStart';
import { AppLayout } from '../../components/layout/AppLayout';

export interface ProtectedRouteProps {
  children: React.ReactNode;
  
  // Authorization checks
  requireRole?: string;
  requireAnyRole?: string[];
  requirePermission?: string;
  requireAnyPermission?: string[];
  requireAllPermissions?: string[];
  
  // Custom Fallbacks
  fallback?: React.ReactNode;
  loadingFallback?: React.ReactNode;
  errorFallback?: React.ReactNode;
  
  // Redirect
  redirectTo?: string;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requireRole,
  requireAnyRole,
  requirePermission,
  requireAnyPermission,
  requireAllPermissions,
  fallback = null,
  loadingFallback = <AppLayout isLoading={true} />,
  errorFallback = <div data-testid="auth-error">Authentication error.</div>,
  redirectTo = '/login',
}) => {
  const { status, permissions, user, waitsFor } = useAuth();
  const { pathname, search, hash } = useLocation();

  // 1. FSM States - In Progress. Not REFRESHING: a new access token must not take away the page someone is writing on.
  if (status === 'UNINITIALIZED' || status === 'RESTORING') {
    return null;
  }

  // Signed in, but nothing answered: not the sign-in page.
  if (status === 'RESTORE_ERROR') return <CannotStart />;

  // 2. FSM States - Logged Out or Missing User
  if (status === 'UNAUTHENTICATED' || !user) {
    const wanted: Wanted | undefined = waitsFor ? { to: pathname + search + hash, for: waitsFor } : undefined;
    return <Navigate to={redirectTo} replace state={wanted} />;
  }
  
  // 3. FSM States - Errors
  if (status === 'AUTH_ERROR' || status === 'NETWORK_ERROR') {
    return <>{errorFallback}</>;
  }

  // 4. Authorized State - Delegate to PermissionService
  if (requireRole && !permissions.hasRole(requireRole)) {
    return <>{fallback}</>;
  }
  
  if (requireAnyRole && !permissions.hasAnyRole(requireAnyRole)) {
    return <>{fallback}</>;
  }
  
  if (requirePermission && !permissions.can(requirePermission)) {
    return <>{fallback}</>;
  }
  
  if (requireAnyPermission && !permissions.canAny(requireAnyPermission)) {
    return <>{fallback}</>;
  }
  
  if (requireAllPermissions && !permissions.canAll(requireAllPermissions)) {
    return <>{fallback}</>;
  }

  // 5. Authorized - Render
  return <>{children}</>;
};
