import { AxiosError } from 'axios';
import * as Sentry from '@sentry/react';
import { expect, it, vi } from 'vitest';
import { api } from './http';

const reports = vi.hoisted(() => [] as string[]);
vi.stubEnv('VITE_SENTRY_DSN', 'https://key@reports.test/1');
vi.mock('@sentry/react', async (original) => {
  const S = await original<typeof import('@sentry/react')>();
  return { ...S, init: (o: object) => S.init({ ...o, transport: () => ({ send: async (envelope) => { reports.push(JSON.stringify(envelope)); return {}; }, flush: async () => true }) }) };
});

it('what someone typed never reaches the error reports', async () => {
  api.defaults.adapter = async (config) => { throw new AxiosError('refused', undefined, config, undefined, { status: 400, data: {}, headers: {}, config, statusText: '' } as never); };
  await api.post('/api/v1/auth/change-password', { currentPassword: 'old-secret-1', newPassword: 'new-secret-2' }).catch(() => {});
  await api.get('/api/v1/leads').catch(() => {}); // what the first failure noted down travels with the second report
  await vi.waitFor(async () => { await Sentry.flush(); expect(reports.filter((r) => r.includes('"api.status":400')).length).toBeGreaterThan(1); }, { timeout: 10_000 });
  expect(reports.join()).not.toMatch(/old-secret-1|new-secret-2/);
}, 15_000);
