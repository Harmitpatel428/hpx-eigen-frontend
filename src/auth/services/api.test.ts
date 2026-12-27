import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import MockAdapter from 'axios-mock-adapter';
import { api } from './api';
import { tokenStorage } from '../storage/tokenStorage';
import { authEventBus, AUTH_EVENTS } from '../events/authEvents';
import { report } from '../../services/reports';

vi.mock('../../services/reports', () => ({ report: vi.fn() }));

describe('Auth API Service', () => {
  let mock: MockAdapter;

  beforeEach(() => {
    mock = new MockAdapter(api);
    tokenStorage.clear();
  });

  afterEach(() => {
    mock.restore();
    vi.restoreAllMocks();
  });

  it('adds Authorization and x-tenant-id headers if available', async () => {
    tokenStorage.set({ accessToken: 'test-access', refreshToken: 'test-refresh', sessionId: 's1', userId: 'u1' });
    tokenStorage.setTenantId('tenant-123');

    mock.onGet('/test').reply(200, { ok: true });

    const response = await api.get('/test');
    
    expect(response.config.headers.get('Authorization')).toBe('Bearer test-access');
    expect(response.config.headers.get('x-tenant-id')).toBe('tenant-123');
    expect(response.config.headers.has('X-Correlation-ID')).toBe(true);
  });

  it('triggers exactly one refresh request for concurrent 401s', async () => {
    // Ensure we have a refresh token
    tokenStorage.set({ accessToken: 'old-access', refreshToken: 'valid-refresh', sessionId: 's1', userId: 'u1' });

    // Mock original request to fail with 401
    mock.onGet('/resource1').replyOnce(401);
    mock.onGet('/resource2').replyOnce(401);
    
    // Once retried with new token, succeed
    mock.onGet('/resource1').reply(200, { data: 'r1' });
    mock.onGet('/resource2').reply(200, { data: 'r2' });

    // The refresh endpoint needs to be mocked on the GLOBAL axios since our interceptor uses standard axios.post to bypass interceptors
    // We'll mock the global axios to intercept the refresh call.
    // Wait, axios-mock-adapter normally intercepts the instance. 
    // We need to mock the global one or ensure the URL matches exactly.
    // Let's use vi.mock for axios, or we can use another mock instance.
    // A simpler way: The interceptor uses `axios.post`. We can mock it directly.
    const axios = await import('axios');
    const postSpy = vi.spyOn(axios.default, 'post').mockResolvedValue({
      data: { accessToken: 'new-access', refreshToken: 'new-refresh' }
    });

    const eventSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.REFRESH_SUCCESS, eventSpy);

    // Fire two requests concurrently
    const p1 = api.get('/resource1');
    const p2 = api.get('/resource2');

    const [res1, res2] = await Promise.all([p1, p2]);

    expect(res1.data.data).toBe('r1');
    expect(res2.data.data).toBe('r2');
    
    // Assert exactly ONE refresh call was made
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith(expect.stringContaining('/api/v1/auth/refresh'), { refreshToken: 'valid-refresh' }, { timeout: 15_000 });
    
    // Assert event was fired
    expect(eventSpy).toHaveBeenCalledTimes(1);
    
    // Assert tokens were updated
    expect(tokenStorage.get()?.accessToken).toBe('new-access');
    
    // Also assert that the retried requests had the NEW token
    expect(res1.config.headers.get('Authorization')).toBe('Bearer new-access');
    expect(res2.config.headers.get('Authorization')).toBe('Bearer new-access');
  });
  
  const session = { accessToken: 'old', refreshToken: 'r', sessionId: 's1', userId: 'u1' };

  it.each(['SESSION_EXPIRED', 'SESSION_REVOKED'])('signs out at once when the server says %s: nothing to renew, nothing to report', async (code) => {
    tokenStorage.set(session);
    mock.onGet('/resource').replyOnce(401, { code });
    const axios = await import('axios');
    const renew = vi.spyOn(axios.default, 'post');
    const left = vi.fn();
    const stop = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, left);
    vi.mocked(report).mockClear();
    await expect(api.get('/resource')).rejects.toThrow('Session expired');
    stop();
    expect(renew).not.toHaveBeenCalled();
    expect(left).toHaveBeenCalledTimes(1);
    expect(tokenStorage.get()).toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it.each([['the server restarts', { response: { status: 503 } }], ['the office has used up its tries', { response: { status: 429 } }], ['the line is down', new Error('Network Error')]])('keeps the person signed in when a renewal fails because %s, and tries again with the next request', async (_, problem) => {
    tokenStorage.set(session);
    mock.onGet('/resource').replyOnce(401, { code: 'AUTHENTICATION_FAILED' });
    mock.onGet('/next').replyOnce(401, { code: 'AUTHENTICATION_FAILED' });
    mock.onGet('/next').replyOnce(200, 'fine');
    const axios = await import('axios');
    vi.spyOn(axios.default, 'post').mockRejectedValueOnce(problem).mockResolvedValueOnce({ data: { accessToken: 'new' } });
    const events: string[] = [];
    const stops = [AUTH_EVENTS.LOGOUT, AUTH_EVENTS.REFRESH_FAILED].map((event) => authEventBus.subscribe(event, () => events.push(event)));
    await expect(api.get('/resource')).rejects.toThrow();
    expect(events).toEqual([AUTH_EVENTS.REFRESH_FAILED]);
    expect(tokenStorage.get()).toEqual(session);
    expect((await api.get('/next')).data).toBe('fine');
    expect(tokenStorage.get()).toEqual({ ...session, accessToken: 'new' });
    stops.forEach((stop) => stop());
  });

  it.each([
    ['nobody', null, { data: { accessToken: 'new' } }], ['nobody', null, { response: { status: 401 } }],
    ['the next person', { ...session, sessionId: 's2', accessToken: 'hers' }, { data: { accessToken: 'new' } }], ['the next person', { ...session, sessionId: 's2', accessToken: 'hers' }, { response: { status: 401 } }],
  ])('a renewal that ends after the sign-out changes nothing for %s', async (_, next, answer) => {
    tokenStorage.set(session);
    mock.onGet('/resource').reply(401, { code: 'AUTHENTICATION_FAILED' });
    const axios = await import('axios'), left = vi.fn(), stop = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, left);
    vi.mocked(report).mockClear();
    vi.spyOn(axios.default, 'post').mockImplementation(async () => {
      tokenStorage.clear(); // signed out while the renewal was on its way
      if (next) tokenStorage.set(next);
      if ('response' in answer) throw answer;
      return answer;
    });
    await expect(api.get('/resource')).rejects.toThrow();
    stop();
    expect(tokenStorage.get()).toEqual(next);
    expect(left).not.toHaveBeenCalled();
    expect(mock.history.get).toHaveLength(1);
    expect(report).not.toHaveBeenCalled();
  });

  it.each([['nobody', null], ['the next person', { ...session, sessionId: 's2', accessToken: 'hers' }]])('the answer to a request from before the sign-out changes nothing for %s', async (_, next) => {
    tokenStorage.set(session);
    mock.onGet('/resource').reply(() => {
      tokenStorage.clear(); // signed out while the request was on its way
      if (next) tokenStorage.set(next);
      return [401, { code: 'SESSION_REVOKED' }];
    });
    const axios = await import('axios'), left = vi.fn(), stop = authEventBus.subscribe(AUTH_EVENTS.LOGOUT, left), renew = vi.spyOn(axios.default, 'post');
    await expect(api.get('/resource')).rejects.toThrow();
    stop();
    expect(tokenStorage.get()).toEqual(next);
    expect(left).not.toHaveBeenCalled();
    expect(renew).not.toHaveBeenCalled();
  });

  it('clears storage and dispatches logout on refresh failure', async () => {
    tokenStorage.set({ accessToken: 'old-access', refreshToken: 'bad-refresh', sessionId: 's1', userId: 'u1' });

    mock.onGet('/resource').replyOnce(401);

    const axios = await import('axios');
    const postSpy = vi.spyOn(axios.default, 'post').mockRejectedValue({
      response: { status: 401 }
    });

    const logoutSpy = vi.fn();
    authEventBus.subscribe(AUTH_EVENTS.LOGOUT, logoutSpy);

    await expect(api.get('/resource')).rejects.toThrow('Session expired');

    // Storage should be cleared
    expect(tokenStorage.get()).toBeNull();
    
    // LOGOUT event should be dispatched
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });
});
