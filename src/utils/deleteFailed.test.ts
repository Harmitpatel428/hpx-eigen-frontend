import { it, expect, vi, beforeEach } from 'vitest';
import { deleteFailed } from './deleteFailed';
import { toast } from '../components/notifications/notify';
import { NetworkError, ServerError } from '../auth/errors';

vi.mock('../components/notifications/notify', () => ({ toast: { error: vi.fn() } }));
beforeEach(() => { vi.clearAllMocks(); });

const reply = (status: number, message: string) => ({ response: { status, data: { message } } });
const UNKNOWN = ["We couldn't confirm the delete", 'Check the list before trying again.'] as const;

it.each([
  ['our server failed', new ServerError('x', '500'), 'refused', 'Nothing was deleted', 'Something went wrong on our side. Please try again.'],
  ['already gone', reply(404, 'Requested resource was not found.'), 'gone', 'Nothing was deleted', 'This lead was already deleted or is no longer yours.'],
  ['a bulk refusal', reply(409, 'Nothing was deleted.'), 'gone', 'Nothing was deleted', 'Some of these leads were already deleted or are not yours. Select them again.'],
  ['another refusal keeps the server reason', reply(403, 'You may not do that.'), 'refused', 'Nothing was deleted', 'You may not do that.'],
  ['no answer', new NetworkError('timeout'), 'unknown', ...UNKNOWN],
  ['a gateway that gave up', new ServerError('x', '502'), 'unknown', ...UNKNOWN],
])('%s', (_name, err, outcome, title, message) => {
  expect(deleteFailed(err)).toBe(outcome);
  expect(toast.error).toHaveBeenCalledWith(message, { title });
});
