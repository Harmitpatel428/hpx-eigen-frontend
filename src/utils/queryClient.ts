import { QueryClient } from '@tanstack/react-query';
import { isLost } from '../auth/errors';

/** A read that got lost is tried again after 1, 2 and 4 seconds. A refusal would only be refused again. */
export const retry = (failures: number, error: unknown) => failures < 3 && isLost(error);
export const retryDelay = (failures: number) => 1000 * 2 ** failures;

export const queryClient = new QueryClient({
  defaultOptions: {
    // networkMode 'always': the default pauses requests while offline, so lists claim to be empty and
    // saves are sent later, unannounced. Fail instead, so the screen can say so.
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      refetchOnReconnect: true, // 'always' above switches it off unless it is asked for
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
      retry,
      retryDelay,
      refetchOnWindowFocus: false,
    },
  },
});
