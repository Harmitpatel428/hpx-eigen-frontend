import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, ChevronDown, ChevronUp, Pencil } from 'lucide-react';
import { LoadingRows, NotLoaded } from '../../components/EmptyState';
import { toast } from '../../components/notifications/notify';
import { Foot, Frame } from '../../components/process/StatusWindows';
import { plural } from '../../domain/due';
import { invalidateComponentData } from '../../services/process.service';
import { statusListsKey, statusListsService as api, type SetupStatus, type StatusInput, type StatusList, type StatusSetup } from '../../services/status-lists.service';
import { extractApiError } from '../../utils/extractApiError';
import '../../components/process/component-status.css';

const MOST = 80;
const STAGES = [['APPLICATION', 'Application'], ['CLAIM', 'Claim']] as const;
const statuses = (n: number) => (n === 1 ? '1 status' : `${n} statuses`);
type Window = { is: 'status'; status: SetupStatus | null } | { is: 'name'; list: StatusList | null } | { is: 'swap'; to: StatusList; hit: number; run: () => Promise<StatusSetup> } | { is: 'archive' } | { is: 'refused'; text: ReactNode };

/** Settings of the firm: which statuses a component can have, and which list each component uses. */
export function StatusListsEditor({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: statusListsKey, queryFn: api.get, staleTime: 0 }); // components and their work change elsewhere
  const [chosen, setChosen] = useState<string | null>(null), [win, setWin] = useState<Window | null>(null);
  const mut = useMutation({
    mutationFn: ({ run }: { run: () => Promise<StatusSetup>; say?: string }) => run(),
    onSuccess: (d, { say }) => { qc.setQueryData(statusListsKey, d); setWin(null); if (say) toast.success(say); void invalidateComponentData(qc); },
    onError: e => {
      const { status, message } = extractApiError(e);
      if (status && status < 500) void qc.invalidateQueries({ queryKey: statusListsKey });
      if (!win) toast.error(status && status < 500 ? message : 'This could not be saved. Check your connection, then try again.');
    },
  });
  if (q.isLoading) return <LoadingRows rows={5} />;
  if (!q.data) return <NotLoaded what="statuses" error={q.error} again={() => void q.refetch()} />;

  const { lists, components } = q.data, dflt = lists.find(l => l.isDefault), list = lists.find(l => l.id === chosen) ?? dflt ?? lists[0];
  const save = (run: () => Promise<StatusSetup>, say?: string) => { if (!mut.isPending) mut.mutate({ run, say }); };
  const open = (w: Window) => { mut.reset(); setWin(w); };
  const usesOf = (l: StatusList) => components.filter(c => (c.listId ? c.listId === l.id : l.isDefault));
  const sum = (cs: typeof components, k: 'inWork' | 'withStatus') => cs.reduce((n, c) => n + c[k], 0);
  const error = mut.isError ? (({ status, message }) => (status && status < 500 ? message : 'This could not be saved. Check your connection, then try again.'))(extractApiError(mut.error)) : null;

  const move = (s: SetupStatus, by: -1 | 1) => {
    const peers = list!.statuses.filter(x => x.stage === s.stage), other = peers[peers.indexOf(s) + by];
    save(() => api.order(list!.id, list!.statuses.map(x => (x === s ? other.id : x === other ? s.id : x.id))));
  };
  const flags = (l: StatusList, s: SetupStatus) => [
    s.autoNextId && `Moves on by itself to ${l.statuses.find(x => x.id === s.autoNextId)?.name}`, s.startsNextCycle && 'Starts the next claim cycle',
    s.finishes && 'Completes the component', s.archived && 'Archived: kept where it is used, no longer offered',
  ].filter(Boolean).join('. ');
  const archiveList = (l: StatusList) => {
    const own = components.filter(c => c.listId === l.id);
    open(l.isDefault ? { is: 'refused', text: 'It is the default list. Make another list the default first.' }
      : own.length ? { is: 'refused', text: <>These components use it: <b>{own.map(c => `${c.name} (${c.policyName})`).join(', ')}</b>. Give them another list first.</> } : { is: 'archive' });
  };
  const icon = (label: string, I: typeof Pencil, onClick: () => void, off = false) => (
    <button type="button" className="btn-icon" aria-label={label} title={label} disabled={off || mut.isPending} onClick={onClick}><I size={16} aria-hidden="true" /></button>
  );

  return (
    <div className="cs-setup">
      <div className="cs-setup-two">
        <div>
          <div className="cs-lists">
            {lists.map(l => {
              const inWork = sum(usesOf(l), 'inWork');
              return (
                <button key={l.id} type="button" aria-pressed={l === list} onClick={() => setChosen(l.id)}>
                  <b>{l.name}</b>
                  <div className="cs-small">{l.isDefault && 'Default · '}{statuses(l.statuses.filter(s => !s.archived).length)} · {inWork ? `${plural(inWork, 'component')} in work` : 'not in use'}</div>
                </button>
              );
            })}
          </div>
          {canManage && <button type="button" className="btn btn-secondary" style={{ marginTop: 10 }} onClick={() => open({ is: 'name', list: null })}>New list</button>}
        </div>
        {list && (
          <section aria-label={list.name}>
            <h3>{list.name}</h3>
            <p className="cs-small" style={{ margin: '4px 0 10px' }}>
              {list.isDefault ? 'The default: every component without its own list uses it.' : usesOf(list).length ? `Used by ${usesOf(list).map(c => c.name).join(', ')}.` : 'No component uses this list.'}
            </p>
            {canManage && (
              <div className="cs-bar">
                <button type="button" className="btn btn-primary" onClick={() => open({ is: 'status', status: null })}>Add status</button>
                {!list.isDefault && <button type="button" className="btn btn-secondary" onClick={() => open({ is: 'swap', to: list, hit: sum(components.filter(c => !c.listId), 'withStatus'), run: () => api.updateList(list.id, { isDefault: true }) })}>Make default</button>}
                <button type="button" className="btn btn-ghost" onClick={() => open({ is: 'name', list })}>Rename</button>
                <button type="button" className="btn btn-ghost" onClick={() => archiveList(list)}>Archive list</button>
              </div>
            )}
            {STAGES.map(([stage, label]) => {
              const rows = list.statuses.filter(s => s.stage === stage);
              return (
                <div key={stage}>
                  <h4 className="cs-group">{label}<span>{rows.filter(s => !s.archived).length}</span></h4>
                  {!rows.length && <p className="cs-small" style={{ padding: '10px 0' }}>No status in this stage yet.</p>}
                  {rows.map((s, i) => (
                    <div key={s.id} className="cs-srow" data-off={s.archived || undefined} data-testid="status-row">
                      <span>{list.statuses.indexOf(s) + 1}</span>
                      <div><b>{s.name}</b>{flags(list, s) && <div className="cs-small">{flags(list, s)}</div>}</div>
                      {canManage && (
                        <div>
                          {icon(`Move ${s.name} up`, ChevronUp, () => move(s, -1), i === 0)}
                          {icon(`Move ${s.name} down`, ChevronDown, () => move(s, 1), i === rows.length - 1)}
                          {icon(`Edit ${s.name}`, Pencil, () => open({ is: 'status', status: s }))}
                          {icon(`${s.archived ? 'Bring back' : 'Archive'} ${s.name}`, s.archived ? ArchiveRestore : Archive, () => save(() => api.updateStatus(list.id, s.id, { archived: !s.archived }), s.archived ? 'Status is offered again' : 'Status archived'))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </section>
        )}
      </div>

      <section style={{ marginTop: 44 }}>
        <h3>Which list each component uses</h3>
        <p className="cs-small" style={{ margin: '4px 0 8px' }}>Only the components in work are counted.</p>
        {!components.length && <p className="cs-small">Your case types have no components yet.</p>}
        {components.map(c => (
          <div key={c.id} className="cs-use">
            <div><b style={{ fontWeight: 500 }}>{c.name}</b><div className="cs-small">{c.policyName} · {c.inWork} in work{c.off && ' · no longer offered on new cases'}</div></div>
            {canManage ? (
              <select className="input" aria-label={`List for ${c.name}, ${c.policyName}`} value={c.listId ?? ''} disabled={mut.isPending} onChange={e => {
                const id = e.target.value || null, to = lists.find(l => l.id === id) ?? dflt, was = lists.find(l => l.id === c.listId) ?? dflt, run = () => api.useList(c.id, id);
                if (to) { if (to === was) save(run, 'Saved'); else open({ is: 'swap', to, hit: c.withStatus, run }); }
              }}>
                <option value="">Default{dflt && ` (${dflt.name})`}</option>
                {lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            ) : <span className="cs-small">{lists.find(l => l.id === c.listId)?.name ?? `Default${dflt ? ` (${dflt.name})` : ''}`}</span>}
          </div>
        ))}
      </section>

      {win?.is === 'status' && list && <StatusForm list={list} status={win.status} error={error} busy={mut.isPending} onClose={() => setWin(null)}
        onSave={v => save(() => (win.status ? api.updateStatus(list.id, win.status.id, v) : api.addStatus(list.id, v)), win.status ? 'Status saved' : 'Status added')} />}
      {win?.is === 'name' && <NameForm list={win.list} error={error} busy={mut.isPending} onClose={() => setWin(null)}
        onSave={name => save(async () => {
          if (win.list) return api.updateList(win.list.id, { name });
          const d = await api.createList(name); setChosen(d.lists.find(l => !lists.some(x => x.id === l.id))?.id ?? null); return d;
        }, win.list ? 'List renamed' : 'List added')} />}
      {win?.is === 'swap' && (
        <Frame title="Change the list?" error={error} onClose={() => setWin(null)} foot={<Foot label="Change list" busy={mut.isPending} onCancel={() => setWin(null)} onGo={() => save(win.run, 'List changed')} />}>
          <p>The new list is <b>{win.to.name}</b>.</p>
          <p className="cs-facts">{win.hit ? `${plural(win.hit, 'component')} in work ${win.hit === 1 ? 'keeps its' : 'keep their'} present status, marked “Old list”. The next change offers only the new list. Nothing is moved or guessed.` : 'No component in work is affected.'}</p>
        </Frame>
      )}
      {win?.is === 'archive' && list && (
        <Frame title="Archive this list?" error={error} onClose={() => setWin(null)} foot={<Foot label="Archive list" busy={mut.isPending} onCancel={() => setWin(null)} onGo={() => save(() => api.updateList(list.id, { archived: true }), 'List archived')} />}>
          <p><b>{list.name}</b> can no longer be chosen. Components that still show one of its statuses keep it.</p>
        </Frame>
      )}
      {win?.is === 'refused' && (
        <Frame title="This list cannot be archived" onClose={() => setWin(null)} foot={<div className="cs-foot"><button type="button" className="btn btn-primary" onClick={() => setWin(null)}>OK</button></div>}><p>{win.text}</p></Frame>
      )}
    </div>
  );
}

function StatusForm({ list, status, error, busy, onClose, onSave }: { list: StatusList; status: SetupStatus | null; error: ReactNode; busy: boolean; onClose: () => void; onSave: (v: StatusInput) => void }) {
  const [v, setV] = useState<StatusInput>({ name: status?.name ?? '', stage: status?.stage ?? 'APPLICATION', autoNextId: status?.autoNextId ?? null, startsNextCycle: status?.startsNextCycle ?? false, finishes: status?.finishes ?? false });
  const set = (change: Partial<StatusInput>) => setV(old => ({ ...old, ...change })), to = list.statuses.find(s => s.id === v.autoNextId);
  return (
    <Frame title={status ? 'Edit status' : 'Add status'} about={list.name} error={error} onClose={onClose} foot={<Foot label={status ? 'Save' : 'Add status'} busy={busy} off={!v.name.trim()} onCancel={onClose} onGo={() => onSave({ ...v, name: v.name.trim() })} />}>
      <label className="cs-field">Name<input className="input" maxLength={MOST} value={v.name} onChange={e => set({ name: e.target.value })} /><small>{v.name.length} of {MOST} characters</small></label>
      <label className="cs-field">Stage<select className="input" value={v.stage} onChange={e => set({ stage: e.target.value as StatusInput['stage'] })}>{STAGES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="cs-field">After it is saved
        <select className="input" value={v.autoNextId ?? ''} onChange={e => set({ autoNextId: e.target.value || null })}>
          <option value="">Stay on this status</option>
          {list.statuses.filter(s => (!s.archived || s.id === v.autoNextId) && s.id !== status?.id).map(s => <option key={s.id} value={s.id}>Move by itself to {s.name} ({s.stage === 'CLAIM' ? 'Claim' : 'Application'})</option>)}
        </select>
        {to && <small>Next: {to.name}</small>}
      </label>
      <label className="cs-opt"><input type="checkbox" checked={v.startsNextCycle} onChange={e => set({ startsNextCycle: e.target.checked })} /><span>Starts the next claim cycle<small>Closes the current dates. The person saving it must confirm.</small></span></label>
      <label className="cs-opt"><input type="checkbox" checked={v.finishes} onChange={e => set({ finishes: e.target.checked })} /><span>Completes the component</span></label>
    </Frame>
  );
}

function NameForm({ list, error, busy, onClose, onSave }: { list: StatusList | null; error: ReactNode; busy: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(list?.name ?? '');
  return (
    <Frame title={list ? 'Rename list' : 'New list'} error={error} onClose={onClose} foot={<Foot label={list ? 'Save' : 'Add list'} busy={busy} off={!name.trim()} onCancel={onClose} onGo={() => onSave(name.trim())} />}>
      <label className="cs-field">Name<input className="input" maxLength={MOST} value={name} onChange={e => setName(e.target.value)} /><small>{list ? `${name.length} of ${MOST} characters` : 'It starts empty. Add its statuses, then choose it for a component.'}</small></label>
    </Frame>
  );
}
