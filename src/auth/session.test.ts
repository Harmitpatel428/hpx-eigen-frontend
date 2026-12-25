import { beforeEach, expect, it, vi } from 'vitest';
import { enter, keepSession, knownDevices, rememberDevice } from './session';
import { tokenStorage } from './storage/tokenStorage';

beforeEach(() => { localStorage.clear(); tokenStorage.clear(); });
const session = { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u' } };

it('keeps one proof for each person on this device, the newest, and survives signing out', () => {
  rememberDevice('asha', 'old');
  rememberDevice('ravi', 'his');
  keepSession({ ...session, user: { id: 'asha' }, device: 'new' });
  tokenStorage.clear();
  expect(knownDevices().sort()).toEqual(['his', 'new']);
});

it('leaves a proof alone when the server sends none', () => {
  rememberDevice('u', 'known');
  keepSession(session);
  rememberDevice(undefined, undefined);
  expect(knownDevices()).toEqual(['known']);
});

it('forgets the person who has not been here longest after twenty', () => {
  for (let i = 0; i < 25; i++) rememberDevice(`person-${i}`, `proof-${i}`);
  rememberDevice('person-6', 'again');
  expect(knownDevices()).toHaveLength(20);
  expect(knownDevices()).toContain('again');
  expect(knownDevices()).not.toContain('proof-4');
  rememberDevice('new-one', 'x');
  expect(knownDevices()).not.toContain('proof-5');
  expect(knownDevices()).toContain('again');
});

it('leaves nothing typed behind for whoever presses the Back button later', () => {
  const location = { assign: vi.fn(), reload: vi.fn() };
  vi.stubGlobal('location', location);
  const page = (name: string, persisted: boolean) => window.dispatchEvent(Object.assign(new Event(name), { persisted }));
  document.body.innerHTML = '<input type="password" value="Rain-over-Pune-7">';
  void enter('/leads');
  expect(location.assign).toHaveBeenCalledWith('/leads');
  page('pageshow', false); // the first load of this page may only finish now
  expect(location.reload).not.toHaveBeenCalled();
  page('pagehide', true);
  expect(document.body.childElementCount).toBe(0);
  page('pageshow', true);
  expect(location.reload).toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it.each(['nonsense{', 'null', '5', '[]'])('is not disturbed by a broken entry: %s', (broken) => {
  localStorage.setItem('hpx:devices', broken);
  expect(knownDevices()).toEqual([]);
  rememberDevice('u', 'known');
  expect(knownDevices()).toEqual(['known']);
});

it('says why when the browser cannot keep a session, instead of showing the sign-in page again', async () => {
  vi.resetModules();
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  const { keepSession: keep } = await import('./session');
  expect(() => keep(session)).toThrow('Allow cookies');
  blocked.mockRestore();
});
