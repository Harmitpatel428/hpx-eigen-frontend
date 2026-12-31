/** Overview: the components of Process that need somebody first. Nothing else on the page waits for its request. */
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { LoadingRows } from '../EmptyState';
import { DueLine } from '../process/DueLine';
import { LoadError } from './OverviewSection';
import { boardKeys, boardService, type BoardParams, type BoardPart } from '../../services/component-board.service';
import { STATE_LABELS } from '../process/ask';
import '../process/deadlines.css'; // the colours of late and due
import './process-components.css';

const ASK: BoardParams = { state: 'open', pageSize: 5 };
const SHOWN = ['late', 'week', 'undated', 'nobody', 'blocked'] as const;

export function ProcessComponents({ ready, all, canAssign }: { /** What stands above it has its height. */ ready: boolean; /** Sees every case; else only the own components. */ all: boolean; canAssign: boolean }) {
  // Asks once everything else on the page has arrived: beside the others, in a large firm it held them up.
  const quiet = useIsFetching() === 0, [mayAsk, setMayAsk] = useState(false);
  if (ready && quiet && !mayAsk) setMayAsk(true);
  const go = useNavigate(), { data, isPending, refetch } = useQuery({ queryKey: boardKeys.board(ASK), queryFn: () => boardService.board(ASK), staleTime: 15_000, enabled: mayAsk });
  if (!ready || data?.oldLists) return null; // this firm does not work with components
  const to = (state?: string) => (all ? `/process?view=tracking${state ? `&state=${state}` : ''}` : `/process${state ? `?status=${state}` : ''}`), c = data?.counts;
  return (
    <section className="attention ct-over" aria-label="Process components">
      <div className="attention-head"><h2 className="overview-title">Process components</h2></div>
      {isPending ? <LoadingRows rows={5} height={44} /> : !data || !c ? <LoadError what="the Process components" onRetry={() => void refetch()} /> : !data.total ? <p className="attention-none">No open components</p> : <>
        <div className="ct-over-counts">
          {SHOWN.filter(s => all || s !== 'nobody').map(s => <Link key={s} to={to(s)} className="stage-pill">{s === 'undated' && !canAssign ? 'Waiting for dates' : STATE_LABELS[s]}<span className={`stage-pill-count${s === 'late' && c[s] ? ' sh-late' : ''}`}>{c[s]}</span></Link>)}
        </div>
        {(data.rows as BoardPart[]).map(r => (
          <button key={r.selectionId} type="button" className="ct-over-row" onClick={() => go(`/process?component=${r.selectionId}`)}>
            <b>{r.componentName}</b><span>{r.case.company || 'Company not set'}</span>{all && <span className={r.assignee ? 'cs-small' : 'ct-nobody'}>{r.assignee?.name ?? 'Nobody'}</span>}
            <DueLine show="words" part={{ processStatus: r.processStatus, deadline: r.deadline, assigned: !!r.assignee }} setsDates={canAssign} />
          </button>
        ))}
        <p className="ct-over-end"><Link to={to()} className="btn btn-secondary">{all ? 'Open tracking' : 'Open my components'}</Link></p>
      </>}
    </section>
  );
}
