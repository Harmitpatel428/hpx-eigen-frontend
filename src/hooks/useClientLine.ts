import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get } from '../auth/services/api';
import { documentationService } from '../services/documentation.service';
import { leadActivityService } from '../services/lead-activity.service';
import { processService } from '../services/process.service';
import { stageLabel } from '../domain/leadStage';
import { toast } from '../components/notifications/notify';
import { formatDateDMY, formatNumber } from '../utils/crm';
import type { LeadStage } from '../types';

export type LineDept = 'Sales' | 'Documentation' | 'Process';
export interface NextStep { subject: string; due: string; dateOnly: boolean }
export interface LineClient { id: string; name: string; dept: LineDept; stage: string | null; caseId: string | null; late: number; next: NextStep | null; /** Expected value of an open deal; 0 = none entered, or not for this user to see. */ value: number }
/** Clients counted instead of drawn (above 150). `at`: how many drawn clients stand before them. */
export interface LineGroup { dept: LineDept; stage: string | null; at: number; count: number; late: number; weight: number; value: number }
export interface OverdueItem {
  /** null: the follow-up date has no open task behind it. */
  id: string | null; dept: LineDept; clientId: string; caseId: string | null; name: string;
  subject: string; due: string; dateOnly: boolean; daysLate: number;
  /** Stays overdue until the client has a new date. */
  needsDate: boolean;
}
/** GET /dashboard/line — needs lead:view, doc:view or process:view, and returns only what those allow. */
export interface ClientLineData {
  departments: LineDept[]; total: number; late: number; /** Pipeline value held by overdue clients. */ valueLate: number; clients: LineClient[]; groups: LineGroup[];
  nextUp: LineClient | null; overdue: { total: number; items: OverdueItem[] };
}

/** What weighs on the line: how long clients have waited, or what their open deals are worth. */
export type LineView = 'waiting' | 'value';
/** False while no open deal has a value, or the user may not see sales figures. */
export const hasValue = (d?: ClientLineData) => !!d && (d.clients.some(c => c.value > 0) || d.groups.some(g => g.value > 0));

export const plural = (n: number, one: string) => `${formatNumber(n)} ${n === 1 ? one : `${one}s`}`;
export const daysLateText = (n: number) => `${plural(n, 'day')} late`;
export const dueText = (s: { due: string; dateOnly: boolean }) => formatDateDMY(s.due, { utc: s.dateOnly });
/** The server titles a planned follow-up "Follow-up scheduled", which next to "days late" sounds handled. */
export const subjectText = (s: string) => (s === 'Follow-up scheduled' ? 'Follow-up' : s);
export const itemKey = (i: OverdueItem) => i.id ?? `${i.dept}:${i.clientId}`;

/** The client's own record. */
export const recordPath = (dept: LineDept, clientId: string, caseId: string | null) =>
  dept === 'Sales' ? `/leads?leadId=${clientId}` : `/${dept.toLowerCase()}?caseId=${caseId}`;

const CASE_STAGES: Record<string, string> = {
  INCOMING: 'Incoming', ACTIVE: 'Active', DOCUMENTATION_READY: 'Ready', RETURNED_TO_DOCUMENTATION: 'Returned by Process',
  PENDING_PROCESS_REVIEW: 'With Process', TRANSFERRED_TO_PROCESS: 'In progress',
};
export const lineStage = (dept: LineDept, stage: string | null) =>
  dept === 'Sales' ? stageLabel(stage as LeadStage)
    : dept === 'Process' && stage === 'PENDING_PROCESS_REVIEW' ? 'Incoming'
      : stage ? CASE_STAGES[stage] ?? stage : 'Closed';

/** The data as it stands once these follow-ups are done. */
export function withoutDone(data: ClientLineData, done: ReadonlyMap<string, string | undefined>): ClientLineData {
  const removed = data.overdue.items.filter(i => done.has(itemKey(i)));
  if (removed.length === 0) return data;
  const items = data.overdue.items.filter(i => !done.has(itemKey(i)));
  let cleared = 0, valueCleared = 0;
  const clients = data.clients.map(c => {
    const mine = removed.filter(i => i.clientId === c.id);
    if (mine.length === 0) return c;
    const left = items.filter(i => i.clientId === c.id); // oldest first
    if (left.length) return { ...c, late: left[0].daysLate, next: left[0] };
    if (c.late) { cleared++; valueCleared += c.value; }
    const date = mine.map(i => done.get(itemKey(i))).find(Boolean);
    return { ...c, late: 0, next: date ? { subject: 'Follow-up', due: date, dateOnly: true } : null };
  });
  return { ...data, clients, late: data.late - cleared, valueLate: data.valueLate - valueCleared, overdue: { total: data.overdue.total - removed.length, items } };
}

const complete = (i: OverdueItem, date?: string): Promise<unknown> => {
  const opts = date ? { nextFollowUp: date } : undefined;
  if (i.dept === 'Documentation') return documentationService.completeActivity(i.id!, opts);
  if (i.dept === 'Process') return processService.completeActivity(i.id!, opts);
  return i.id
    ? leadActivityService.markComplete(i.id, opts)
    : leadActivityService.create({ leadId: i.clientId, type: 'FOLLOW_UP_SCHEDULED', subject: 'Follow-up scheduled', scheduledAt: date });
};
const STALE: Record<LineDept, string[]> = {
  Sales: ['leads', 'lead-activities'], Documentation: ['doc-activities'], Process: ['process-activities-global', 'process-activities'],
};

export function useClientLine(enabled: boolean) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['dashboard', 'line'], queryFn: () => get<ClientLineData>('/api/v1/dashboard/line'), enabled,
    staleTime: 0, // a client handled elsewhere is off the list as soon as the page opens again
  });
  // Done follow-ups leave at once and come back only if the save fails, so parallel saves never undo each other.
  const [done, setDone] = useState<ReadonlyMap<string, string | undefined>>(new Map());
  const data = useMemo(() => query.data && withoutDone(query.data, done), [query.data, done]);

  const markDone = useCallback(async (item: OverdueItem, date?: string) => {
    const key = itemKey(item);
    setDone(d => new Map(d).set(key, date));
    try {
      await complete(item, date);
      [['dashboard'], ...STALE[item.dept].map(k => [k])].forEach(queryKey => { void qc.invalidateQueries({ queryKey }); });
    } catch {
      setDone(d => { const n = new Map(d); n.delete(key); return n; });
      toast.error(`The follow-up with ${item.name} was not saved. It is back on the list.`);
    }
  }, [qc]);

  return { query, data, done, markDone };
}
