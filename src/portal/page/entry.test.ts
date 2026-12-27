// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const root = resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');
const html = read('portal.html');

describe('portal.html', () => {
  it('is the page of HPX Eigen: its name in the tab, its icons, and nothing for search engines', () => {
    const icons = (page: string) => page.match(/<link rel="(?:apple-touch-)?icon".*>/g);
    expect(html).toContain('<title>HPX EIGEN CRM</title>');
    expect(icons(html)).toEqual(icons(read('index.html')));
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
  });

  it('asks for the same font file as the style sheet', () => {
    const preload = /<link rel="preload" href="\/([^"]+)" as="font" type="font\/woff2" crossorigin \/>/.exec(html)![1];
    const used = [...read('src/portal/page/tokens.css').matchAll(/url\('([^']+)'\)/g)].map(([, url]) => resolve(__dirname, url));
    expect(used).toEqual([resolve(root, preload)]);
  });
});

describe('the question for the firm, asked before the program loads', () => {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('window.firm'))!;
  const at = (pathname: string) => ({ pathname, hostname: 'portal.example.com' });
  const run = (pathname: string, ask: unknown, signal: unknown = AbortSignal) => {
    const page: { firm?: Promise<unknown> } = {};
    new Function('window', 'location', 'fetch', 'AbortSignal', script)(page, at(pathname), ask, signal);
    return page.firm;
  };
  const answer = (status: number, body: string) => vi.fn(async () => new Response(body, { status }));

  it.each([
    ['/p/v4ub', 'v4ub'], ['/p/v4ub/', 'v4ub'], ['/p/a%2Fb', 'a%252Fb'], ['/p/a&b', 'a%26b'], ['/file', 'portal.example.com'],
    ...['/p', '/p/', '/p/a/b', '/p//', '/file/', '/filex', '/client-portal', '/client-portal/', '/portal.html', '/'].map((path) => [path, null]),
  ])('%s: %s', (path, name) => {
    const ask = answer(200, '{}');
    run(path!, ask);
    expect(ask.mock.calls.map((call: unknown[]) => call[0])).toEqual(name ? [`/api/v1/portal/firm?at=${name}`] : []);
    // The program reads the address by itself once more. It has to come to the same answer.
    const whose = /const whose = \(\) => (.+);/.exec(read('src/portal/page/PortalApp.tsx'))![1];
    const its = new Function('location', `return ${whose}`)(at(path!));
    expect(its && encodeURIComponent(its)).toBe(name);
  });

  it('hands over the firm', async () => {
    expect(await run('/p/v4ub', answer(200, '{"name":"V4UB Solutions"}'))).toEqual({ name: 'V4UB Solutions' });
  });

  it.each([
    ['nobody has the address', answer(404, '{"code":"RESOURCE_NOT_FOUND"}'), 'NOT_FOUND'],
    ['the server is in trouble', answer(503, ''), 'OTHER'],
    ['something else answers', answer(200, '<!doctype html>'), 'OTHER'],
    ['there is no connection', async () => { throw new TypeError('Failed to fetch'); }, 'OFFLINE'],
  ])('says why not: %s', async (_, ask, code) => {
    const unheard = vi.fn();
    process.on('unhandledRejection', unheard);
    const firm = run('/p/v4ub', ask);
    await new Promise((done) => setTimeout(done, 20)); // nobody listens yet: the program is still on its way
    process.off('unhandledRejection', unheard);
    expect(unheard).not.toHaveBeenCalled();
    await expect(firm).rejects.toEqual({ code });
  });

  it('leaves the question to the program in a browser that cannot do it', () => {
    expect(run('/p/v4ub', undefined)).toBeUndefined();
    expect(run('/p/v4ub', answer(200, '{}'), null)).toBeUndefined();
    expect(run('/p/v4ub', answer(200, '{}'), {})).toBeUndefined();
  });
});

interface Rule { source: string; destination: string; permanent?: boolean; has?: { type: string; key?: string; value: string }[]; headers: { key: string; value: string }[] }
const vercel = JSON.parse(read('vercel.json')) as Record<'headers' | 'redirects' | 'rewrites', Rule[]>;

