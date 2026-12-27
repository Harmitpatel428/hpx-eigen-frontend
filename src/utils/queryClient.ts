import { QueryClient } from '@tanstack/react-query';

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
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});
