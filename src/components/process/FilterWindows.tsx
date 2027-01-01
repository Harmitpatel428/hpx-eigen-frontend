/** A person's own filters: make, rename, delete and arrange them. Fetched when one of these windows opens. */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Modal } from '../Modal';
import { LoadingRows, NotLoaded } from '../EmptyState';
import { toast } from '../notifications/notify';
import { boardKeys, boardService, type FilterRule, type OwnFilter } from '../../services/component-board.service';
import { plural } from '../../domain/due';
import { extractApiError } from '../../utils/extractApiError';
import type { FilterWindow } from './ComponentBoard';
import './filter-windows.css';
import { focusFirst } from './focusFirst';

const clean = (v: string) => v.trim().replace(/\s+/g, ' '), low = (v: string) => clean(v).toLowerCase();
const inWords = (v: string) => v.split(',').map(clean).filter((w, i, all) => w && all.findIndex(o => low(o) === low(w)) === i);

interface Props { open: FilterWindow; filters: OwnFilter[]; mine: boolean; onOpen: (w: FilterWindow | null) => void; onClose: () => void; onSaved: (id: string) => void; onDeleted: (id: string) => void }

export function FilterWindows(p: Props) {
  return p.open.what === 'edit' ? <EditFilter key={p.open.filter?.id} {...p} filter={p.open.filter} /> : <Arrange {...p} />;
}

const useAgain = () => { const qc = useQueryClient(); return () => qc.invalidateQueries({ queryKey: ['process-board'] }); };
const refused = (again: () => unknown) => (e: unknown) => { toast.error(extractApiError(e).message); void again(); };

function EditFilter({ filter, filters, mine, onClose, onSaved }: Props & { filter?: OwnFilter }) {
  const again = useAgain();
  const [name, setName] = useState(filter?.name ?? ''), [text, setText] = useState(filter?.words.join(', ') ?? ''), [picks, setPicks] = useState(() => new Set(filter?.picks)), [touched, setTouched] = useState(false);
  const all = useQuery({ queryKey: boardKeys.filterNames(), queryFn: () => boardService.filterNames(), staleTime: 60_000 });
  const rule: FilterRule = { name: clean(name), words: inWords(text), picks: [...picks] }, asked = JSON.stringify(rule);
  const looks = rule.words.length || rule.picks.length ? rule.words : [rule.name].filter(Boolean), empty = !looks.length && !rule.picks.length;
  const [tried, setTried] = useState(asked); // 0.4 seconds after the last key
  useEffect(() => { const t = setTimeout(() => setTried(asked), 400); return () => clearTimeout(t); }, [asked]);
  const found = useQuery({ queryKey: ['process-filter-try', mine, tried], queryFn: () => boardService.tryFilter(JSON.parse(tried) as FilterRule, mine), enabled: !empty, staleTime: 15_000, retry: false });
  const twin = filters.find(f => f.id !== filter?.id && low(f.name) === low(name)), wrong = twin ? `You already have a filter called “${twin.name}”.` : touched && !rule.name ? 'Enter a name.' : null;
  const save = useMutation({
    mutationFn: () => boardService.saveFilter(filter?.id, rule),
    onSuccess: async f => { toast.success('Filter saved'); await again(); if (!filter) onSaved(f.id); onClose(); },
    onError: refused(again),
  });
  const ready = !!rule.name && !twin && !save.isPending, groups = [...new Set(all.data?.map(c => c.policyName))];
  const live = empty ? 'What it finds shows here while you type.' : tried !== asked || found.isLoading ? 'Looking…' : found.isError ? extractApiError(found.error).message
    : found.data?.components ? `Finds ${plural(found.data.components, 'component')} in ${plural(found.data.cases, 'case')} now: ${found.data.names.join(', ')}.`
    : looks.length ? `Finds nothing now. No component or policy on ${mine ? 'your list' : 'a case'} contains ${looks.map(w => `“${w}”`).join(' or ')}. Write the component’s name, or tick it above.` : 'Finds nothing now. The ticked components are on no case yet.';
  return (
    <Modal isOpen onClose={onClose} title={filter ? 'Edit filter' : 'New filter'} footer={(
      <div className="ct-ends"><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="own-filter" className="btn btn-primary" disabled={!ready}>{filter ? 'Save filter' : 'Create filter'}</button></div>
    )}>
      <form id="own-filter" onSubmit={e => { e.preventDefault(); if (ready) save.mutate(); }}>
        <label className="ct-f">Name
          <input className="input" ref={focusFirst} maxLength={40} value={name} placeholder="For example Harmit" aria-invalid={!!wrong} aria-describedby="own-filter-name" onChange={e => { setName(e.target.value); setTouched(true); }} />
        </label>
        <p id="own-filter-name" className={`ct-fs${wrong ? ' bad' : ''}`} role={wrong ? 'alert' : undefined}>{wrong ?? 'Only you see your filters.'}</p>
        <label className="ct-f">Words to look for
          <input className="input" value={text} placeholder="The name of the filter" aria-describedby="own-filter-words" onChange={e => setText(e.target.value)} />
        </label>
        <p id="own-filter-words" className="ct-fs">Put a comma between them. A component is shown when its name or its policy contains one of them. Components added later are found too.</p>
        <fieldset className="ct-f"><legend>Or tick components yourself</legend>
          {all.isLoading ? <LoadingRows rows={3} /> : !all.data ? <NotLoaded what="components" error={all.error} again={() => void all.refetch()} /> : (
            <div className="ct-picks" tabIndex={0} role="group" aria-label="Components">
              {groups.map(g => <div key={g}><b>{g}</b>{all.data.filter(c => c.policyName === g).map(c => (
                <label key={c.id}><input type="checkbox" checked={picks.has(c.id)} onChange={e => setPicks(was => { const s = new Set(was); if (e.target.checked) s.add(c.id); else s.delete(c.id); return s; })} />{c.name}</label>
              ))}</div>)}
              {!groups.length && <p className="ct-fs">No policy has components yet.</p>}
            </div>
          )}
        </fieldset>
        <p className="ct-live" role="status" data-none={!empty && tried === asked && found.data?.components === 0}>{live}</p>
      </form>
    </Modal>
  );
}

