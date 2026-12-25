import { AxiosError } from 'axios';
import { publicApi } from '../services/http';

type Answer = [status: number, data: unknown] | 'offline';

/** Tests only. Answers the account pages' requests through the real HTTP client and keeps what was sent. */
export function serve(answers: Record<string, (body: any) => Answer | Promise<Answer>>) {
  const sent: { path: string; body: any }[] = [];
  publicApi.defaults.adapter = async (config) => {
    const path = config.url!.replace('/api/v1/auth/', ''), body = config.data ? JSON.parse(config.data) : undefined;
    sent.push({ path, body });
    const answer = await (answers[path] ?? (() => [404, { message: `no answer for ${path}` }] as Answer))(body);
    if (answer === 'offline') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = { status: answer[0], data: answer[1], headers: {}, config, statusText: '' };
    if (answer[0] >= 400) throw new AxiosError('refused', undefined, config, undefined, response as never);
    return response;
  };
  return sent;
}

export const firm = { id: 'f', name: 'V4UB Solutions', color: '#7F1D3A', logoUrl: null, casePrefix: 'V4UB', portalUrl: '/p/v4ub-solutions', held: false, pendingName: null };
/** The reply that opens a session. */
export const opened = (status = 200, more: object = {}) => [status, { success: true, data: { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u' }, firm, ...more } }] as [number, unknown];
