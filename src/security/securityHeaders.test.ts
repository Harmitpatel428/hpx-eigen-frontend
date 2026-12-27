import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

/**
 * Guards the security headers Vercel sends with the app (vercel.json). The SPA document had none:
 * any site could frame it (clickjacking) and there was no CSP. Stage 1 enforces the directives that
 * cannot affect this app's features and ships the full policy as Report-Only for observation.
 */
type Rule = { source: string; headers: Array<{ key: string; value: string }> };
const vercel = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as {
  headers: Rule[]; rewrites: Array<{ source: string; destination: string; has?: unknown }>;
};
const indexHtml = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const portalHtml = readFileSync(resolve(__dirname, '../../portal.html'), 'utf8');

const ruleFor = (path: string) => vercel.headers.find((r) => new RegExp(`^${r.source}$`).test(path) && r.headers.some((h) => h.key === 'X-Frame-Options'));
const appRule = () => ruleFor('/login');
const header = (key: string, rule = appRule()) => rule?.headers.find((h) => h.key === key)?.value ?? '';
const inlineScripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) =>
  `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
const directives = (csp: string): Record<string, string[]> => Object.fromEntries(
  csp.split(';').map((d) => d.trim().split(/\s+/)).filter((a) => a[0]).map(([k, ...v]) => [k, v]),
);

describe('frontend security headers (vercel.json)', () => {
  it('apply to every app route, but not to the /api rewrite (the backend sets its own) and not to the client portal', () => {
    const rule = appRule();
    expect(rule).toBeDefined();
    const re = new RegExp(`^${rule!.source}$`);
    for (const p of ['/', '/login', '/documents/file/abc/preview', '/assets/index-x.js']) expect(re.test(p)).toBe(true);
    for (const p of ['/api/v1/users/me', '/p/v4ub', '/client-portal', '/file', '/portal.html']) expect(re.test(p)).toBe(false);
  });

  it('forbid framing the app: X-Frame-Options DENY and an ENFORCED frame-ancestors none', () => {
    expect(header('X-Frame-Options')).toBe('DENY');
    expect(directives(header('Content-Security-Policy'))['frame-ancestors']).toEqual(["'none'"]);
  });

  it('enforce object-src none and base-uri self', () => {
    const d = directives(header('Content-Security-Policy'));
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
  });

  it('report-only policy: scripts from self plus exactly the hashed inline scripts of index.html', () => {
    const d = directives(header('Content-Security-Policy-Report-Only'));
    const inline = inlineScripts(indexHtml);
    expect(inline.length).toBeGreaterThan(0);
    // Turnstile's script is the one outside script: the public forms load it when a field is touched.
    expect(d['script-src']).toEqual(["'self'", ...inline, 'https://challenges.cloudflare.com']); // editing the inline script must update the hash
    expect(d['script-src']).not.toContain("'unsafe-inline'");
    expect(d['script-src']).not.toContain("'unsafe-eval'");
  });

  it('report-only policy covers what the app actually loads', () => {
    const d = directives(header('Content-Security-Policy-Report-Only'));
    const R2 = 'https://*.r2.cloudflarestorage.com';
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['connect-src']).toEqual(expect.arrayContaining(["'self'", R2]));          // API + presigned uploads
    expect(d['frame-src']).toEqual(expect.arrayContaining(['blob:', R2]));             // document viewer + mandate preview
    expect(d['frame-src']).toContain('https://challenges.cloudflare.com');              // the CAPTCHA draws itself in a frame
    expect(d['img-src']).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:', R2]));
    expect(d['worker-src']).toEqual(expect.arrayContaining(['blob:']));                 // a bundled lib starts a blob: worker
    expect(d['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d['font-src']).toEqual(expect.arrayContaining(['https://fonts.gstatic.com']));
    expect(d['frame-ancestors']).toEqual(["'none'"]);
    expect(d['object-src']).toEqual(["'none'"]);
  });

  it('keep the server first, the client portal before the app, and asset caching unchanged', () => {
    // The rules for the robots of message apps stand between the server and the pages: src/portal/page/entry.test.ts.
    expect(vercel.rewrites.map((r) => (r.has ? 'robots' : r.source))).toEqual(['/api/:path*', 'robots', 'robots', 'robots', '/(p/.*|client-portal/?|file)', '/(.*)']);
    expect(vercel.rewrites.filter((r) => !r.has)).toEqual([
      { source: '/api/:path*', destination: 'https://hpx-eigen-backend.onrender.com/api/:path*' },
      { source: '/(p/.*|client-portal/?|file)', destination: '/portal.html' },
      { source: '/(.*)', destination: '/index.html' },
    ]);
    const assets = vercel.headers.find((r) => r.source === '/assets/(.*)');
    expect(assets?.headers).toEqual([{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
  });
});

describe('client portal security headers (vercel.json)', () => {
  it.each(['/p/v4ub', '/client-portal', '/file', '/portal.html'])('%s: only what the page needs, and enforced', (path) => {
    const rule = ruleFor(path);
    expect(portalHtml, 'portal.html must have LF line endings: the hashes are over the text as Git keeps it').not.toContain('\r');
    const inline = inlineScripts(portalHtml);
    expect(inline).toHaveLength(2);
    expect(directives(header('Content-Security-Policy', rule))).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", ...inline, 'https://challenges.cloudflare.com'], // editing an inline script must update its hash
      'frame-src': ['https://challenges.cloudflare.com'], // the CAPTCHA draws itself in a frame
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:'], // a firm's logo comes from /api/v1/portal/logo/…
      'font-src': ["'self'"],
      'connect-src': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
    });
    expect(rule!.headers.filter((h) => h.key !== 'Content-Security-Policy')).toEqual([
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin' }, // the address can carry a Case ID
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ]);
  });
});
