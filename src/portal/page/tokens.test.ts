// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { expect, it } from 'vitest';

const src = resolve(__dirname, '../..');
const read = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** What a style sheet says on :root, as each theme ends up with it. */
function themes(file: string) {
  const light: Record<string, string> = {}, dark: Record<string, string> = {};
  for (const [, before, body] of read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = before.split(';').pop()!.trim();
    const theme = selector === ':root[data-theme="dark"]' ? dark : [':root', ':root[data-theme="light"], :root:not([data-theme="dark"])'].includes(selector) ? light : undefined;
    if (theme) for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) theme[name] = value.trim();
  }
  return { light, dark: { ...light, ...dark } };
}

/** The page's program and everything it imports. */
function loaded(file: string, files = new Set<string>()) {
  if (files.has(file)) return files;
  files.add(file);
  for (const [, to] of read(file).matchAll(/(?:from|import)\s+'(\.[^']+)'/g)) {
    const next = ['', '.ts', '.tsx'].map((end) => resolve(dirname(file), to) + end).find(existsSync);
    if (!next) throw new Error(`${file} imports ${to}, which is not there`);
    loaded(next, files);
  }
  return files;
}

it.each(['light', 'dark'] as const)('has the same values as the rest of the product: %s', (theme) => {
  const ours = themes(resolve(__dirname, 'tokens.css'))[theme], product = themes(resolve(src, 'index.css'))[theme];
  expect(Object.keys(ours).length).toBeGreaterThan(20);
  ours['--font-sans'] = ours['--font-sans'].replace("'Inter Fallback', ", '');
  expect(ours).toEqual(Object.fromEntries(Object.keys(ours).map((name) => [name, product[name]])));
});

it('has every value the page asks for', () => {
  const files = [...loaded(resolve(__dirname, 'main.tsx'))];
  expect(files.filter((f) => f.endsWith('.css')).map((f) => relative(src, f).replaceAll('\\', '/')).sort())
    .toEqual(['brand/brand.css', 'forms/forms.css', 'portal/file.css', 'portal/page/page.css', 'portal/page/tokens.css']);
  const all = files.map(read).join('\n');
  const names = (pattern: RegExp) => new Set([...all.matchAll(pattern)].map((m) => m[1]));
  const set = names(/(--[\w-]+)'?\s*:/g); // in a style sheet, or by a component in its style
  expect([...names(/var\(\s*(--[\w-]+)/g)].filter((name) => !set.has(name))).toEqual([]);
});
