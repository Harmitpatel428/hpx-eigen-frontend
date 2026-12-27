/** The empty frame in index.html that a signed-in person sees until the CRM is there. */
import { beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (file: string) => readFileSync(resolve(__dirname, file), 'utf8');
const page = read('../index.html'), script = page.match(/<script>([\s\S]*?)<\/script>/)![1];
const frame = page.match(/<div id="opening"[\s\S]*?<\/main><\/div><\/div>/)?.[0] ?? '';
const root = document.documentElement;

/** Runs the start page's own script at an address. */
const open = (path: string) => { window.history.replaceState(null, '', path); new Function(script)(); return root.hasAttribute('data-opening'); };
beforeEach(() => { localStorage.clear(); root.removeAttribute('data-opening'); });

it('is for people who are signed in, inside the CRM', () => {
  expect(open('/leads')).toBe(false);
  localStorage.setItem('auth:tokens', '{}');
  for (const path of ['/', '/overview', '/leads', '/settings', '/documentation', '/portal-preview-list']) { root.removeAttribute('data-opening'); expect([path, open(path)]).toEqual([path, true]); }
});

it('never stands before a page that looks different: every public address of the app, and the staff preview', () => {
  localStorage.setItem('auth:tokens', '{}');
  const outside = [...read('App.tsx').matchAll(/<Route path="(\/[^"*]+)"/g)].map(([, path]) => path.replace(/:\w+/g, 'x'));
  expect(outside).toContain('/login');
  for (const path of [...outside, '/portal-preview/V4UB-7K3M-92QD']) { root.removeAttribute('data-opening'); expect([path, open(path)]).toEqual([path, false]); }
});

it('goes as soon as the app draws anything, and never shows in a browser that cannot tell', () => {
  // Shown by one rule only. An old browser drops the whole rule because of :has, so it shows no frame instead of one that stays.
  expect(page).toMatch(/#opening\s*\{\s*display:\s*none/);
  expect(page).toContain('[data-opening] #root:not(:has(> :not(section, .app-opening))) ~ #opening { display: flex; }');
  expect(page.match(/#opening\s*\{[^}]*display:\s*flex/g)).toHaveLength(1);
  expect(page.indexOf('id="root"')).toBeLessThan(page.indexOf('id="opening"'));
  expect(read('App.tsx')).toContain('className="app-opening"');
});

it('has the logo in its place, says nothing to a screen reader, and wears the colours of the app', () => {
  expect(frame).toContain('aria-hidden="true"');
  expect(frame).toMatch(/<img src="\/brand\/hpx-mark\.png"[^>]*>HPX EIGEN CRM/);
  const css = read('index.css'), [light, dark] = css.split(/\[data-theme=['"]dark['"]\]\s*\{/);
  const [ours, oursDark] = [/#opening \{[^}]*--b/, /\[data-theme=dark\] #opening \{[^}]*--b/].map((start) => page.slice(page.search(start)));
  for (const [mine, token] of [['--b', '--bg-app'], ['--s', '--bg-subtle'], ['--m', '--bg-muted'], ['--t', '--text-primary'], ['--l', '--border-medium']]) {
    for (const [from, theirs] of [[ours, light], [oursDark, dark]]) expect([mine, from.match(new RegExp(`${mine}:\\s*([^;}]+)`))![1].toLowerCase()]).toEqual([mine, theirs.match(new RegExp(`${token}:\\s*([^;]+);`))![1].trim().toLowerCase()]);
  }
});
