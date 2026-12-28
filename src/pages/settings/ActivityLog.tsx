import { useState } from 'react';
import { Busy } from '../../loading/Busy';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { clock } from '../../forms/refused';
import { api } from '../../services/api';
import { formatDateDMY } from '../../utils/crm';
import { sentence } from './logWords';
import { Page, Waiting } from './parts';

interface Entry { id: string; eventType: string; createdAt: string; who: string | null; about: string | null }
interface Reply { data: Entry[]; next: string | null; people: { id: string; name: string }[] }

const KINDS = { '': 'Everything', people: 'Sign-ins and staff', clients: 'Clients', files: 'Files and documents', money: 'Invoices and payments', firm: 'Firm and settings' };

function Sentence({ entry }: { entry: Entry }) {
  const [who, did, about, after] = sentence(entry);
  return <p><strong>{who}</strong> {did}{about && <> <b>{about}</b></>} {after}</p>;
}

const dayOf = (at: string) => {
  const day = formatDateDMY(at);
  return day === formatDateDMY(new Date()) ? 'Today' : day === formatDateDMY(new Date(Date.now() - 86_400_000)) ? 'Yesterday' : day;
};

export function ActivityLog() {
  const [person, setPerson] = useState(''), [kind, setKind] = useState('');
  const { data, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['audit-logs', person, kind], initialPageParam: undefined as string | undefined, staleTime: 0, placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) => (await api.get<Reply>('/api/v1/audit-logs', { params: { limit: 50, after: pageParam, actorUserId: person || undefined, kind: kind || undefined } })).data,
    getNextPageParam: ({ next }) => next ?? undefined,
  });
  const entries = data?.pages.flatMap((page) => page.data) ?? [], days = [...new Set(entries.map((entry) => dayOf(entry.createdAt)))];
  return (
    <Page title="Activity log" lead="Who did what in your firm. Nobody can change or delete it.">
      <div className="settings-pair settings-filters">
        <label>Person<select className="input" value={person} onChange={(event) => setPerson(event.target.value)}><option value="">Everyone</option>{data?.pages[0]?.people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>About<select className="input" value={kind} onChange={(event) => setKind(event.target.value)}>{Object.entries(KINDS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      </div>
      {!data ? <Waiting failed={isError} again={() => void refetch()} /> : !entries.length ? <p className="settings-wait">Nothing yet for this choice.</p> : days.map((day) => (
        <section key={day} className="log-day">
          <h3>{day}</h3>
          <ol className="settings-rows">
            {entries.filter((entry) => dayOf(entry.createdAt) === day).map((entry) => (
              <li key={entry.id}><time dateTime={entry.createdAt}>{clock(entry.createdAt)}</time><Sentence entry={entry} /></li>
            ))}
          </ol>
        </section>
      ))}
      {hasNextPage && <button type="button" className="btn btn-secondary" aria-busy={isFetchingNextPage} onClick={() => void fetchNextPage()}><Busy on={isFetchingNextPage} say="Loading">Show earlier</Busy></button>}
    </Page>
  );
}
