import React, { createContext, useContext, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { AuthContextValue, AuthState, User } from '../contracts/AuthContext';
import { AuthMachine } from '../machine/authMachine';
import { authEventBus, AUTH_EVENTS } from '../events/authEvents';
import { tokenStorage, isStorageDegraded } from '../storage/tokenStorage';
import { toast } from '../../components/notifications/notify';
import { api } from '../services/api';
import { PermissionServiceImpl } from '../services/PermissionServiceImpl';
import { clearStageFilter } from '../../utils/salesDashboardPrefs';
import * as Sentry from '@sentry/react';

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const fsm = useRef(new AuthMachine());
  const permissionService = useRef(new PermissionServiceImpl());
  const [status, setStatus] = useState<AuthState>(fsm.current.state);
  const [user, setUser] = useState<User | null>(null);

  // Sync FSM state to React state
  useEffect(() => {
    return fsm.current.subscribe((newState) => {
      setStatus(newState);
    });
  }, []);

  // Orchestrate Auth Events
  useEffect(() => {
    const unsubRefreshStart = authEventBus.subscribe(AUTH_EVENTS.REFRESH_STARTED, () => {
      if (fsm.current.state === 'AUTHENTICATED') {
        fsm.current.transition('REFRESHING');
      }
    });

    const unsubRefreshSuccess = authEventBus.subscribe(AUTH_EVENTS.REFRESH_SUCCESS, () => {
      if (fsm.current.state === 'REFRESHING') {
        fsm.current.transition('AUTHENTICATED');
      }
    });

    const unsubLogout = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, () => {
      setUser(null);
      if (fsm.current.state !== 'UNAUTHENTICATED') {
        fsm.current.transition('UNAUTHENTICATED');
      }
    });

    return () => {
      unsubRefreshStart();
      unsubRefreshSuccess();
      unsubLogout();
    };
  }, []);

  // Session Restoration
  useEffect(() => {
    let isMounted = true;

    const restoreSession = async () => {
      if (fsm.current.state !== 'UNINITIALIZED') return;

      // Skip restore on all public auth pages to prevent a 401 loop:
      // AuthContext fires /users/me with no token → 401 → interceptor redirects
      // to /login → appears as an unexpected page refresh on /signup.
      const currentPath = window.location.pathname;
      const isPublicAuthRoute =
        currentPath.includes('/login') ||
        currentPath.includes('/signup') ||
        currentPath.includes('/register');

      if (isPublicAuthRoute) {
        fsm.current.transition('UNAUTHENTICATED');
        return;
      }

      const tokens = tokenStorage.get();
      if (!tokens) {
        fsm.current.transition('UNAUTHENTICATED');
        return;
      }

      try {
        fsm.current.transition('RESTORING');
        const res = await api.get('/api/v1/users/me');
        if (isMounted) {
          // Unwrap { success, data: { id, email, name, permissions, roles, ... } }
          const userData = (res.data as any)?.data ?? res.data;
          const perms = userData?.permissions || {};
          const roles = userData?.roles || [];

          setUser(userData as User);
          permissionService.current.setManifest(perms, roles);

          fsm.current.transition('AUTHENTICATED');
        }
      } catch (error) {
        if (isMounted) {
          fsm.current.transition('RESTORE_ERROR');
          fsm.current.transition('UNAUTHENTICATED');
        }
      }
    };

    restoreSession();

    return () => {
      isMounted = false;
    };
  }, []);

  // Cross-Tab Synchronization
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const handleStorage = (e: StorageEvent) => {
      // By standard, storage events only fire for OTHER tabs.
      // But we robustly check the key and state.
      if (e.key === 'auth:tokens') {
        // If newValue is null, tokens were cleared -> LOGOUT
        if (!e.newValue) {
          if (fsm.current.state !== 'UNAUTHENTICATED') {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => {
              if (fsm.current.state !== 'UNAUTHENTICATED') {
                authEventBus.dispatch(AUTH_EVENTS.LOGOUT);
              }
            }, 50);
          }
        }
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      clearTimeout(timeoutId);
    };
  }, []);

  // Throttle floor for the tab-focus refresh below. The 5-minute interval and the
  // boot restore are NOT throttled — only the visibilitychange path, which otherwise
  // fires a full /users/me (4-level nested include) on every single alt-tab.
  const lastRefreshAt = useRef(0);

  const refreshUser = useCallback(async () => {
    lastRefreshAt.current = Date.now();
    try {
      const res = await api.get('/api/v1/users/me');
      const userData = (res.data as any)?.data ?? res.data;
      const perms = userData?.permissions || {};
      const roles = userData?.roles || [];
      setUser(userData as User);
      permissionService.current.setManifest(perms, roles);
    } catch {
      // Silently fail — user will see stale data until next refresh
    }
  }, []);

  // Permission Synchronization — refresh on tab focus and every 5 minutes
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && fsm.current.state === 'AUTHENTICATED') {
        if (Date.now() - lastRefreshAt.current < 60_000) return;
        refreshUser();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshUser]);

  useEffect(() => {
    if (status !== 'AUTHENTICATED') return;
    const id = setInterval(refreshUser, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [status, refreshUser]);

  // A 403 means the server's permissions differ from ours (a role changed): refetch now, so gates
  // follow the server on the next interaction. Throttled so a burst of 403s costs one /users/me.
  useEffect(() => {
    const onStale = () => {
      if (fsm.current.state !== 'AUTHENTICATED') return;
      if (Date.now() - lastRefreshAt.current < 10_000) return;
      refreshUser();
    };
    window.addEventListener('hpx:permissions-stale', onStale);
    return () => window.removeEventListener('hpx:permissions-stale', onStale);
  }, [refreshUser]);

  // Public API
  const login = useCallback(async (email: string, password: string) => {
    try {
      Sentry.addBreadcrumb({ category: 'auth', message: 'Login attempt started', level: 'info' });
      const res = await api.post('/api/v1/auth/login', { email, password });

      Sentry.addBreadcrumb({ category: 'auth', message: 'Login API success', level: 'info', data: { status: res.status } });

      // Extract from standardized response format: { success, data: { accessToken, refreshToken, user, sessionId, permissions } }
      const accessToken = res.data?.data?.accessToken;
      const refreshToken = res.data?.data?.refreshToken;
      const user = res.data?.data?.user;
      const sessionId = res.data?.data?.sessionId;
      const permissions = res.data?.data?.permissions;

      if (!accessToken) {
        throw new Error('Login failed: No token received.');
      }

      Sentry.addBreadcrumb({ category: 'auth', message: 'Token saved to tokenStorage', level: 'info' });
      tokenStorage.set({
        accessToken,
        refreshToken,
        sessionId: res.data?.data?.sessionId,
        userId: user?.id,
      });
      Sentry.addBreadcrumb({ category: 'auth', message: 'Token saved to tokenStorage', level: 'info' });
      if (isStorageDegraded()) {
        toast.warning("Session can’t be saved on this device — you’ll be signed out when this tab closes.");
      }

      // Identity changed — drop any department context left by the PREVIOUS
      // account. If it leaks into X-Department-Id, every department-scoped
      // request 403s against the new tenant ("Insufficient permissions.").
      localStorage.removeItem('hpx:active-department');
      localStorage.removeItem('activeDepartmentId');

      if (user) {
        setUser(user);
        // Use permissions from response data or fallback to user object
        const perms = permissions || (user as any).permissions || {};
        const roles = user.roles || [];
        permissionService.current.setManifest(perms, roles);
      }

      if (fsm.current.state !== 'AUTHENTICATED') {
        fsm.current.transition('AUTHENTICATED');
      }

      Sentry.addBreadcrumb({ category: 'auth', message: 'State updated, preparing to redirect', level: 'info' });
      // Hard reload to bootstrap DepartmentContext with auth state
      window.location.href = '/overview';
    } catch (error: any) {
      Sentry.captureException(error);
      // Extract real error message from backend response
      let message = 'Login failed. Please try again.';
      if (error?.response?.data?.error?.message) {
        message = error.response.data.error.message;
      } else if (error?.response?.data?.message) {
        message = error.response.data.message;
      } else if (error?.message) {
        message = error.message;
      }

      throw new Error(message);
    }
  }, []);

  const clearLocalAuthState = useCallback(() => {
    tokenStorage.clear();
    localStorage.removeItem('hpx:active-department');
    localStorage.removeItem('activeDepartmentId');
    clearStageFilter(); // fresh session starts the Sales Dashboard on "New"
    permissionService.current.clear();
    authEventBus.dispatch(AUTH_EVENTS.LOGOUT);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/v1/auth/logout');
    } catch (e) {
      // Ignore transport errors on logout
    } finally {
      clearLocalAuthState();
    }
  }, [clearLocalAuthState]);

  // Deliberately NOT swallowing errors (unlike logout): this makes a claim about
  // OTHER devices, so a failed call must leave the user signed in and report it.
  const logoutAll = useCallback(async () => {
    await api.post('/api/v1/auth/logout-all');
    clearLocalAuthState();
  }, [clearLocalAuthState]);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    user,
    permissions: permissionService.current,
    login,
    logout,
    logoutAll,
    refreshUser,
  }), [status, user, login, logout, logoutAll, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
