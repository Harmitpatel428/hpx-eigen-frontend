import { describe, it, expect, afterEach } from 'vitest';
import MockAdapter from 'axios-mock-adapter';
import { api, PERMISSIONS_STALE_EVENT } from './http';

/** A 403 means the server's view of the caller's permissions differs from the UI's: tell the app. */
describe('authed client: 403 → permissions-stale event', () => {
  let mock: MockAdapter | undefined;
  afterEach(() => mock?.restore());

  it('dispatches the event on a 403 (and not on a 404)', async () => {
    mock = new MockAdapter(api);
    mock.onGet('/forbidden').reply(403, {}).onGet('/missing').reply(404, {});
    let fired = 0;
    const onStale = () => { fired++; };
    window.addEventListener(PERMISSIONS_STALE_EVENT, onStale);
    await api.get('/forbidden').catch(() => {});
    await api.get('/missing').catch(() => {});
    window.removeEventListener(PERMISSIONS_STALE_EVENT, onStale);
    expect(fired).toBe(1);
  });
});
