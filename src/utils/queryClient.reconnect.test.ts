import { expect, it } from 'vitest';
import { queryClient } from './queryClient';

it('reads again when the connection comes back (networkMode "always" switches this off unless it is asked for)', () => {
  expect(queryClient.defaultQueryOptions({ queryKey: ['x'] }).refetchOnReconnect).toBe(true);
});
