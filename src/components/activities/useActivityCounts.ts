import { useQuery } from '@tanstack/react-query';
import type { ActivityCounts } from '../../services/lead-activity.service';

/**
 * How much is in each activity list of a department. `list` is the key its lists are kept under, so whatever refreshes
 * the lists refreshes these too; every minute and on return to the window as well. `enabled`: only once the page's own
 * list has arrived, so that never waits for them. undefined = not known: show no number, never 0.
 */
export function useActivityCounts(list: string, load: () => Promise<ActivityCounts | undefined>, enabled: boolean, narrowedTo?: object): ActivityCounts | undefined {
  const { data, isError } = useQuery({
    queryKey: [list, 'counts', narrowedTo ?? null],
    queryFn: load,
    enabled,
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  return isError ? undefined : data;
}
