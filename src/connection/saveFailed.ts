import { ServerError } from '../auth/errors';
import { toast } from '../components/notifications/notify';
import { extractApiError } from '../utils/extractApiError';

/**
 * Says that a save did not go through, in the server's own words when it gave a reason. `again` is offered only when
 * the server answered that nothing was saved: after no answer at all, the first one may have been saved.
 */
export function saveFailed(error: unknown, again: () => void): void {
  toast.error(extractApiError(error).message, error instanceof ServerError && error.code === '500' ? { action: { label: 'Try again', onClick: again } } : undefined);
}
