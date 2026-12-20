import { formatDateDMY } from '../../utils/crm';

export function formatScheduled(iso: string | null, eventIso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const dDay = new Date(d); dDay.setHours(0, 0, 0, 0);
  const isDateOnly = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  const timeFmt: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  // Date-only scheduledAt → show the event creation time instead (when the update happened)
  const time = !isDateOnly
    ? ' · ' + d.toLocaleTimeString([], timeFmt)
    : eventIso
      ? ' · ' + new Date(eventIso).toLocaleTimeString([], timeFmt)
      : '';
  if (dDay.getTime() === today.getTime())    return `Today${time}`;
  if (dDay.getTime() === tomorrow.getTime()) return `Tomorrow${time}`;
  return formatDateDMY(d, { utc: isDateOnly }) + time;
}
