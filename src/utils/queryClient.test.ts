import { afterEach, expect, it } from 'vitest';
import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { queryClient } from './queryClient';

afterEach(() => { onlineManager.setOnline(true); queryClient.clear(); });

// React Query's default pauses requests while offline, and a paused list renders as an empty one.
it('offline: a read fails instead of hanging, and a save fails instead of being sent later', async () => {
  onlineManager.setOnline(false);
  const fail = () => Promise.reject(new Error('Network Error'));
  await expect(queryClient.fetchQuery({ queryKey: ['x'], queryFn: fail, retryDelay: 1 })).rejects.toThrow('Network Error');
  await expect(new MutationObserver(queryClient, { mutationFn: fail }).mutate()).rejects.toThrow('Network Error');
});
