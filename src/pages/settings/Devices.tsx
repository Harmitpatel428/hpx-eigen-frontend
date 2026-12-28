import { useState } from 'react';
import { Busy } from '../../loading/Busy';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, Smartphone } from 'lucide-react';
import { clock } from '../../forms/refused';
import { api } from '../../services/api';
import { formatDateDMY } from '../../utils/crm';
import { Waiting } from './parts';

export interface Device { id: string; userAgent: string | null; createdAt: string; lastActivityAt: string | null; isCurrent: boolean }

const BROWSERS: [RegExp, string][] = [[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X/, 'Mac'], [/Linux|CrOS/, 'Linux']];
const named = (list: [RegExp, string][], text: string) => list.find(([mark]) => mark.test(text))?.[1];

/** "Chrome on Windows". Brave calls itself Chrome, so that is what stands here. */
export function deviceName(userAgent: string | null): string {
  const browser = named(BROWSERS, userAgent ?? ''), system = named(SYSTEMS, userAgent ?? '');
  return browser && system ? `${browser} on ${system}` : browser ?? system ?? 'Unknown device';
}

const DAY = 86_400_000;
const moment = (at: string) => (Date.now() - Date.parse(at) < DAY && new Date(at).getDate() === new Date().getDate() ? `today at ${clock(at)}` : `on ${formatDateDMY(at)}`);

export function Devices() {
  const store = useQueryClient();
  const { data, isError, refetch } = useQuery({ queryKey: ['sessions'], staleTime: 0, queryFn: async () => (await api.get<Device[]>('/api/v1/sessions')).data });
  const [busy, setBusy] = useState<string>(), [failed, setFailed] = useState<string>();
  if (!data) return <Waiting failed={isError} again={() => void refetch()} />;

  const end = async ({ id }: Device) => {
    setBusy(id); setFailed(undefined);
    try {
      await api.delete(`/api/v1/sessions/${id}`);
      store.setQueryData<Device[]>(['sessions'], (all) => all?.filter((device) => device.id !== id));
    } catch { setFailed(id); } finally { setBusy(undefined); }
  };
  return (
    <ul className="settings-rows">
      {[...data].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent)).map((device) => {
        const Icon = /Mobi|iPhone|iPad|Android/.test(device.userAgent ?? '') ? Smartphone : Monitor, name = deviceName(device.userAgent);
        return (
          <li key={device.id}>
            <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
            <div>
              <strong>{name}</strong>
              <p>{device.isCurrent ? 'This device' : device.lastActivityAt ? `Last used ${moment(device.lastActivityAt)}` : 'Not used yet'}. Signed in {moment(device.createdAt)}.</p>
              {failed === device.id && <p className="field-error" role="alert">Still signed in there. Check your internet, then try again.</p>}
            </div>
            {!device.isCurrent && <button type="button" className="btn btn-secondary" aria-label={`Sign out ${name}`} aria-busy={busy === device.id} disabled={busy === device.id} onClick={() => void end(device)}><Busy on={busy === device.id} say="Signing out">Sign out</Busy></button>}
          </li>
        );
      })}
    </ul>
  );
}
