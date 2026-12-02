import type { PermissionService } from './PermissionService';

export type AuthState =
  | 'UNINITIALIZED'
  | 'RESTORING'
  | 'AUTHENTICATED'
  | 'REFRESHING'
  | 'UNAUTHENTICATED'
  | 'AUTH_ERROR'
  | 'NETWORK_ERROR'
  | 'RESTORE_ERROR';

export interface User {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  phone?: string;
  avatarUrl?: string;
  roles?: string[];
  department?: { id: string; name: string } | null;
  team?: { id: string; name: string } | null;
  permissionsVersion?: number;
  isImpersonated?: boolean;
  impersonatedByUserId?: string | null;
}

export interface AuthContextValue {
  /** Current state of the finite state machine (FSM) */
  status: AuthState;

  /** Authenticated user details, if available */
  user: User | null;

  /** Evaluates authorization logic synchronously */
  permissions: PermissionService;

  /** Initiates the login flow */
  login: (email: string, password: string) => Promise<void>;

  /** Initiates the strict logout flow */
  logout: () => Promise<void>;

  /**
   * Invalidates EVERY session of the user (this device included). Unlike
   * `logout`, errors are NOT swallowed: on failure local state is left intact
   * and the error is rethrown. On success local state is torn down and the
   * LOGOUT event dispatched (the FSM redirect). No requests may follow success.
   */
  logoutAll: () => Promise<void>;

  /** Re-fetches user profile from /users/me and updates state */
  refreshUser: () => Promise<void>;
}
