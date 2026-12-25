import { tokenStorage } from '../auth/storage/tokenStorage';
import { api } from './http';

const once = (url: string, init?: RequestInit) => {
  const token = tokenStorage.get()?.accessToken;
  return fetch(url, { ...init, headers: token ? { Authorization: `Bearer ${token}` } : {} });
};

/**
 * fetch() with the person's session, for files that must not go through axios. An access token lives 7 days, a kept
 * session 30: so a 401 gets a second try after a request of `api`, which refreshes the token on its way, or signs
 * the person out when the session itself is over. When it can do neither for now, this fails like a lost connection.
 */
export async function sessionFetch(url: string, init?: RequestInit): Promise<Response> {
  const first = await once(url, init);
  if (first.status !== 401 || !tokenStorage.get()?.refreshToken) return first;
  return api.get('/api/v1/auth/me/departments').then(() => once(url, init), (error) => {
    if (tokenStorage.get()) throw error;
    return first;
  });
}
