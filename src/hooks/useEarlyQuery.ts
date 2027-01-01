import { useQuery, useQueryClient, type QueryKey, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';

/**
 * useQuery for the list a page is opened for. useQuery sends its request only once the whole page has been drawn; this one
 * sends the first request for a list while it is being drawn. useQuery then finds it on its way and sends no second one.
 */
export function useEarlyQuery<T, E = Error, D = T, K extends QueryKey = QueryKey>(options: UseQueryOptions<T, E, D, K> & { enabled?: boolean }): UseQueryResult<D, E> {
  const client = useQueryClient();
  if (options.enabled !== false && !client.getQueryState(options.queryKey)) void client.prefetchQuery(options);
  return useQuery(options);
}
