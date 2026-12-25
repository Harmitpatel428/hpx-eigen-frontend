import { useRef } from 'react';
import { Refused } from './refused';

interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<void> | undefined;

function load(): Promise<void> {
  if (turnstile()) return Promise.resolve();
  return (loading ??= new Promise((resolve, reject) => {
    const tag = Object.assign(document.createElement('script'), { src: SCRIPT, async: true });
    tag.onload = () => resolve();
    tag.onerror = () => { loading = undefined; tag.remove(); reject(new Error('Turnstile did not load')); };
    document.head.append(tag);
  }));
}

const within = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('too slow')), ms); })]);

/** One token for one request, or undefined when there is none to be had. Shows itself only if Cloudflare wants a click. */
async function check(box: HTMLElement, sitekey: string): Promise<string | undefined> {
  try { await within(load(), 4000); } catch { return undefined; }
  return new Promise((resolve) => {
    let id: string | undefined;
    const done = (token?: string) => { clearTimeout(wait); if (id) turnstile()!.remove(id); resolve(token); };
    const wait = setTimeout(done, 8000);
    id = turnstile()!.render(box, {
      sitekey, appearance: 'interaction-only', size: 'flexible',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      callback: done,
      'error-callback': () => { done(); return true; },
      'before-interactive-callback': () => { clearTimeout(wait); box.focus(); }, // now a person has to click: no hurry
    });
  });
}

/**
 * Cloudflare Turnstile, only when the server asks for it: after a few wrong tries, or while an account is under attack.
 * Until then nothing is loaded and nobody waits. Without a site key, or while the service is down, the server's refusal
 * stands: it allows fewer tries then, but nobody is locked out.
 */
export function useCaptcha() {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
  const box = useRef<HTMLDivElement>(null);
  return {
    /** Runs the request, and runs it again with a token if the server wants to see one. */
    guard: async <T,>(request: (token?: string) => Promise<T>): Promise<T> => {
      try { return await request(); } catch (error) {
        const asked = error instanceof Refused && error.code === 'CAPTCHA_REQUIRED';
        const token = asked && key && box.current ? await check(box.current, key) : undefined;
        if (!token) throw error;
        return request(token);
      }
    },
    box: key ? <div className="captcha" ref={box} role="group" aria-label="Confirm that you are a person" tabIndex={-1} /> : null,
  };
}
