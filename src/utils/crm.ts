import type { Lead, Contact } from '../types';

// Merge an updated partial lead into prev, respecting explicit null (unassign).
// Uses a presence check so `owner: null` (explicit unassign) ≠ key absent (unchanged).
export function mergeLeadOwner(prev: Lead, updated: Partial<Lead>): Lead {
  if (prev.id !== updated.id) return prev;
  const nextOwner = 'owner' in updated ? updated.owner : prev.owner;
  return { ...prev, ...updated, owner: nextOwner } as Lead;
}

// Resolve the display identity for a lead: primary contact overrides lead fields.
export interface DisplayContact {
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  source: 'contact' | 'lead';
}

export function resolveDisplayContact(
  lead: Pick<Lead, 'firstName' | 'lastName' | 'phone' | 'email'> & { company?: string | null },
  contacts: (Pick<Contact, 'firstName' | 'lastName' | 'phone' | 'email' | 'isMain'> & { createdAt?: string; company?: string | null })[],
): DisplayContact {
  const main = contacts.find(c => c.isMain)
    ?? contacts.filter(c => c.createdAt).sort((a, b) => a.createdAt!.localeCompare(b.createdAt!))[0]
    ?? contacts[0]
    ?? null;
  const contactName = main ? [main.firstName, main.lastName].filter(Boolean).join(' ').trim() : '';
  const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim();
  const usedContact = !!contactName;
  return {
    name: contactName || leadName || lead.company?.trim() || 'Unknown',
    phone: (main?.phone || lead.phone) ?? null,
    email: (main?.email || lead.email) ?? null,
    // Company follows the primary-contact relationship, falling back to the
    // lead's cached company (and never an empty string).
    company: (main?.company?.trim() || lead.company?.trim()) ?? null,
    source: usedContact ? 'contact' : 'lead',
  };
}

// Canonical lead identity — the name a lead is known by everywhere (list rows,
// detail header, search, export). Always derived from the LEAD RECORD, never
// from a contact, so the list and the detail panel can never disagree about who
// a lead is (audit S-05). Contact phone/email still resolve via
// resolveDisplayContact; only the identity name is single-sourced here.
export function resolveLeadIdentity(
  lead: Pick<Lead, 'firstName' | 'lastName'> & { company?: string | null },
): string {
  const name = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim();
  return name || lead.company?.trim() || 'Unknown';
}

