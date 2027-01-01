import { useState, type ReactNode } from 'react';
import { Busy } from '../../loading/Busy';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserCheck, Loader2 } from 'lucide-react';
import { Modal } from '../Modal';
import { EmptyState, LoadingRows } from '../EmptyState';
import { toast } from '../notifications/notify';
import { processService, processKeys, type ProcessAssignee } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { displayName } from '../../utils/crm';
import { ConfirmDates, type DateToConfirm } from './ConfirmDates';
import type { OfficeCalendar } from '../../types';
import { focusFirst } from './focusFirst';

interface Props {
  title: string;
  subtitle?: string;
  note?: string;
  pool: 'owner' | 'component';
  current?: { id: string; name: string } | null;
  submitLabel: string;
  onSubmit: (userId: string) => Promise<unknown>;
  onClose: () => void;
  onDone: (user: ProcessAssignee) => void;
  /** Shown above the people: the dates of what is being given. */
  children?: ReactNode;
  /** New dates go along: whether they can be saved, and what the last look says. The person who has it now may then stay. */
  dates?: { ready: boolean; items: DateToConfirm[]; cal: OfficeCalendar };
  size?: 'sm' | 'lg';
  /** The person who has it may be picked again: something else is being saved. */
  keep?: boolean;
}

// Single-select over a Process assignee pool (GET /process/assignees?pool=). Errors toast and keep
// the modal open; success is reported to the caller via onDone (the caller toasts/invalidates/closes).
export function AssigneeSelectModal({ title, subtitle, note, pool, current, submitLabel, onSubmit, onClose, onDone, children, dates, size = 'sm', keep }: Props) {
  const [asking, setAsking] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const qc = useQueryClient();

  const { data: users = [], isLoading, isSuccess, error, refetch } = useQuery({
    queryKey: processKeys.assignees(pool),
    queryFn: () => processService.listAssignees(pool),
    staleTime: 60_000,
  });

  const inList = !!current && users.some(u => u.id === current.id);
  const selectedId = picked ?? (inList ? current!.id : null);
  const term = search.trim().toLowerCase();
  const filtered = term
    ? users.filter(u => `${u.firstName ?? ''} ${u.lastName ?? ''} ${u.email}`.toLowerCase().includes(term))
    : users;

  const mut = useMutation({
    mutationFn: (user: ProcessAssignee) => onSubmit(user.id),
    onSuccess: (_r, user) => onDone(user),
    onError: (err) => {
      toast.error(extractApiError(err).message);
      // The pool may have changed under us (e.g. the pick lost eligibility): refresh it.
      void qc.invalidateQueries({ queryKey: processKeys.assignees(pool) });
    },
  });

  const submit = () => {
    setAsking(false);
    const user = users.find(u => u.id === selectedId);
    if (user) mut.mutate(user);
  };

  const empty = pool === 'component'
    ? { title: 'No eligible Process users', body: 'An admin can grant a Process role in Settings → Members.' }
    : { title: 'No eligible case owners', body: 'Case owners need a Process Manager role.' };

  return (
    <Modal isOpen onClose={onClose} title={title} size={size}>
      {subtitle && <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 10 }}>{subtitle}</p>}
      {current && isSuccess && !inList && (
        <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 10 }}>
          {pool === 'owner' ? 'Current owner' : 'Current assignee'}: {current.name} (not selectable)
        </p>
      )}
      {children}
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
        <input ref={focusFirst} className="input" style={{ width: '100%', paddingLeft: 30 }} placeholder="Search employees…"
          value={search} onChange={e => setSearch(e.target.value)} aria-label="Search employees" />
      </div>
      <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border-light)', borderRadius: 8, marginBottom: 12 }}>
        {isLoading ? (
          <div style={{ padding: '0 12px' }}><LoadingRows rows={4} /></div>
        ) : error && users.length === 0 ? (
          <div role="alert" style={{ padding: 16, textAlign: 'center', fontSize: 13, color: 'var(--color-danger)' }}>
            Could not load users: {extractApiError(error).message}
            <div style={{ marginTop: 8 }}><button type="button" className="btn btn-secondary" onClick={() => void refetch()}>Try again</button></div>
          </div>
        ) : users.length === 0 ? (
          <EmptyState title={empty.title}>{empty.body}</EmptyState>
        ) : filtered.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-tertiary)', padding: 16, textAlign: 'center' }}>No matches</p>
        ) : filtered.map(u => {
          const sel = selectedId === u.id;
          return (
            <button key={u.id} type="button" aria-pressed={sel} onClick={() => setPicked(u.id)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', border: 'none',
                borderBottom: '1px solid var(--border-light)', cursor: 'pointer', textAlign: 'left',
                background: sel ? 'var(--color-primary-tint)' : 'transparent',
              }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {displayName(u)}
                  {u.id === current?.id && <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-tertiary)', marginLeft: 6 }}>Current</span>}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.email}</div>
              </div>
              {sel && <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-primary)', flexShrink: 0 }} />}
            </button>
          );
        })}
      </div>
      {note && <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 12 }}>{note}</p>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          disabled={!selectedId || (dates ? !dates.ready : !keep && selectedId === current?.id) || mut.isPending}
          onClick={dates ? () => setAsking(true) : submit}>
          <Busy on={mut.isPending} say="Assigning"><UserCheck size={13} /> {submitLabel}</Busy>
        </button>
      </div>
      {asking && dates && <ConfirmDates items={dates.items} cal={dates.cal} onBack={() => setAsking(false)} onYes={submit} />}
    </Modal>
  );
}
