/** Owner's rule, 27 Dec 2026: no message names HPX Eigen's side as the cause, and none says the user is to blame. */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { expect, it } from 'vitest';
import { NetworkError, ServerError } from './auth/errors';

const NAMES_US = /on our side|\bour (servers?|end)\b|हमारी तरफ़|Server Error:|'Internal server error'|on the server|\bbackend (API|server)|We could ?n[o’']t (load|confirm|send|connect|reach|save)/i;
const COMMENT = /^\s*(\/\/|\*|\/\*|\{\/\*)/;

it('no screen text names our side', () => {
  const found: string[] = [];
  const walk = (dir: string) => readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const file = join(dir, e.name);
    if (e.isDirectory()) return walk(file);
    if (!/\.tsx?$/.test(e.name) || /\.test\.|testServer/.test(e.name)) return;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => { if (!COMMENT.test(line) && NAMES_US.test(line)) found.push(`${file}:${i + 1}`); });
  });
  walk(join(process.cwd(), 'src'));
  expect(found).toEqual([]);
});

it('the words a failed request shows when a screen has none of its own', () => {
  expect(new ServerError().message).toBe('That did not go through. Please try again, or refresh the page.');
  expect(new NetworkError().message).toBe('Please check your internet connection and try again.');
});
