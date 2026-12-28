import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { report } from './reports';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../auth/events/authEvents';
import { begin } from '../connection/jobs';
import { AuthenticationError, RateLimitError, ServerError, NetworkError } from '../auth/errors';

/**
 * Unified API client factory — the ONLY `axios.create` in `src/`.
 *
 * There is exactly ONE authed instance (`api`) app-wide, so its single-flight
 * refresh state below is genuinely one lock. `publicApi` is a bare client for
 * token-authenticated public endpoints: no auth headers, no refresh, so a stray
 * public 401 never bounces a visitor to /login.
 */
export const API_BASE_URL = import.meta.env.VITE_API_URL ?? '';

/** Fired on any 403: the server's view of the caller's permissions differs from the UI's (e.g. a role
 *  changed). AuthContext refetches /users/me so gates follow the server; the server stays authoritative. */
export const PERMISSIONS_STALE_EVENT = 'hpx:permissions-stale';

// The server may take 30 s over a save: giving up sooner calls a save failed while it is still saving.
const READ_LIMIT = 15_000;
const SAVE_LIMIT = 35_000;

// Fail fast in dev/test if the API base URL is missing — a silent '' there means
// requests hit the vitest/dev origin and fail confusingly. In prod we must NOT
// throw: vercel.json rewrites /api/* same-origin, so '' is correct and a boot
// throw would white-screen the SPA. (Deliberate ruling — keep exactly.)
if (!API_BASE_URL && (import.meta.env.DEV || import.meta.env.MODE === 'test')) {
  throw new Error('VITE_API_URL is not set. Define it in your .env (dev) / .env.test (test).');
}
if (!API_BASE_URL && import.meta.env.MODE === 'production') {
  console.error('VITE_API_URL is empty; relying on same-origin /api/* rewrite (vercel.json).');
}

// --- Single-flight refresh state (module scope; owned by the one authed instance) ---
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token as string);
  });
  failedQueue = [];
};

/** `_session`: the one it was sent in. */
type Sent = InternalAxiosRequestConfig & { _retry?: boolean; _session?: string; /** Tells connection/watch that this save has ended. */ _ended?: () => void };

