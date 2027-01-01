/** The lines of a list of components, in one block for each section. Its heading stays in sight, folds the block, and leads to the others. */
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AlarmClock, CalendarDays, CalendarPlus, CheckCircle2, ChevronDown, CircleAlert, Flag, Hourglass, UserRoundPlus } from 'lucide-react';
import { LoadingRows } from '../EmptyState';
import type { Board, BoardCase, BoardPart } from '../../services/component-board.service';
import { plural } from '../../domain/due';
import { ActionButton } from './ComponentWork';
import { DueLine, StatusTags, stageLine, statusName } from './DueLine';
import { sectionsOf } from './sections';

/** The name, its icon, and a shorter name for the way to it. */
const GROUPS: [string, typeof AlarmClock, string?][] = [
  ['Overdue', CircleAlert], ['Due in 7 days', AlarmClock], ['Nobody assigned', UserRoundPlus], ['Needs dates', CalendarPlus], ['Waiting for the case', Hourglass], ['On track', CalendarDays], ['Completed', CheckCircle2],
  ['All components done, case still open', Flag, 'All components done'],
];
/** Why nobody can work on it yet. */
const WAITS: Record<string, string> = { PENDING_PROCESS_REVIEW: 'Case not accepted yet', RETURNED_TO_DOCUMENTATION: 'With Documentation' };
const works = (r: BoardPart) => r.case.status === 'TRANSFERRED_TO_PROCESS' && r.case.state === 'ACCEPTED' && r.processStatus !== 'COMPLETED';
type Row = BoardPart | BoardCase;
export type Act = (what: 'case' | 'open' | 'assign' | 'dates' | 'change' | 'start', r: Row) => void;

const NOTHING: number[] = [];
const None = () => <span className="ct-nil" aria-hidden="true">–</span>;

/** One line: who, how long and how far, each in its column, and the one thing to do next always in the last. */
const Line = memo(function Line({ r, mine, canAssign, twin, act }: { r: Row; mine: boolean; canAssign: boolean; /** Its case has another of the same name. */ twin: boolean; act: Act }) {
  const company = r.case.company || 'Company not set', part = r.selectionId !== undefined ? r : null, owner = r.selectionId === undefined && r.owner, on = !!part && works(part);
  const waits = WAITS[r.case.status] ?? (part && r.group === 4 ? 'Case not accepted yet' : undefined), name = `${part?.componentName ?? 'case'}, ${company}`, who = part?.assignee, has = !!who && !who.left;
  const changes = on && !!part?.canChangeStatus && (has || !canAssign || !!part.status), starts = on && !!who && !part!.status && !part!.canChangeStatus && part!.processStatus === 'NOT_STARTED';
  const step: [Parameters<Act>[0], string] | null = !on ? ((r.group === 4 || r.group === 7) && !mine ? ['case', 'Open case'] : null)
    : canAssign && !has && !mine ? ['assign', who ? 'Reassign' : 'Assign'] : canAssign && has && !part!.deadline ? ['dates', 'Set dates'] : changes ? ['change', 'Update status'] : null;
  const start = starts && <span onClickCapture={() => act('start', r)}><ActionButton selectionId={part!.selectionId} action="start" name={name} /></span>, word = part && statusName(part);
  const undated = on && !part!.deadline && (canAssign || !has);
  return (
    <div className="ct-row" data-testid="board-row" data-id={r.selectionId}>
      <div className="c-part">{part ? <><button type="button" className="cs-open ct-part" onClick={() => act('open', r)}>{part.componentName}</button>{twin && <span className="cs-small"> {part.policyName}</span>}</> : <span className="cs-small">No components on this case</span>}</div>
      <div className="c-co"><button type="button" className="cs-open ct-co" onClick={() => act('case', r)}>{company}</button></div>
      {!mine && (
        <div className="c-who">
          {!part ? owner ? <span className="cs-small">Case owner: {owner.name}</span> : <None />
            : on && canAssign && has ? <button type="button" className="ct-pick" aria-haspopup="dialog" aria-label={`Reassign ${name}, now with ${who.name}`} onClick={() => act('assign', r)}><span>{who.name}</span><ChevronDown size={14} aria-hidden="true" /></button>
            : !who ? on && !canAssign ? <span>Nobody</span> : <None /> : on && who.left ? <span className="cs-small">{who.name} has left</span> : who.name}
        </div>
      )}
      <div className="c-due">
        {undated || (!part && !waits && r.group !== 6) ? <None />
          : <DueLine show="cells" waits={waits} part={{ processStatus: part?.processStatus, deadline: part?.deadline, result: part?.result, closed: r.case.state === 'COMPLETED' }} setsDates={canAssign} />}
      </div>
      <div className="c-status">
        {changes ? <button type="button" className={`ct-state${part!.status ? '' : ' unset'}`} aria-haspopup="dialog" aria-label={part!.status ? `Change status: ${name}, now ${part!.status.name}` : `Choose status: ${name}. No status yet`} onClick={() => act('change', r)}><span>{part!.status?.name ?? 'No status yet'}</span><ChevronDown size={14} aria-hidden="true" /></button>
          : part?.status ? <span>{part.status.name}</span> : starts && step ? start : on && (who || !canAssign) ? <span>{word === 'Not set' ? 'No status yet' : word}</span> : <None />}
        {part && <StatusTags part={part} />}
        {part?.status?.stage === 'CLAIM' && <span className="cs-small">{stageLine(part)}</span>}
        {part && part.papers.blocked > 0 && <span className="cs-tag" data-tone="bad">{plural(part.papers.blocked, 'paper')} blocked</span>}
        {mine && on && part!.usualNext && <span className="cs-small">Usual next: {part!.usualNext}</span>}
      </div>
      <div className="c-do">{step ? <button type="button" className={`btn ${r.group ? 'btn-secondary' : 'btn-primary'}`} aria-label={`${step[1]}: ${name}`} onClick={() => act(step[0], r)}>{step[1]}</button> : start || null}</div>
    </div>
  );
});

