import type { DateFormat } from './types';

// Dates are stored as local calendar dates "YYYY-MM-DD" to avoid timezone
// shifts. Timestamps (createdAt etc.) are ISO strings.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function todayISO(d = new Date()): string {
  return toISODate(d);
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidISODate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseISODate(s);
  return !!d && toISODate(d) === s;
}

export function parseISODate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(s: string | undefined | null, fmt: DateFormat = 'MMM D, YYYY'): string {
  if (!s) return '';
  const d = s.length > 10 ? new Date(s) : parseISODate(s);
  if (!d || Number.isNaN(d.getTime())) return s;
  const y = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  switch (fmt) {
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${y}`;
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${y}`;
    case 'YYYY-MM-DD':
      return `${y}-${mm}-${dd}`;
    default:
      return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${y}`;
  }
}

export function formatDateTime(iso: string | undefined | null, fmt: DateFormat = 'MMM D, YYYY'): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${formatDate(toISODate(d), fmt)} ${time}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso) ?? new Date();
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const da = parseISODate(a.slice(0, 10));
  const db = parseISODate(b.slice(0, 10));
  if (!da || !db) return 0;
  return Math.round((db.getTime() - da.getTime()) / 86_400_000);
}

/** Monday of the week containing the date. */
export function startOfWeek(iso: string): string {
  const d = parseISODate(iso) ?? new Date();
  const day = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - day);
  return toISODate(d);
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function monthLabel(isoMonthStart: string): string {
  const d = parseISODate(isoMonthStart);
  if (!d) return isoMonthStart;
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function shortDate(iso: string): string {
  const d = parseISODate(iso);
  if (!d) return iso;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function inRange(date: string, from?: string, to?: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'never';
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.floor(h / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? '1 month ago' : `${months} months ago`;
}

/** Weekday key for an ISO date. */
export function weekdayOf(iso: string): import('./types').Weekday {
  const d = parseISODate(iso) ?? new Date();
  return (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[d.getDay()];
}

/** First day of the week containing the date, honoring the week-start preference. */
export function weekStartFor(iso: string, weekStart: 'monday' | 'sunday' = 'monday'): string {
  const d = parseISODate(iso) ?? new Date();
  const offset = weekStart === 'monday' ? (d.getDay() + 6) % 7 : d.getDay();
  d.setDate(d.getDate() - offset);
  return toISODate(d);
}

/** ISO date of a weekday within the Monday-based week that starts at mondayISO. */
export function dateOfWeekday(mondayISO: string, day: import('./types').Weekday): string {
  const idx = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(day);
  return addDays(mondayISO, idx);
}
