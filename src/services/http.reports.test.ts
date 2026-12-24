import { AxiosError } from 'axios';
import * as Sentry from '@sentry/react';
import { expect, it } from 'vitest';
import { api } from './http';

it('what someone typed never reaches the error reports', async () => {
  const reports: string[] = [];
  Sentry.init({ dsn: 'https://key@reports.test/1', transport: () => ({ send: async (envelope) => { reports.push(JSON.stringify(envelope)); return {}; }, flush: async () => true }) });
  api.defaults.adapter = async (config) => { throw new AxiosError('refused', undefined, config, undefined, { status: 400, data: {}, headers: {}, config, statusText: '' } as never); };
  await api.post('/api/v1/auth/change-password', { currentPassword: 'old-secret-1', newPassword: 'new-secret-2' }).catch(() => {});
  await api.get('/api/v1/leads').catch(() => {}); // what the first failure noted down travels with the second report
  await Sentry.flush();
  expect(reports.length).toBeGreaterThan(1);
  expect(reports.join()).not.toMatch(/old-secret-1|new-secret-2/);
});