function createApiClient(withAuth: boolean): AxiosInstance {
  const instance = axios.create({
    baseURL: API_BASE_URL,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    timeout: READ_LIMIT,
  });

  // --- Request interceptor ---
  instance.interceptors.request.use(
    (config: Sent) => {
      if (!config.headers.has('X-Correlation-ID')) {
        const correlationId =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `cid-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        config.headers.set('X-Correlation-ID', correlationId);
      }

      // A limit a request asked for itself stays.
      if (config.timeout === READ_LIMIT && config.method !== 'get') config.timeout = SAVE_LIMIT;

      // /auth/login and /auth/refresh are public endpoints — a stale Bearer/tenant/
      // department header there is meaningless and only bloats the CORS preflight.
      const isAuthEndpoint =
        !!config.url && (config.url.includes('/auth/login') || config.url.includes('/auth/refresh'));

      if (withAuth && !isAuthEndpoint) {
        // Work with a limit of its own has a bar of its own.
        if (config.timeout === SAVE_LIMIT) config._ended = begin();
        const tokens = tokenStorage.get();
        config._session = tokens?.sessionId;
        if (tokens?.accessToken) {
          config.headers.set('Authorization', `Bearer ${tokens.accessToken}`);
        }
        const tenantId = tokenStorage.getTenantId();
        if (tenantId) {
          // Client-side scoping/observability only — backend is JWT-authoritative
          // for tenant, so this header is never a trust anchor.
          config.headers.set('x-tenant-id', tenantId);
        }
        const activeDepartment = localStorage.getItem('hpx:active-department');
        if (activeDepartment) {
          config.headers.set('X-Department-Id', activeDepartment);
        }
      }

      return config;
    },
    (error) => Promise.reject(error)
  );

  // --- Response interceptor: single-flight refresh (authed instance only) ---
  if (withAuth) {
    instance.interceptors.response.use(
      (response) => { (response.config as Sent)._ended?.(); return response; },
      async (error: AxiosError) => {
        const originalRequest = error.config as Sent;
        originalRequest?._ended?.();

        // Network errors (offline, DNS, timeout) have no response.
        if (!error.response) {
          // A limit that ran out does not say whose side was slow, so those words name neither.
          return Promise.reject(error.code === 'ECONNABORTED' ? new NetworkError('This is taking too long. Please try again.', 'TIMEOUT') : new NetworkError());
        }

        const status = error.response.status;
        if (status === 403 && typeof window !== 'undefined') window.dispatchEvent(new Event(PERMISSIONS_STALE_EVENT));

        // Sentry: 401s that are about to be refreshed are handled noise — skip
        // them. Capture everything else (403/404/5xx/etc).
        if (status !== 401) {
          report(error, { 'api.url': error.config?.url || 'unknown', 'api.status': status }); // never the payload: it holds passwords and clients' details
        }

        if (status >= 500) {
          return Promise.reject(new ServerError(undefined, status.toString()));
        }

        if (status === 401 && originalRequest && !originalRequest._retry) {
          const isAuthEndpoint =
            originalRequest.url?.includes('/auth/login') ||
            originalRequest.url?.includes('/auth/refresh');

          // Never refresh on the auth endpoints themselves.
          if (isAuthEndpoint) {
            return Promise.reject(new AuthenticationError('Authentication failed', '401'));
          }

          // Signed out since then, and perhaps the next person is in: their session is not touched.
          const left = () => tokenStorage.get()?.sessionId !== originalRequest._session;
          const signedOut = () => new AuthenticationError('Signed out', '401');
          if (left()) return Promise.reject(signedOut());

          // Concurrent 401s queue behind the single in-flight refresh.
          if (isRefreshing) {
            return new Promise<string>((resolve, reject) => {
              failedQueue.push({ resolve, reject });
            })
              .then((token) => {
                originalRequest.headers.set('Authorization', `Bearer ${token}`);
                return instance(originalRequest);
              })
              .catch((err) => Promise.reject(err));
          }

          originalRequest._retry = true;
          isRefreshing = true;
          authEventBus.dispatch(AUTH_EVENTS.REFRESH_STARTED);

          try {
            const currentTokens = tokenStorage.get();
            // The session itself is over, or there is nothing to renew it with: no need to ask.
            const code = (error.response.data as { code?: string } | undefined)?.code;
            if (code === 'SESSION_EXPIRED' || code === 'SESSION_REVOKED' || !currentTokens?.refreshToken) throw error;

            // Bare axios.post bypasses this instance's interceptors so a 401 on
            // the refresh call itself can't recurse into another refresh.
            // G1 returns FLAT { accessToken } and does NOT rotate the refresh token.
            const res = await axios.post(`${API_BASE_URL}/api/v1/auth/refresh`, {
              refreshToken: currentTokens.refreshToken,
            }, { timeout: READ_LIMIT }); // other requests wait behind this one

            if (left()) throw error;
            const accessToken = res.data.accessToken;
            const refreshToken = res.data.refreshToken ?? currentTokens.refreshToken;
            tokenStorage.set({ ...currentTokens, accessToken, refreshToken });

            authEventBus.dispatch(AUTH_EVENTS.REFRESH_SUCCESS);

            originalRequest.headers.set('Authorization', `Bearer ${accessToken}`);
            processQueue(null, accessToken);
            return instance(originalRequest);
          } catch (err) {
            processQueue(err, null);
            authEventBus.dispatch(AUTH_EVENTS.REFRESH_FAILED, err);
            if (left()) return Promise.reject(signedOut());

            // No answer, or not now: the session is fine. The person stays signed in, and the next request tries again.
            const refused = (err as AxiosError)?.response?.status;
            if (!refused || refused === 429 || refused >= 500) {
              report(err);
              return Promise.reject(refused === 429 ? new RateLimitError('Too many refresh attempts', '429')
                : refused ? new ServerError(undefined, String(refused)) : new NetworkError());
            }

            tokenStorage.clear();
            authEventBus.dispatch(AUTH_EVENTS.LOGOUT);
            return Promise.reject(new AuthenticationError('Session expired', '401'));
          } finally {
            isRefreshing = false;
          }
        }

        return Promise.reject(error);
      }
    );
  }

  return instance;
}

export const api = createApiClient(true);
export const publicApi = createApiClient(false);
