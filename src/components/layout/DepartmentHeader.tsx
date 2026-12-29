import { useRef, type ReactNode, type Ref } from 'react';
import type { ActivityCounts } from '../../services/lead-activity.service';
import './department-header.css';

/**
 * The top of a department page (Sales, Documentation, Process): name, tabs and main button, then one sentence.
 * The same boxes on every tab, so nothing moves. A figure that is not known is left out, never written as 0.
 */
export function DepartmentHeader<V extends string>({ title, tabs = [], view, onView, facts, work, hideWork, taskWord = '', dots, slotRef, children }: {
  title: string;
  tabs?: readonly (readonly [V, string])[];
  view?: V;
  /** `openOn`: the most urgent list, when the Activities tab is lit; undefined = the remembered one. */
  onView?: (view: V, openOn?: string) => void;
  facts: ReactNode[];           // the sentence, before the figures of the activity lists
  work?: ActivityCounts;
  hideWork?: boolean;           // keep those figures out of the sentence
  taskWord?: string;            // "2 tasks overdue" where the page has another kind of overdue too
  dots?: Partial<Record<V, string>>; // a red dot on a tab, and what it means
  slotRef?: Ref<HTMLDivElement>; // where the Activities tab puts its Schedule button
  children?: ReactNode;         // the main button of the other tabs
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const urgent = work?.overdue ? 'OVERDUE' : work?.dueToday ? 'DUE_TODAY' : undefined;
  const go = (v: V) => { if (v !== view) onView?.(v, v === 'activities' ? urgent : undefined); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex(([v]) => v === view), n = tabs.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    go(tabs[to][0]);
    buttons.current[to]?.focus();
  };
  const sentence = [
    ...facts,
    work && !hideWork && <span key="late" className={work.overdue ? 'sh-late' : undefined}>{work.overdue} {taskWord && `${taskWord}${work.overdue === 1 ? '' : 's'} `}overdue</span>,
    work && !hideWork && <span key="today">{work.dueToday} due today</span>,
  ].filter(Boolean);
  return (
    <>
      <div className="sh-top">
        <h1 className="type-h1">{title}</h1>
        {tabs.length > 0 && (
          <div role="tablist" aria-label={`${title} view`} className="sh-tabs" onKeyDown={onKeyDown}>
            {tabs.map(([v, label], i) => (
              <button key={v} ref={el => { buttons.current[i] = el; }} type="button" role="tab" aria-selected={view === v} tabIndex={view === v ? 0 : -1} className="sh-tab" onClick={() => go(v)}>
                {label}
                {v === 'activities' && urgent && <span className={`sh-dot${work?.overdue ? ' sh-dot--late' : ''}`} role="img" aria-label={work?.overdue ? 'has overdue work' : 'has work due today'} />}
                {dots?.[v] && <span className="sh-dot sh-dot--late" role="img" aria-label={dots[v]} />}
              </button>
            ))}
          </div>
        )}
        <div className="sh-main" ref={slotRef}>{children}</div>
      </div>
      <p className="sh-summary" data-testid="department-summary">{sentence.flatMap((part, i) => i ? [' · ', part] : [part])}</p>
    </>
  );
}
