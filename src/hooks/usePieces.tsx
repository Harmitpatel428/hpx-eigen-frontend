import { useCallback, useDeferredValue, useEffect, useState } from 'react';
import { useInfiniteQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { LoadError } from '../components/dashboard/OverviewSection';

type Name = 'invoices' | 'payments';
/** A server from before the pieces sends the whole list, without `next`. */
type Piece<T> = { data: T[]; next?: string | null };

const FIRST = 100, FURTHER = 200;
/** Up to here a list loads by itself, so the browser's own page search finds every row. A longer one goes on when its end comes near. */
const BY_ITSELF = 1000;

const rowsOf = <T,>(list: InfiniteData<Piece<T>>) => list.pages.flatMap((piece) => piece.data);

/** Puts a saved row in its place at once; the list reloads behind it. */
export const showSaved = <T extends { id: string }>(client: QueryClient, name: Name, saved: Partial<T> & { id: string }) =>
  client.setQueriesData<InfiniteData<Piece<T>>>({ queryKey: [name, 'list'] }, (list) => list && {
    ...list,
    pages: list.pages.map((piece) => ({ ...piece, data: piece.data.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)) })),
  });

/** A list that grows with the firm: its first rows at once, the rest behind them. `end` belongs below the rows. */
export function usePieces<T extends { id: string }>(name: Name, tenantId: string, enabled: boolean) {
  const { data, isLoading, isError, isFetching, hasNextPage, isFetchNextPageError, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: [name, 'list', tenantId],
    queryFn: ({ pageParam: after }) =>
      api.get(`/api/v1/${name}`, { params: after ? { limit: FURTHER, after } : { limit: FIRST } }).then((r) => r.data as Piece<T>),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    select: rowsOf<T>,
    enabled,
  });

  const [near, setNear] = useState(false);
  const watch = useCallback((end: HTMLDivElement) => {
    const eye = new IntersectionObserver(([{ isIntersecting }]) => setNear(isIntersecting), { root: end.closest('.app-main'), rootMargin: '1500px' });
    eye.observe(end);
    return () => eye.disconnect();
  }, []);
  // Everything past the first rows is drawn without holding up a press, also on coming back to the page.
  const drawn = useDeferredValue(data, data?.slice(0, FIRST));

  const long = (data?.length ?? 0) >= BY_ITSELF;
  // Only once the last piece is on the screen: before that nobody knows whether the end is still near.
  const goOn = hasNextPage && !isFetching && !isFetchNextPageError && drawn === data && (!long || near);
  // `data` too: a reply that comes before the page has drawn "fetching" leaves goOn as it was.
  useEffect(() => { if (goOn) void fetchNextPage({ cancelRefetch: false }); }, [goOn, data, fetchNextPage]);

  return {
    rows: drawn ?? data?.slice(0, FIRST),
    isLoading,
    /** The list itself; a further piece that fails says so in `end`. */
    isError: isError && !isFetchNextPageError,
    refetch,
    end: isFetchNextPageError ? (
      <div className="p-4"><LoadError what={`the rest of your ${name}`} wholePage onRetry={() => { void fetchNextPage(); }} /></div>
    ) : hasNextPage ? (
      <div ref={long ? watch : undefined} className="flex items-center justify-center h-16">
        <span className="sr-only">Loading more {name}</span>
        <div className="animate-spin rounded-full h-6 w-6 border-t-2 border-b-2 border-[var(--text-primary)]" />
      </div>
    ) : null,
  };
}
