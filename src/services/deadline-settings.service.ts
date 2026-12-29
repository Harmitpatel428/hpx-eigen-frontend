import { api } from './api';
import type { OfficeCalendar } from '../types';

export type DeadlinePlace = 'keeperId' | 'deputyId' | 'administratorId';
export interface DeadlineSettings {
  since: string | null;
  today: string;
  open: number;
  /** `able`: still sees every case in both departments. */
  people: Record<DeadlinePlace, { id: string; name: string; able: boolean; holds: number } | null>;
  candidates: { id: string; name: string }[];
  /** Everybody else, with what each lacks. A server not yet updated does not send it. */
  others?: { id: string; name: string; lacks: string[] }[];
  staff: { id: string; name: string }[];
  workingWeekdays: number[];
  safety: OfficeCalendar['safety'];
  holidays: { id: string; date: string; name: string }[];
  years: { year: number; confirmedBy: string | null; confirmedAt: string | null }[];
  leave: { id: string; userId: string; name: string; from: string; to: string }[];
}
type Saved = DeadlineSettings & { /** Components that got a new Holder through this change. */ moved: number };

const URL = '/api/v1/settings/deadlines';
const of = async <T>(answer: Promise<{ data: { data: T } }>): Promise<T> => (await answer).data.data;

/** Every change answers with the whole of the settings, as they stand after it. */
export const deadlineSettingsService = {
  read: () => of<DeadlineSettings>(api.get(URL)),
  switchOn: () => of<Saved>(api.post(`${URL}/on`)),
  people: (ids: Record<DeadlinePlace, string>) => of<Saved>(api.put(`${URL}/people`, ids)),
  officeDays: (workingWeekdays: number[]) => of<Saved>(api.put(`${URL}/office-days`, { workingWeekdays })),
  safetyDays: (suggested: number, minimum: number) => of<Saved>(api.put(`${URL}/safety-days`, { suggested, minimum })),
  addHoliday: (date: string, name: string) => of<Saved>(api.post(`${URL}/holidays`, { date, name })),
  removeHoliday: (id: string) => of<Saved>(api.delete(`${URL}/holidays/${id}`)),
  confirmYear: (year: number) => of<Saved>(api.post(`${URL}/years/${year}/confirm`)),
  addLeave: (userId: string, from: string, to: string) => of<Saved>(api.post(`${URL}/leave`, { userId, from, to })),
  endLeave: (id: string) => of<Saved>(api.post(`${URL}/leave/${id}/end`)),
};
