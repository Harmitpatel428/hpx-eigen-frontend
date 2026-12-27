import { toast } from '../components/notifications/notify';
import { NetworkError, ServerError } from '../auth/errors';

/**
 * Says only what is known after a lead delete failed.
 * 'refused': nothing changed. 'gone': the lead is not there for this person any more.
 * 'unknown': no answer arrived, so the delete may have happened.
 */
export function deleteFailed(err: any): 'refused' | 'gone' | 'unknown' {
  if (err instanceof NetworkError || (err instanceof ServerError && err.code !== '500')) {
    toast.error('Check the list before trying again.', { title: "We couldn't confirm the delete" });
    return 'unknown';
  }
  const status = err?.response?.status;
  toast.error(
    err instanceof ServerError ? 'Something went wrong on our side. Please try again.'
      : status === 404 ? 'This lead was already deleted or is no longer yours.'
      : status === 409 ? 'Some of these leads were already deleted or are not yours. Select them again.'
      : err?.response?.data?.message ?? 'Please try again.',
    { title: 'Nothing was deleted' },
  );
  return status === 404 || status === 409 ? 'gone' : 'refused';
}
