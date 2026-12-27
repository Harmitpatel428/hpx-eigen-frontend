import { isAxiosError } from 'axios';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/public';
import type { Firm } from '../../auth/session';
import { parse, SAY } from '../../domain/identity';
import { Refused, refusal } from '../../forms/refused';
import type { PortalFirm } from '../../portal/FileView';
import { api } from '../../services/api';

/** The whole firm record, as its administrators edit it. */
export interface FirmRecord extends Firm {
  contact: PortalFirm['contact'];
  portal: { open: boolean; showExpected: boolean; showDocuments: boolean; showUpdates: boolean; welcome: string | null; language: 'en' | 'hi' };
}

/** A request from Settings. What the server refuses comes back in words for the form. */
export async function ask<T>(method: 'get' | 'patch' | 'put' | 'post' | 'delete', url: string, data?: object): Promise<T> {
  try { return (await api.request<T>({ method, url: `/api/v1/${url}`, data })).data; } catch (error) {
    throw isAxiosError(error) ? refusal(error.response?.status, error.response?.data) : error;
  }
}

export function useFirm() {
  const { refreshUser } = useAuth();
  const store = useQueryClient();
  const query = useQuery({ queryKey: ['firm'], staleTime: 0, queryFn: () => ask<FirmRecord>('get', 'firm') });
  /** Keeps the server's answer. The name under the HPX Eigen logo follows by itself; nobody waits for it. */
  const keep = (firm: FirmRecord) => { store.setQueryData(['firm'], firm); void refreshUser(); };
  return { ...query, firm: query.data, keep };
}

const RULE = { name: 'companyName', color: 'color', casePrefix: 'casePrefix', address: 'slug', contactPhone: 'phone', contactEmail: 'email' } as const;

/** Says what is wrong before anything is sent. The server checks the same rules again. */
export function checked(change: Record<string, unknown>) {
  const fields: Record<string, string> = {};
  for (const [name, rule] of Object.entries(RULE)) {
    if (name in change && (change[name] || !name.startsWith('contact')) && parse[rule](change[name]) === null) fields[name] = SAY[rule];
  }
  if (Object.keys(fields).length) throw new Refused('', { fields });
  return change;
}

/** Only what differs is sent, so two people who edit different things never undo each other. */
export const changes = <T extends object>(before: T, now: T) => Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== before[key as keyof T]));
