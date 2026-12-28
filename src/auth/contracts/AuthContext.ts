import type { PermissionService } from './PermissionService';
import type { Firm } from '../session';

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
  /** The firm this person works in, as its clients and colleagues see it. */
  firm?: Firm;
  isImpersonated?: boolean;
  impersonatedByUserId?: string | null;
}

export interface AuthContextValue {
  /** Current state of the finite state machine (FSM) */
  status: AuthState;

  /** Authenticated user details, if available */
  user: User | null;

  /** Who a page behind sign-in waits for: "anyone", the person whose session ended here, or nobody after they signed out themselves. */
  waitsFor?: string;

  /** Evaluates authorization logic synchronously */
  permissions: PermissionService;

  /** This device forgets the person at once. The server is told in the background, and a notice says when it has ended the session. */
  logout: () => Promise<void>;

  /**
   * Invalidates EVERY session of the user (this device included). Unlike
   * `logout`, it waits for the server: on failure local state is left intact
   * and the error is rethrown. On success local state is torn down and the
   * LOGOUT event dispatched (the FSM redirect). No requests may follow success.
   */
  logoutAll: () => Promise<void>;

  /** Tries again to open the session after RESTORE_ERROR: nothing answered at the start. */
  restore: () => void;

  /** Re-fetches user profile from /users/me and updates state */
  refreshUser: () => Promise<void>;
}
