/** Process > Tracking: how the work stands, by employee and by component. Every number opens its lines. */
import { useQuery } from '@tanstack/react-query';
import { EmptyState, LoadingRows, NotLoaded } from '../EmptyState';
import { boardKeys, boardService, type BoardCounts, type BoardState } from '../../services/component-board.service';
import { STATE_LABELS, type Ask } from './ask';
import './process-tracking.css';

const COLUMNS = ['open', 'late', 'week', 'undated', 'nobody', 'blocked', 'recent'] as const satisfies BoardState[];
export type Show = Pick<Ask, 'state' | 'who' | 'part'>;
export type By = 'people' | 'components';

export function ProcessTracking({ by, onBy, back, onShow }: { by: By; onBy: (b: By) => void; /** Somebody comes back from a list: the keyboard goes on from here. */ back: boolean; onShow: (s: Show) => void }) {
  const people = by === 'people';
  const { data, isLoading, error, refetch } = useQuery({ queryKey: boardKeys.tracking(), queryFn: () => boardService.tracking(), staleTime: 15_000 });
  const t = data && !data.oldLists ? data : undefined, columns = COLUMNS.filter(k => !people || k !== 'nobody');
  const cells = (row: BoardCounts, name: string, show: Show) => columns.map(k => (
    <td key={k}>{row[k] ? <button type="button" className={`ct-num${k === 'late' ? ' late' : k === 'week' ? ' warn' : ''}`} data-l={STATE_LABELS[k]} aria-label={`${name}, ${STATE_LABELS[k]}: ${row[k]}. Show them`} onClick={() => onShow({ ...show, state: k })}>{row[k]}</button> : <span className="ct-zero">0</span>}</td>
  ));
  return (
    <>
      <div className="ct-switch" role="group" aria-label="Show by">
        {([['people', 'By employee'], ['components', 'By component']] as const).map(([k, label]) => <button key={k} type="button" autoFocus={back && by === k} aria-pressed={by === k} onClick={() => onBy(k)}>{label}</button>)}
      </div>
      {isLoading ? <LoadingRows rows={6} height={44} /> : !t ? <NotLoaded what="figures" error={error} again={() => void refetch()} />
        : !t.total.n ? <EmptyState title="Nothing to track yet">Figures appear when Documentation hands a case over to Process.</EmptyState> : <>
        <table className="ct-table">
          <thead><tr><th scope="col">{people ? 'Employee' : 'Component'}</th>{columns.map(k => <th key={k} scope="col">{STATE_LABELS[k]}</th>)}</tr></thead>
          <tbody>
            <tr className="all"><th scope="row">All</th>{cells(t.total, 'All', {})}</tr>
            {people ? t.people.map(p => <tr key={p.key ?? ''}><th scope="row" className={p.key ? undefined : 'ct-nobody'}>{p.key ? p.name : 'Nobody assigned'}{p.left && p.open > 0 && <div className="cs-small cs-late">Needs reassignment</div>}</th>{cells(p, p.key ? p.name : 'Nobody assigned', { who: { id: p.key, name: p.name } })}</tr>)
              : t.components.map(c => <tr key={c.key}><th scope="row">{c.name}<div className="cs-small">{c.note}</div></th>{cells(c, `${c.name}, ${c.note}`, { part: { id: c.key, name: c.name } })}</tr>)}
          </tbody>
        </table>
        <p className="ct-note">Press a number to see its components. A component can stand in two columns, for example overdue and blocked.{t.total.waiting > 0 && ` ${t.total.waiting} more ${t.total.waiting === 1 ? 'waits in a case that is' : 'wait in cases that are'} not with Process now.`}</p>
      </>}
    </>
  );
}
