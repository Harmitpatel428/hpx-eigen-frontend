import { beforeEach, expect, it, vi } from 'vitest';

const icons = () => [...document.head.querySelectorAll('link[rel="icon"]')].map((link) => decodeURIComponent(link.getAttribute('href')!));

beforeEach(() => {
  vi.resetModules(); // the module remembers the page's own icons when it loads
  document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" href="/favicon-32.png">';
});

it('gives the tab the firm’s initials in its colour, and the page’s own icons back when no firm is known', async () => {
  const { tabIcon } = await import('./tab');
  tabIcon({ name: 'V4UB Solutions', color: '#7A1F3D' });
  expect(icons()).toHaveLength(1);
  expect(icons()[0]).toMatch(/^data:image\/svg\+xml.*#7A1F3D.*>VS</);
  tabIcon({ name: 'Saral <b>', color: 'red" onload="x' }); // a colour or a name can never write markup
  expect(icons()[0]).toMatch(/#1F4E5F.*>SB</);
  expect(icons()[0]).not.toMatch(/onload|<b>/);
  tabIcon(null);
  expect(icons()).toEqual(['/favicon.svg', '/favicon-32.png']);
});

it('uses a square logo, and keeps the initials for a wide one that nobody could read at 16 pixels', async () => {
  const loads: { onload?: () => void; src?: string; naturalWidth: number; naturalHeight: number }[] = [];
  vi.stubGlobal('Image', function () { const image = { naturalWidth: 0, naturalHeight: 0 }; loads.push(image); return image; });
  const { tabIcon } = await import('./tab');
  tabIcon({ name: 'V4UB Solutions', logoUrl: '/api/v1/portal/logo/wide' });
  Object.assign(loads[0], { naturalWidth: 400, naturalHeight: 100 }).onload!();
  expect(icons()[0]).toMatch(/>VS</);
  tabIcon({ name: 'V4UB Solutions', logoUrl: '/api/v1/portal/logo/square' });
  Object.assign(loads[1], { naturalWidth: 256, naturalHeight: 250 }).onload!();
  expect(icons()).toEqual([expect.stringMatching(/\/api\/v1\/portal\/logo\/square$/)]);
  // A logo that arrives after the firm changed is ignored.
  tabIcon({ name: 'Saral Filings' });
  Object.assign(loads[0], { naturalWidth: 100, naturalHeight: 100 }).onload!();
  expect(icons()[0]).toMatch(/>SF</);
  vi.unstubAllGlobals();
});