// Format a lead's structured address into a single line. Unlike the historical
// /leads location string (area/city/state/country), this INCLUDES postalCode.
// Joins only the present parts; falls back to freeformAddress; returns '' when
// nothing is set so callers can render "Address not added".
export function formatLeadAddress(
  lead: Pick<Lead, 'area' | 'city' | 'state' | 'country' | 'postalCode' | 'freeformAddress'>,
): string {
  const structured = [lead.area, lead.city, lead.state, lead.postalCode, lead.country]
    .filter(Boolean).join(', ');
  return structured || lead.freeformAddress || '';
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

// Display name for a user: trimmed "First Last" > email > "User <id-prefix>" > "Unknown".
// Trimming matters: a whitespace-only name part must fall through to email, not render blank.
// The id-prefix tier keeps two name-less, email-less users distinguishable in a list.
export function displayName(person: { firstName?: string | null; lastName?: string | null; email?: string | null; id?: string | null }): string {
  const name = [person.firstName, person.lastName].map(s => s?.trim()).filter(Boolean).join(' ');
  return name || person.email?.trim() || (person.id ? `User ${person.id.slice(0, 8)}` : 'Unknown');
}

// Currency formatting (INR) — UI display (no decimal)
const formatINRAt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
export const formatINR = (value: number): string => formatINRAt.format(value);

// Currency formatting (INR) — PDF / audit display (2 decimal places)
const formatINRFullAt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatINRFull = (value: number): string => formatINRFullAt.format(value);

// Phone validation (10 digits)
export function isValidPhone(phone: string): boolean {
  return /^\d{10}$/.test(phone.replace(/\D/g, ''));
}

// Email validation
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Presentation-only formatter. Canonical storage remains ISO 8601. */
export function formatDateDMY(
  value: string | number | Date | null | undefined,
  opts: { utc?: boolean } = {},
): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && ISO_DATE_ONLY.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = opts.utc ? date.getUTCDate() : date.getDate();
  const month = (opts.utc ? date.getUTCMonth() : date.getMonth()) + 1;
  const year = opts.utc ? date.getUTCFullYear() : date.getFullYear();
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

// Date formatting
export function formatDate(isoDate: string, opts: { utc?: boolean } = {}): string {
  return formatDateDMY(isoDate, opts);
}

const clock = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' });
// Date + time formatting
export function formatDateTime(isoDate: string): string {
  const date = formatDateDMY(isoDate);
  if (!date) return '';
  return `${date}, ${clock.format(new Date(isoDate))}`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
// Relative time (e.g., "2 hours ago")
export function formatRelativeTime(isoDate: string, opts: { utc?: boolean } = {}): string {
  const now = new Date();
  const date = new Date(isoDate);
  const diffMs = date.getTime() - now.getTime();
  const diffMins = Math.round(diffMs / 60000);
  const diffHours = Math.round(diffMs / 3600000);
  const diffDays = Math.round(diffMs / 86400000);

  if (Math.abs(diffMins) < 1) return 'just now';
  if (Math.abs(diffMins) < 60) return rtf.format(diffMins, 'minute');
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour');
  if (Math.abs(diffDays) < 7) return rtf.format(diffDays, 'day');
  return formatDate(isoDate, opts);
}

// Days between two dates
export function daysBetween(isoDate1: string, isoDate2: string): number {
  const date1 = new Date(isoDate1);
  const date2 = new Date(isoDate2);
  const diffMs = Math.abs(date2.getTime() - date1.getTime());
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

// Color by status
export function statusColor(status: string): string {
  const colorMap: Record<string, string> = {
    New: 'bg-blue-500',
    Contacted: 'bg-yellow-500',
    Qualified: 'bg-green-500',
    Disqualified: 'bg-red-500',
    Converted: 'bg-slate-500',
    'PROSPECTING': 'bg-blue-500',
    'QUALIFICATION': 'bg-cyan-500',
    'PROPOSAL': 'bg-slate-500',
    'NEGOTIATION': 'bg-orange-500',
    'CLOSED_WON': 'bg-green-500',
    'CLOSED_LOST': 'bg-red-500',
    Completed: 'bg-green-500',
    Pending: 'bg-yellow-500',
    Cancelled: 'bg-gray-500',
  };
  return colorMap[status] || 'bg-gray-500';
}

// Color by health
export function healthColor(health: string): string {
  const colorMap: Record<string, string> = {
    'On-track': 'bg-green-500',
    'At-risk': 'bg-yellow-500',
    Lost: 'bg-red-500',
  };
  return colorMap[health] || 'bg-gray-500';
}

// Activity type icon color
export function activityTypeColor(type: string): string {
  const colorMap: Record<string, string> = {
    Call: 'text-blue-500',
    Email: 'text-orange-500',
    Meeting: 'text-green-500',
    Task: 'text-slate-500',
    Note: 'text-gray-500',
  };
  return colorMap[type] || 'text-gray-500';
}

// Activity type bg color
export function activityTypeBg(type: string): string {
  const colorMap: Record<string, string> = {
    Call: 'bg-blue-500/20',
    Email: 'bg-orange-500/20',
    Meeting: 'bg-green-500/20',
    Task: 'bg-slate-500/20',
    Note: 'bg-gray-500/20',
  };
  return colorMap[type] || 'bg-gray-500/20';
}

// Zod validation error formatter
export function formatValidationError(error: any): Record<string, string> {
  if (!error.errors) return {};
  const errors: Record<string, string> = {};
  error.errors.forEach((err: any) => {
    const path = err.path.join('.');
    errors[path] = err.message;
  });
  return errors;
}

// Debounce
export function debounce<T extends (...args: any[]) => any>(fn: T, delay: number) {
  let timeoutId: NodeJS.Timeout;
  return function debounced(...args: Parameters<T>) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

// One formatter per currency: building one costs far more than using it.
const currencyFormats: Record<string, Intl.NumberFormat> = {};

// Generic currency formatting (configurable currency, up to 1 decimal)
export function formatCurrency(value: number | string, currency: string = 'INR'): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(num)) return '—';
  return (currencyFormats[currency] ??= new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })).format(num);
}

// Number formatting (en-IN locale). One formatter for all calls: building one costs far more than using it.
const plainNumber = new Intl.NumberFormat('en-IN');
export function formatNumber(value: number): string {
  return plainNumber.format(value);
}

