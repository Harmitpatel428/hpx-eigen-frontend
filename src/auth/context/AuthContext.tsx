import React, { createContext, useContext, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { AuthContextValue, AuthState, User } from '../contracts/AuthContext';
import { AuthMachine } from '../machine/authMachine';
import { authEventBus, AUTH_EVENTS } from '../events/authEvents';
import { tokenStorage } from '../storage/tokenStorage';
import { rememberFirm } from '../session';
import { endSession } from '../endSession';
import { NetworkError, RateLimitError, ServerError } from '../errors';
import { begin } from '../../connection/jobs';
import { api } from '../services/api';
import { PermissionServiceImpl } from '../services/PermissionServiceImpl';
import { clearStageFilter } from '../../utils/salesDashboardPrefs';
import { toast } from '../../components/notifications/notify';

const NO_SESSION = /^\/(login|signup|welcome|verify-email|accept-invite|forgot-password|reset-password|mandate\/upload)(\/|$)/;

/** The session on this device. An answer that comes after it has changed belongs to someone who has left. */
const sessionNow = () => tokenStorage.get()?.sessionId;

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const fsm = useRef(new AuthMachine());
  const permissionService = useRef(new PermissionServiceImpl());
  const [status, setStatus] = useState<AuthState>(fsm.current.state);
  const [user, setUser] = useState<User | null>(null);
  const [waitsFor, setWaitsFor] = useState<string | undefined>('anyone');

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

    const refreshed = () => {
      if (fsm.current.state === 'REFRESHING') {
        fsm.current.transition('AUTHENTICATED');
      }
    };
    const unsubRefreshSuccess = authEventBus.subscribe(AUTH_EVENTS.REFRESH_SUCCESS, refreshed);
    const unsubRefreshFailed = authEventBus.subscribe(AUTH_EVENTS.REFRESH_FAILED, refreshed); // LOGOUT follows if the session is over

    const unsubLogout = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, () => {
      toast.dismiss(); // they can name clients
      setUser(null);
      if (fsm.current.state !== 'UNAUTHENTICATED') {
        fsm.current.transition('UNAUTHENTICATED');
      }
    });

    return () => {
      unsubRefreshStart();
      unsubRefreshSuccess();
      unsubRefreshFailed();
      unsubLogout();
    };
  }, []);

  // Session Restoration
  const mounted = useRef(false);
  const restore = useCallback(async () => {
    if (fsm.current.state !== 'UNINITIALIZED' && fsm.current.state !== 'RESTORE_ERROR') return;

    // Pages without a session, or where a new one starts, never pick up an old one: a refresh of the
    // old session that fails would clear the new one.
    if (NO_SESSION.test(window.location.pathname)) {
      fsm.current.transition('UNAUTHENTICATED');
      return;
    }

    const tokens = tokenStorage.get();
    if (!tokens) {
      fsm.current.transition('UNAUTHENTICATED');
      return;
    }

    setWaitsFor(tokens.userId);
    const ended = begin(true);
    try {
      fsm.current.transition('RESTORING');
      const res = await api.get('/api/v1/users/me');
      if (mounted.current && sessionNow() === tokens.sessionId) {
        // Unwrap { success, data: { id, email, name, permissions, roles, ... } }
        const userData = (res.data as any)?.data ?? res.data;
        const perms = userData?.permissions || {};
        const roles = userData?.roles || [];

        setUser(userData as User);
        rememberFirm(userData?.firm);
        permissionService.current.setManifest(perms, roles);

        fsm.current.transition('AUTHENTICATED');
      }
    } catch (error) {
      // A session that is over was closed by services/http already, and this page is on its way to sign-in.
      if (mounted.current && (fsm.current.state as AuthState) === 'RESTORING') {
        fsm.current.transition('RESTORE_ERROR');
        // Nobody said that the session is over: the person is still signed in, and may try again.
        if (!(error instanceof NetworkError || error instanceof ServerError || error instanceof RateLimitError)) fsm.current.transition('UNAUTHENTICATED');
      }
    } finally { ended(); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void restore();
    const back = () => { if (fsm.current.state === 'RESTORE_ERROR') void restore(); };
    window.addEventListener('online', back);
    return () => { mounted.current = false; window.removeEventListener('online', back); };
  }, [restore]);

  // Cross-Tab Synchronization
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const handleStorage = (e: StorageEvent) => {
      // By standard, storage events only fire for OTHER tabs.
      // But we robustly check the key and state.
      if (e.key === 'auth:tokens') {
        // Tokens were cleared, or someone else signed in -> LOGOUT
        if (!e.newValue || (e.oldValue && JSON.parse(e.newValue).userId !== JSON.parse(e.oldValue).userId)) {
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

  // Back can show a page as the browser kept it: with clients on it, although the person has signed out since.
  useEffect(() => {
    let left: string | undefined;
    const leave = () => { left = sessionNow(); };
    const back = ({ persisted }: PageTransitionEvent) => {
      if (!persisted || sessionNow() === left) return;
      document.body.replaceChildren();
      window.location.reload();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    return () => { window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', back); };
  }, []);

  // Throttle floor for the tab-focus refresh below. The 5-minute interval and the
  // boot restore are NOT throttled — only the visibilitychange path, which otherwise
  // fires a full /users/me (4-level nested include) on every single alt-tab.
  const lastRefreshAt = useRef(0);

  const refreshUser = useCallback(async () => {
    lastRefreshAt.current = Date.now();
    const session = sessionNow();
    try {
      const res = await api.get('/api/v1/users/me');
      if (sessionNow() !== session) return;
      const userData = (res.data as any)?.data ?? res.data;
      const perms = userData?.permissions || {};
      const roles = userData?.roles || [];
      setUser(userData as User);
      rememberFirm(userData?.firm);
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

  const clearLocalAuthState = useCallback(() => {
    tokenStorage.clear();
    localStorage.removeItem('hpx:active-department');
    localStorage.removeItem('activeDepartmentId');
    clearStageFilter(); // fresh session starts the Sales Dashboard on "New"
    permissionService.current.clear();
    setWaitsFor(undefined);
    authEventBus.dispatch(AUTH_EVENTS.LOGOUT);
  }, []);

  const logout = useCallback(async () => {
    const tokens = tokenStorage.get();
    clearLocalAuthState();
    if (tokens) void endSession(tokens); // the screen is empty before the server has answered
  }, [clearLocalAuthState]);

  // Unlike logout, this waits for the server: it makes a claim about OTHER devices,
  // so a failed call must leave the user signed in and report it.
  const logoutAll = useCallback(async () => {
    await api.post('/api/v1/auth/logout-all');
    clearLocalAuthState();
  }, [clearLocalAuthState]);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    user,
    waitsFor,
    permissions: permissionService.current,
    logout,
    logoutAll,
    restore,
    refreshUser,
  }), [status, user, waitsFor, logout, logoutAll, restore, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