function Arrange({ filters, onOpen, onClose, onDeleted }: Props) {
  const again = useAgain(), [killing, setKilling] = useState<OwnFilter | null>(null);
  const names = useQuery({ queryKey: boardKeys.filterNames(), queryFn: () => boardService.filterNames(), staleTime: 60_000 });
  const order = useMutation({ mutationFn: (ids: string[]) => boardService.orderFilters(ids), onSuccess: again, onError: refused(again) });
  const kill = useMutation({ mutationFn: (id: string) => boardService.deleteFilter(id), onSuccess: async (_, id) => { toast.success('Filter deleted'); setKilling(null); onDeleted(id); await again(); }, onError: refused(again) });
  // The new order shows at once; the server's answer then takes its place.
  const list = order.isPending ? order.variables.map(id => filters.find(f => f.id === id)!).filter(Boolean) : filters;
  const move = (i: number, by: number) => { const ids = list.map(f => f.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; order.mutate(ids); };
  const looksFor = (f: OwnFilter) => [...(f.words.length || f.picks.length ? f.words : [f.name]), ...f.picks.map(id => names.data?.find(n => n.id === id)?.name).filter(Boolean)].join(', ');
  if (killing) return (
    <Modal isOpen onClose={() => setKilling(null)} title="Delete this filter?" size="sm" footer={<div className="ct-ends"><button type="button" className="btn btn-secondary" onClick={() => setKilling(null)}>Cancel</button><button type="button" className="btn btn-primary" disabled={kill.isPending} onClick={() => kill.mutate(killing.id)}>Delete filter</button></div>}>
      <p style={{ fontSize: 14 }}><b>{killing.name}</b> disappears from your page. No component is touched.</p>
    </Modal>
  );
  return (
    <Modal isOpen onClose={onClose} title="My filters" footer={<div className="ct-ends"><button type="button" className="btn btn-secondary" onClick={onClose}>Close</button></div>}>
      {!list.length ? <p className="ct-fs">You have no filters.</p> : list.map((f, i) => (
        <div key={f.id} className="ct-mine">
          <div><b>{f.name}</b><p className="ct-fs">{looksFor(f)}</p></div>
          <button type="button" className="ct-ib" aria-label={`Move ${f.name} up`} disabled={!i || order.isPending} onClick={() => move(i, -1)}><ChevronDown size={16} style={{ rotate: '180deg' }} /></button>
          <button type="button" className="ct-ib" aria-label={`Move ${f.name} down`} disabled={i === list.length - 1 || order.isPending} onClick={() => move(i, 1)}><ChevronDown size={16} /></button>
          <button type="button" className="btn btn-secondary" aria-label={`Edit ${f.name}`} onClick={() => onOpen({ what: 'edit', filter: f })}>Edit</button>
          <button type="button" className="btn btn-ghost" aria-label={`Delete ${f.name}`} onClick={() => setKilling(f)}>Delete</button>
        </div>
      ))}
    </Modal>
  );
}
