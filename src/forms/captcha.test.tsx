import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCaptcha } from './captcha';
import { Refused } from './refused';

const suspicious = new Refused('Are you a person?', { code: 'CAPTCHA_REQUIRED' });
let cloudflare: Record<'render' | 'remove', ReturnType<typeof vi.fn>>;
let answer: (options: Record<string, (value?: string) => void>, id: string, box: HTMLElement) => void;

beforeEach(() => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-key');
  let made = 0;
  cloudflare = { render: vi.fn((box: HTMLElement, options) => { const id = `w${++made}`; setTimeout(() => answer(options, id, box)); return id; }), remove: vi.fn() };
  answer = (options, id, box) => { if (box.isConnected) options.callback(`token of ${id}`); }; // a widget whose box is gone stays silent
  Object.assign(window, { turnstile: cloudflare });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); delete (window as { turnstile?: unknown }).turnstile; });

const outcomes: unknown[] = [];
function Form({ step = 1, request }: { step?: number; request: (token?: string) => Promise<unknown> }) {
  const captcha = useCaptcha();
  return <form key={step}>{captcha.box}<button type="button" onClick={() => captcha.guard(request).then((v) => outcomes.push(v), (e) => outcomes.push(e))}>send</button></form>;
}
const send = async () => { await userEvent.click(screen.getByText('send')); await vi.waitFor(() => expect(outcomes).toHaveLength(1)); return outcomes.pop(); };

describe('the CAPTCHA', () => {
  it('stays out of the way while the server does not ask for it', async () => {
    const request = vi.fn(async () => 'done');
    render(<Form request={request} />);
    expect(await send()).toBe('done');
    expect(request.mock.calls).toEqual([[]]);
    expect(cloudflare.render).not.toHaveBeenCalled();
    expect(document.querySelector('script[src*="cloudflare"]')).toBeNull();
  });

  it('checks once when the server asks, sends again with the token, and leaves nothing behind, in every step of a form', async () => {
    const request = vi.fn(async (token?: string) => { if (!token) throw suspicious; return token; });
    const { rerender } = render(<Form request={request} />);
    expect(await send()).toBe('token of w1');
    rerender(<Form step={2} request={request} />);
    expect(await send()).toBe('token of w2');
    expect(await send()).toBe('token of w3');
    expect(cloudflare.remove.mock.calls).toEqual([['w1'], ['w2'], ['w3']]);
  });

  it('passes other refusals on', async () => {
    const wrong = new Refused('Wrong', { code: 'INVALID_CREDENTIALS' });
    render(<Form request={async () => { throw wrong; }} />);
    expect(await send()).toBe(wrong);
    expect(cloudflare.render).not.toHaveBeenCalled();
  });

  it('hands back the server’s refusal when there is no token to be had', async () => {
    answer = (options) => options['error-callback']();
    const request = vi.fn(async () => { throw suspicious; });
    render(<Form request={request} />);
    expect(await send()).toBe(suspicious);
    expect(request).toHaveBeenCalledTimes(1);
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    cleanup();
    render(<Form request={request} />);
    expect(await send()).toBe(suspicious);
  });

  it('brings the person to the box when Cloudflare wants a click', async () => {
    answer = (options, id) => { options['before-interactive-callback'](); expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Confirm that you are a person' })); options.callback(`token of ${id}`); };
    render(<Form request={async (token?: string) => { if (!token) throw suspicious; return token; }} />);
    expect(await send()).toBe('token of w1');
  });
});
