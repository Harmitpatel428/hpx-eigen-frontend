import { useEffect } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { retry } from '../utils/queryClient';
import { NetworkError } from '../auth/errors';
import { useEarlyQuery } from './useEarlyQuery';

const start = (ask: () => Promise<string>, enabled = true, name = 'a', client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 1 } } })) => {
  const order: string[] = [];
  const Page = ({ name, enabled }: { name: string; enabled: boolean }) => {
    const q = useEarlyQuery({ queryKey: ['list', name], queryFn: () => { order.push('asked'); return ask(); }, enabled });
    useEffect(() => { order.push('drawn'); }, []);
    return <p>{q.isError ? 'failed' : q.data ?? 'waiting'}</p>;
  };
  const page = (name: string, enabled: boolean) => <QueryClientProvider client={client}><Page name={name} enabled={enabled} /></QueryClientProvider>;
  const { rerender } = render(page(name, enabled));
  return { order, show: (name: string, enabled = true) => rerender(page(name, enabled)) };
};

it('asks before the page is drawn, and only once', async () => {
  const ask = vi.fn(async () => 'rows'), { order } = start(ask);
  expect(order).toEqual(['asked', 'drawn']);
  await screen.findByText('rows');
  expect(ask).toHaveBeenCalledTimes(1);
});

it('asks nothing while it is switched off, and asks for another list when the question changes', async () => {
  const ask = vi.fn(async () => 'rows'), { show } = start(ask, false);
  show('a', false); expect(ask).not.toHaveBeenCalled();
  show('a'); await screen.findByText('rows'); expect(ask).toHaveBeenCalledTimes(1);
  show('b'); await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  show('a'); await screen.findByText('rows'); // staleTime 0 here: read again, as useQuery does
});

it('tries a lost request again like any other, and says so when a refusal comes', async () => {
  const lost = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new NetworkError()).mockResolvedValue('rows');
  start(lost); await screen.findByText('rows'); expect(lost).toHaveBeenCalledTimes(2);
  const refused = vi.fn(async () => { throw new Error('no'); });
  start(refused, true, 'c'); await screen.findByText('failed'); expect(refused).toHaveBeenCalledTimes(1);
});
