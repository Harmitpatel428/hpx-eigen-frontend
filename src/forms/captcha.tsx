import { useRef } from 'react';

interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  execute(id: string): void;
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

/**
 * Cloudflare Turnstile. It loads when a field is first touched and stays invisible unless Cloudflare wants
 * a click. Without a site key, or while the service is down, a form is sent without a token: the server
 * then allows fewer tries, but nobody is locked out.
 */
export function useCaptcha() {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | undefined>(undefined);
  const answer = useRef<(token?: string) => void>(() => {});
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const ready = async () => {
    await load();
    if (widget.current || !box.current) return;
    widget.current = turnstile()!.render(box.current, {
      sitekey: key, execution: 'execute', appearance: 'interaction-only', size: 'flexible',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      callback: (token: string) => answer.current(token),
      'error-callback': () => { answer.current(); return true; },
      'before-interactive-callback': () => clearTimeout(wait.current), // now a person has to click: no hurry
    });
  };

  return {
    warm: () => { if (key) ready().catch(() => {}); },
    /** One token for one request, or undefined when there is none to be had. */
    token: async (): Promise<string | undefined> => {
      if (!key) return undefined;
      try { await within(ready(), 4000); } catch { return undefined; }
      if (!widget.current) return undefined;
      return new Promise((resolve) => {
        wait.current = setTimeout(() => resolve(undefined), 8000);
        answer.current = (token) => { clearTimeout(wait.current); resolve(token); };
        turnstile()!.reset(widget.current!);
        turnstile()!.execute(widget.current!);
      });
    },
    box: key ? <div className="captcha" ref={box} /> : null,
  };
}
