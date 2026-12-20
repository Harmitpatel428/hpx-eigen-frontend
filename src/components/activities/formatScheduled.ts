import { formatDateDMY } from '../../utils/crm';

/** Date-only scheduledAt values are stored as UTC midnight. */
export function isDateOnlyInstant(iso: string | Date): boolean {
  const d = new Date(iso);
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
}

export function formatScheduled(iso: string | null, eventIso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const dDay = new Date(d); dDay.setHours(0, 0, 0, 0);
  const isDateOnly = isDateOnlyInstant(d);
  const timeFmt: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  // Date-only scheduledAt → show the event creation time instead (when the update happened)
  const time = !isDateOnly
    ? ' · ' + d.toLocaleTimeString('en-IN', timeFmt)
    : eventIso
      ? ' · ' + new Date(eventIso).toLocaleTimeString('en-IN', timeFmt)
      : '';
  if (dDay.getTime() === today.getTime())    return `Today${time}`;
  if (dDay.getTime() === tomorrow.getTime()) return `Tomorrow${time}`;
  return formatDateDMY(d, { utc: isDateOnly }) + time;
}
