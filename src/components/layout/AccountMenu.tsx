import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, LogOut, Settings, Shield, User } from 'lucide-react';
import { useAuth } from '../../auth/public';
import { FirmMark } from '../../brand/Seal';
import { api } from '../../services/api';
import type { Device } from '../../pages/settings/Devices';
import './account-menu.css';

interface Due { department: 'Sales' | 'Documentation' | 'Process'; late: number; today: number }
/** The page with each department's list, and what opens it: without process:case:view-all, Process has no such list. */
const LISTS = { Sales: ['lead:view', '/leads'], Documentation: ['doc:view', '/documentation'], Process: ['process:case:view-all', '/process'] } as const;
const DEPARTMENTS = Object.keys(LISTS) as Due['department'][];

/** What waits for this person, department by department. The numbers open the list they count. */
function FollowUps({ close }: { close: () => void }) {
  const { permissions } = useAuth();
  const mine = DEPARTMENTS.filter((name) => permissions.can(LISTS[name][0]));
  const { data, isError, refetch } = useQuery({ queryKey: ['follow-ups-due'], staleTime: 0, enabled: mine.length > 0, queryFn: async () => (await api.get<{ data: Due[] }>('/api/v1/dashboard/follow-ups')).data.data });
  if (!mine.length) return null;
  return (
    <section className="menu-part" aria-label="Follow-ups">
      <h3>Follow-ups</h3>
      {isError ? <p className="menu-row"><span>Could not be counted.</span><button type="button" className="menu-link" onClick={() => void refetch()}>Try again</button></p> : mine.map((name) => {
        const due = data?.find((row) => row.department === name), to = (list: string) => `${LISTS[name][1]}?due=${list}`;
        return (
          <p key={name} className="menu-row">
            <span>{name}</span>
            {due && !due.late && !due.today && <span className="menu-quiet">Nothing due</span>}
            {due && due.late > 0 && <Link className="menu-link is-late" to={to('late')} onClick={close}>{due.late} late</Link>}
            {due && due.today > 0 && <Link className="menu-link" to={to('today')} onClick={close}>{due.today} today</Link>}
          </p>
        );
      })}
    </section>
  );
}

/** The firm's own page for its clients: to open, to send to someone. */
function ClientPage() {
  const firm = useAuth().user?.firm;
  const [copied, setCopied] = useState(false);
  if (!firm) return null;
  const url = firm.portalUrl && !firm.held ? new URL(firm.portalUrl, location.origin).href : null;
  return (
    <section className="menu-part menu-firm" aria-label="Client page">
      <FirmMark name={firm.name} color={firm.color} logoUrl={firm.logoUrl} size={44} />
      <div>
        <h3>{firm.name}</h3>
        {url
          ? <a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '')}&#8288;<ArrowUpRight size={14} aria-hidden="true" /></a>
          : <p>Your client page opens once the firm’s name is approved.</p>}
      </div>
      {url && <button type="button" className="btn btn-secondary" aria-label={copied ? undefined : 'Copy the link'} onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button>}
    </section>
  );
}

export function AccountMenu({ initials }: { initials: string }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null);
  const { data: devices } = useQuery({ queryKey: ['sessions'], staleTime: 0, queryFn: async () => (await api.get<Device[]>('/api/v1/sessions')).data, enabled: open });
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { close(); opener.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);

  const go = (to: string, icon: ReactNode, label: string, note?: string) => (
    <Link className="menu-row menu-go" to={to} onClick={close}>{icon}<span>{label}</span>{note && <span className="menu-quiet">{note}</span>}</Link>
  );

  return (
    <div ref={box} className="menu-box">
      <button ref={opener} type="button" className="topbar-avatar-btn menu-face" title="Account" aria-label="Account" aria-expanded={open} onClick={() => setOpen(!open)}>{initials}</button>
      {open && (
        <div className="menu" role="dialog" aria-label="Account">
          <header className="menu-part">
            <h2>{user?.name || user?.email}</h2>
            {user?.name && <p>{user.email}</p>}
            {user?.roles?.[0] && <p>{user.roles.join(', ')}</p>}
          </header>
          <FollowUps close={close} />
          <ClientPage />
          <nav className="menu-part" aria-label="Your account">
            {go('/settings?tab=profile', <User size={16} strokeWidth={1.5} />, 'Profile')}
            {go('/settings?tab=security', <Shield size={16} strokeWidth={1.5} />, 'Security', devices && (devices.length === 1 ? 'Only this device' : `${devices.length} devices`))}
            {go('/settings?tab=firm', <Settings size={16} strokeWidth={1.5} />, 'Settings')}
          </nav>
          <div className="menu-part">
            <button type="button" className="menu-row menu-go" onClick={() => void logout()}><LogOut size={16} strokeWidth={1.5} /><span>Sign out</span></button>
          </div>
        </div>
      )}
    </div>
  );
}