export function ComponentSections({ board, box, mine, canAssign, sorted, folded, stale, onShow, onPage, act }: {
  board: Board; box: RefObject<HTMLDivElement | null>; mine: boolean; canAssign: boolean;
  /** By urgency: only then there are sections. */ sorted: boolean; folded: readonly number[];
  /** The next answer is on its way. */ stale: boolean;
  onShow: (folded: number[], page: number) => void; onPage: (page: number) => void; act: Act;
}) {
  // Where a line stands follows from what the answer left out. That can be less than what is folded: it may be the answer to the question before.
  const { rows, page, pageSize, groups, folded: out = NOTHING } = board, before = (page - 1) * pageSize;
  const sections = useMemo(() => sectionsOf(groups, out, pageSize), [groups, out, pageSize]);
  const twins = useMemo(() => { const n = new Map<string, number>(), key = (r: Row) => JSON.stringify([r.case.id, r.selectionId !== undefined && r.componentName]); for (const r of rows) n.set(key(r), (n.get(key(r)) ?? 0) + 1); return new Set(rows.filter(r => r.selectionId && n.get(key(r))! > 1)); }, [rows]); // ponytail: this page's lines only, so a pair split over two pages stays bare; a flag from the server would end that
  const nameOf = (g: number, short = false) => (g === 3 && !canAssign ? 'Waiting for dates' : (short && GROUPS[g][2]) || GROUPS[g][0]);
  const line = (r: Row) => <Line key={r.selectionId ?? r.case.id} r={r} mine={mine} canAssign={canAssign} twin={twins.has(r)} act={act} />;

  // The heading that has left its place at the top of its block is the one on show.
  const [pinned, setPinned] = useState<number>();
  useEffect(() => {
    const main = box.current?.closest('.app-main'); if (!main) return;
    let tick = 0;
    const look = () => {
      tick = 0;
      const s = [...box.current?.querySelectorAll<HTMLElement>('.ct-sec[data-g]') ?? []].find(s => { const all = s.getBoundingClientRect(), bar = s.firstElementChild!.getBoundingClientRect(); return bar.top > all.top + 2 && bar.bottom < all.bottom - 2; });
      setPinned(s && Number(s.dataset.g));
    };
    const soon = () => { tick ||= requestAnimationFrame(look); };
    soon(); main.addEventListener('scroll', soon, { passive: true }); window.addEventListener('resize', soon);
    return () => { cancelAnimationFrame(tick); main.removeEventListener('scroll', soon); window.removeEventListener('resize', soon); };
  }, [box, board, folded]);

  // Where the keyboard goes next: a heading, perhaps on a page that is still on its way. By then the person may be somewhere else, and is left there.
  const goal = useRef<{ g: number; scroll: boolean; from: Element | null; /** It was there, and the person has scrolled since. */ stay?: boolean }>(undefined), [went, go] = useState(0), [opened, setOpened] = useState<number>();
  useEffect(() => {
    const to = goal.current, at = to && box.current?.querySelector<HTMLElement>(`.ct-sec[data-g="${to.g}"]`), now = document.activeElement;
    if (!stale) goal.current = undefined;
    if (!to || !at || (now !== document.body && now !== to.from)) return;
    const head = at.querySelector<HTMLElement>('.ct-fold')!, r = head.getBoundingClientRect();
    if (!to.stay && (to.scroll || r.bottom < 0 || r.top > window.innerHeight)) at.scrollIntoView?.({ block: 'start' });
    head.focus({ preventScroll: true }); to.scroll = false; to.from = head;
  }, [went, board, stale, box]);
  useEffect(() => {
    const main = box.current?.closest('.app-main'), on = () => { const to = goal.current; if (to && !to.scroll) to.stay = true; };
    main?.addEventListener('wheel', on, { passive: true }); main?.addEventListener('touchmove', on, { passive: true });
    return () => { main?.removeEventListener('wheel', on); main?.removeEventListener('touchmove', on); };
  }, [box]);
  const show = (next: number[], g: number, scroll: boolean) => { goal.current = { g, scroll, from: document.activeElement }; go(n => n + 1); onShow(next, sectionsOf(groups, next, pageSize).find(s => s.g === g)!.page); };
  const [closing, setClosing] = useState<Record<number, Row[]>>({}); // folded already; its lines stay until the block has closed
  if (Object.keys(closing).some(g => !folded.includes(Number(g)))) setClosing(was => Object.fromEntries(Object.entries(was).filter(([g]) => folded.includes(Number(g))))); // opened again meanwhile, by a filter for example
  const closed = (g: number) => setClosing(was => Object.fromEntries(Object.entries(was).filter(([k]) => Number(k) !== g)));
  const fold = (g: number) => {
    if (folded.includes(g)) { closed(g); setOpened(g); return show(folded.filter(x => x !== g), g, false); }
    if ('animate' in Element.prototype && !matchMedia('(prefers-reduced-motion: reduce)').matches) setClosing(was => ({ ...was, [g]: rows.filter(r => r.group === g) }));
    show([...folded, g], g, pinned === g);
  };
  const jump = (g: number) => { if (folded.includes(g)) { closed(g); setOpened(g); } show(folded.filter(x => x !== g), g, true); };

  const shown = sections.filter(s => (out.includes(s.g) ? s.page === page : s.from < before + pageSize && s.from + s.n > before));
  const hidden = sorted ? out.reduce((n, g) => n + (groups[g] ?? 0), 0) : 0, whole = board.total - hidden, bare = board.total - board.components;
  return (
    <div className={`ct-box${mine ? ' mine' : ''}`} ref={box} role="region" aria-label="Components" tabIndex={-1} aria-busy={stale}>
      <div className="ct-head" aria-hidden="true"><span>Component</span><span>Company</span>{!mine && <span>Person</span>}<span>Time left</span><span>Status</span><span>Next step</span></div>
      {!sorted ? <div className="ct-sec"><div className="ct-fit"><div>{rows.map(line)}</div></div></div> : shown.map(({ g, n, from }) => {
        const Icon = GROUPS[g][1], shut = folded.includes(g), goes = shut && !!closing[g], own = goes ? closing[g] : rows.filter(r => r.group === g), first = Math.max(from, before) - from, i = sections.findIndex(s => s.g === g);
        return (
          <div className="ct-sec" key={g} data-g={g} data-pin={pinned === g || undefined}>
            <div className="ct-bar">
              <h2><button type="button" className="ct-fold" aria-expanded={!shut} aria-controls={`ct-sec-${g}`} onClick={() => fold(g)}><ChevronDown size={16} className="ct-chev" aria-hidden="true" /><span className="ct-ico"><Icon size={16} aria-hidden="true" /></span><span className="ct-ttl">{nameOf(g)}</span>{' '}<span className="ct-cnt">{n}</span></button></h2>
              {!shut && own.length > 0 && own.length < n && <span className="ct-some">{first + 1} to {first + own.length} on this page</span>}
              {pinned === g && sections.length > 1 && (
                <nav className="ct-go" aria-label="Go to section">
                  {sections.map((s, k) => { const To = GROUPS[s.g][1]; return k !== i && <button key={s.g} type="button" className="ct-jump" data-g={s.g} data-next={k === (i + 1) % sections.length || undefined} title={nameOf(s.g)} aria-label={`Go to ${nameOf(s.g)}, ${s.n}`} onClick={() => jump(s.g)}><To size={14} aria-hidden="true" /><span>{nameOf(s.g, true)}</span><b>{s.n}</b></button>; })}
                </nav>
              )}
            </div>
            <div className="ct-fit" id={`ct-sec-${g}`} hidden={shut && !goes} data-came={(!shut && opened === g) || undefined} data-goes={goes || undefined} inert={goes} onAnimationEnd={e => { if (goes && e.target === e.currentTarget) closed(g); }}><div>{(!shut || goes) && (own.length ? own.map(line) : <p className="ct-soon">Loading…</p>)}</div></div>
          </div>
        );
      })}
      <div className="ct-foot">
        <span>{rows.length ? `Rows ${before + 1} to ${before + rows.length} of ${whole}` : 'Every section is folded'}{hidden > 0 && rows.length > 0 && `, ${hidden} more in folded sections`}{bare > 0 && board.components > 0 && `. ${plural(board.components, 'component')} and ${plural(bare, 'case')} without components`}</span>
        {whole > pageSize && ([['Previous', page - 1, page > 1], ['Next', page + 1, before + pageSize < whole]] as const).map(([text, to, can]) => (
          <button key={text} type="button" className="btn btn-secondary" disabled={!can || stale} onClick={() => { onPage(to); box.current?.scrollIntoView?.({ block: 'start' }); box.current?.focus({ preventScroll: true }); }}>{text}</button>
        ))}
      </div>
    </div>
  );
}

/** Blocks in the shape of the real ones. */
export const LoadingSections = () => <div className="ct-box ct-wait">{[1, 3, 5].map(n => <div key={n} className="ct-sec"><div className="ct-bar"><span className="sk" style={{ width: 170 }} /></div><LoadingRows rows={n} height={48} /></div>)}</div>;