/** Vercel's patterns (path-to-regexp 6, strict), as far as vercel.json uses them: at most one group in brackets, which is a regular expression; "/:name*" is any number of parts and "/:name" at the end is one; every other character is itself. */
function pattern(source: string) {
  if (/^(\/\w+)+\/:\w+$/.test(source)) return new RegExp(`^${source.replace(/:\w+$/, '[^/]+')}$`);
  const parts = /^([^()]*)(\(.*\))?([^()]*)$/.exec(source);
  if (!parts || /[*:]/.test((parts[1] + parts[3]).replace(/\/:\w+\*/g, ''))) throw new Error(`This test cannot read ${source}`);
  const plain = (text: string) => text.split(/\/:\w+\*/).map((t) => t.replace(/[.+?^${}|[\]\\]/g, '\\$&')).join('(?:/[^/]+)*');
  return new RegExp(`^${plain(parts[1])}${parts[2] ?? ''}${plain(parts[3])}$`);
}
const files = new Set(['/index.html', '/portal.html', '/assets/x.js', ...readdirSync(resolve(root, 'public'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => resolve(f.parentPath, f.name).slice(resolve(root, 'public').length).replaceAll('\\', '/'))]);

const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
/** Vercel's order: redirects, then files, then rewrites. */
function show(host: string, path: string, visitor = PHONE) {
  let named = {};
  const fits = (rule: Rule) => {
    const found = pattern(rule.source).exec(path) && (rule.has ?? []).map((h) => new RegExp(h.value).exec(h.type === 'host' ? host : h.key === 'user-agent' ? visitor : ''));
    named = Object.assign({ at: path.split('/')[2] }, ...(found || []).map((f) => f?.groups));
    return !!found && found.every(Boolean);
  };
  const away = vercel.redirects.find(fits);
  if (away) return `${away.permanent === false ? 307 : 308} ${away.destination}`;
  return files.has(path) ? path : vercel.rewrites.find(fits)!.destination.replace(/=:at$/, `=${(named as { at?: string }).at}`);
}

const PORTAL = '/portal.html', CRM = '/index.html', AWAY = '307 /file';
/** The address, what it shows on our own address, and on a firm's own web address. */
const ADDRESSES: [path: string, ours: string, firms: string][] = [
  ['/p/v4ub', PORTAL, PORTAL], ['/p/v4ub/', PORTAL, PORTAL], ['/client-portal', PORTAL, PORTAL], ['/file', PORTAL, PORTAL], ['/portal.html', PORTAL, PORTAL],
  // A damaged link still belongs to a client, not to the staff's sign-in page: the portal asks for the Case ID, without a firm.
  ['/p/', PORTAL, PORTAL], ['/p/a/b', PORTAL, PORTAL], ['/p/a%2Fb', PORTAL, PORTAL], ['/client-portal/', PORTAL, PORTAL],
  ['/p', CRM, AWAY], ['/p%2Fv4ub', CRM, AWAY], ['/file/', CRM, AWAY], ['/file/x', CRM, AWAY], ['/file%2Fx', CRM, AWAY], ['/filex', CRM, AWAY],
  ['/client-portalx', CRM, AWAY], ['/client-portal/x', CRM, AWAY], ['/portalxhtml', CRM, AWAY], ['/portal.htmlx', CRM, AWAY],
  ['/', CRM, AWAY], ['/index.html', CRM, AWAY], ['/login', CRM, AWAY], ['/payments', CRM, AWAY], ['/portal-preview/1', CRM, AWAY], ['/documents/file/abc/preview', CRM, AWAY],
  ['/mandate/upload', CRM, CRM], ['/mandate/uploadx', CRM, AWAY], ['/assets/x.js', '/assets/x.js', '/assets/x.js'], ['/assetsx', CRM, AWAY], ['/x/favicon.svg', CRM, AWAY],
];

describe('the hosting rules', () => {
  it.each(ADDRESSES)('%s shows %s, and %s where the firm has its own address', (path, ours, firms) => {
    expect([show('crm.example.com', path), show('portal.example.com', path)]).toEqual([ours, firms]);
    expect(show('myportal.example.com', path)).toBe(ours);
  });

  it('send every question to the server, on a firm’s own address too', () => {
    for (const host of ['crm.example.com', 'portal.example.com']) expect(show(host, '/api/v1/portal/firm')).toBe('https://hpx-eigen-backend.onrender.com/api/:path*');
  });

  it('hand out every file in public/ on a firm’s own address', () => {
    expect([...files].filter((file) => file !== CRM && show('portal.example.com', file) !== file)).toEqual([]);
  });

  it('give each address one set of headers, the one that belongs to its page', () => {
    const portal = vercel.headers.find((rule) => pattern(rule.source).test('/p/v4ub') && rule.headers.some((h) => h.key === 'Content-Security-Policy'))!;
    const crm = vercel.headers.find((rule) => pattern(rule.source).test('/login') && rule.headers.some((h) => h.key === 'Content-Security-Policy'))!;
    expect(portal).not.toBe(crm);
    for (const [path, ours] of [...ADDRESSES, ...[...files].map((file) => [file, file])]) {
      const rules = vercel.headers.filter((rule) => pattern(rule.source).test(path) && rule.headers.some((h) => h.key !== 'Cache-Control'));
      expect(rules, path).toEqual([ours === PORTAL ? portal : crm]);
    }
    expect(vercel.headers.filter((rule) => pattern(rule.source).test('/api/v1/portal/firm'))).toEqual([]);
  });
});

describe('what a message app draws under a link', () => {
  const CARD = 'https://hpx-eigen-backend.onrender.com/api/v1/portal/card?at=', UPLOAD = '/brand/upload-card.html';
  const APPS = [
    'WhatsApp/2.23.20.0', 'WhatsApp/2.24.6.77 A', 'WhatsApp/2.2587.9 W', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0', // iMessage
    'TelegramBot (like TwitterBot)', 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  ];
  const PEOPLE = [PHONE, `${PHONE} WhatsApp/2.24.6.77`, `${PHONE} [FBAN/FBIOS;FBAV/443.0]`, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 [LinkedInApp]/9.30', ''];

  it('the app’s robot gets the firm’s card or the one for uploads, on a firm’s own address too', () => {
    for (const app of APPS) {
      expect([show('hpxeigen.com', '/p/v4ub', app), show('portal.v4ub.com', '/p/v4ub', app), show('portal.v4ub.com', '/file', app)], app).toEqual([`${CARD}v4ub`, `${CARD}v4ub`, `${CARD}portal.v4ub.com`]);
      expect([show('hpxeigen.com', '/mandate/upload', app), show('portal.v4ub.com', '/mandate/upload', app)], app).toEqual([UPLOAD, UPLOAD]);
      // Without a firm in the address, and on the pages for staff, the page's own words are enough.
      expect(['/client-portal', '/file', '/p/a/b', '/accept-invite', '/login'].map((path) => show('hpxeigen.com', path, app)), app).toEqual([PORTAL, PORTAL, PORTAL, CRM, CRM]);
    }
  });

  it('robots.txt lets exactly these apps in, and nobody else', () => {
    const groups = read('public/robots.txt').trim().split(/\r?\n\r?\n/).map((group) => { const lines = group.split(/\r?\n/); return [lines.pop()!, lines.map((line) => line.replace('User-agent: ', ''))] as const; });
    expect(groups).toEqual([['Allow: /', expect.any(Array)], ['Disallow: /', ['*']]]);
    const known = vercel.rewrites.flatMap((rule) => rule.has ?? []).filter((h) => h.key === 'user-agent').map((h) => h.value.match(/WhatsApp|\w*(?:bot|hit)\b(?:-LinkExpanding)?|\w*Bot\b/g)!);
    expect(known).toHaveLength(3);
    for (const apps of known) expect([...groups[0][1]].sort()).toEqual([...apps].sort());
  });

  it('a person always gets the page itself, also inside such an app', () => {
    for (const person of PEOPLE) expect([show('hpxeigen.com', '/p/v4ub', person), show('portal.v4ub.com', '/file', person), show('hpxeigen.com', '/mandate/upload', person)], person).toEqual([PORTAL, PORTAL, CRM]);
  });

  const ICON = 'https://hpxeigen.com/icon-512.png';
  it.each([
    ['portal.html', 'HPX EIGEN CRM', 'Where is your file? See what happens next and what is needed from you.'],
    ['index.html', 'HPX EIGEN CRM', 'Relationship intelligence for the modern enterprise.'],
    ['public/brand/upload-card.html', 'Upload your document', 'This link is meant for one person. Please do not pass it on.'],
  ])('%s says "%s"', (page, title, description) => {
    const tags = [...read(page).matchAll(/<meta property="og:(\w+)" content="([^"]*)" ?\/?>/g)].map(([, name, value]) => [name, value]);
    // No og:url: some apps open that one instead of the link that was sent, and an invitation would lose its token.
    expect(tags).toEqual([['type', 'website'], ['title', title], ['description', description], ['image', ICON]]);
    expect(files.has(new URL(ICON).pathname)).toBe(true);
  });

  it('the card for uploads loads nothing and is not for search engines', () => {
    const card = read('public/brand/upload-card.html');
    expect(card).not.toMatch(/<script|<link|src=/);
    expect(card).toContain('<meta name="robots" content="noindex">');
  });
});

describe('the other places that serve the page', () => {
  it('nginx', () => {
    const location = /location ~ (\S+) \{\s+root \S+;\s+try_files \/portal\.html =404;/.exec(read('nginx.conf'))![1];
    for (const [path, ours] of ADDRESSES) if (path !== PORTAL && !path.includes('%')) expect(new RegExp(location).test(path), path).toBe(ours === PORTAL); // nginx decodes first
  });

  it('vite dev and vite preview, and the question mark with what follows stays', async () => {
    const { default: config } = await import('../../../vite.config');
    const plugin = [(config as any)({ mode: 'test' }).plugins].flat(9).find((p: any) => p?.name === 'portal-addresses');
    for (const hook of ['configureServer', 'configurePreviewServer']) {
      let serve: any;
      expect(plugin[hook]({ middlewares: { use: (work: unknown) => { serve = work; } } })).toBeUndefined();
      const sent = (url: string) => { const req = { url }, next = vi.fn(); serve(req, {}, next); expect(next).toHaveBeenCalledWith(); return req.url; };
      for (const [path, ours] of ADDRESSES) for (const query of ['', '?caseId=V4UB-7K3M-92QD&x=/file?'])
        expect(sent(path + query)).toBe((ours === PORTAL ? PORTAL : path) + query);
      expect(sent('/?next=/file')).toBe('/?next=/file');
    }
  });
});
