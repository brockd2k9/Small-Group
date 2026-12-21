import type { TimeFormat, TimeRange, Weekday } from './types';

// Time-of-day helpers. Times are stored as "HH:MM" (24-hour).

export function isValidTime(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutes(t: string, mins: number): string {
  return fromMinutes(toMinutes(t) + mins);
}

export function durationMinutes(r: TimeRange): number {
  return toMinutes(r.end) - toMinutes(r.start);
}

/** True when two ranges share any time (touching end-to-start does not count). */
export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
}

/** True when `inner` lies completely within `outer`. */
export function contains(outer: TimeRange, inner: TimeRange): boolean {
  return toMinutes(outer.start) <= toMinutes(inner.start) && toMinutes(inner.end) <= toMinutes(outer.end);
}

export function formatTime(t: string | undefined | null, fmt: TimeFormat = '12h'): string {
  if (!t || !isValidTime(t)) return t ?? '';
  if (fmt === '24h') return t;
  const [h, m] = t.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatRange(r: TimeRange, fmt: TimeFormat = '12h'): string {
  return `${formatTime(r.start, fmt)}–${formatTime(r.end, fmt)}`;
}

export const DAY_LABELS: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

export const DAY_SHORT: Record<Weekday, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

export function formatDays(days: Weekday[]): string {
  if (!days.length) return 'No days set';
  const order: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const sorted = order.filter((d) => days.includes(d));
  if (sorted.length === 5 && !sorted.includes('sat') && !sorted.includes('sun')) return 'Mon–Fri';
  if (sorted.length === 7) return 'Every day';
  return sorted.map((d) => DAY_SHORT[d]).join(', ');
}

/** Format a seconds count as M:SS (or H:MM:SS). Negative values clamp to 0. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
