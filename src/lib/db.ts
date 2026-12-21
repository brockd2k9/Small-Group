import Dexie, { type Table } from 'dexie';
import type { ActivityEntry, AppSettings, Group, MetaRecord, Schedule, ScheduleTemplate, SessionRecord, Staff, Station, Student, WeekPlan } from './types';
import { defaultSettings } from './defaults';

// The database name is specific to this product. Chromium gives every file://
// page one storage origin, so a generic name could collide with another local
// application (for example Reading Intervention Manager, which uses its own name).
export const DB_NAME = 'SmallGroupRotationManager';

export class SgrmDatabase extends Dexie {
  students!: Table<Student, string>;
  groups!: Table<Group, string>;
  stations!: Table<Station, string>;
  staff!: Table<Staff, string>;
  schedules!: Table<Schedule, string>;
  weekPlans!: Table<WeekPlan, string>;
  sessions!: Table<SessionRecord, string>;
  templates!: Table<ScheduleTemplate, string>; // user templates only
  activity!: Table<ActivityEntry, string>;
  meta!: Table<MetaRecord, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      students: 'id, lastName, grade, status, isSample',
      groups: 'id, name, isSample',
      stations: 'id, name, active, isSample',
      staff: 'id, isSample',
      schedules: 'id, name, isSample',
      weekPlans: 'id, &weekStart, isSample',
      sessions: 'id, date, scheduleId, groupId, stationId, isSample',
      templates: 'id, isSample',
      activity: 'id, at',
      meta: 'key',
    });
  }
}

/** Tables included in backups, in dependency order. */
export const DATA_TABLES = ['students', 'groups', 'staff', 'stations', 'schedules', 'weekPlans', 'sessions', 'templates', 'activity'] as const;
export type DataTableName = (typeof DATA_TABLES)[number];

export let db = new SgrmDatabase();

/** Test hook: swap the database instance (used with fake-indexeddb). */
export function useDatabase(instance: SgrmDatabase) {
  db = instance;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      /* fall through */
    }
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function nowISO(): string {
  return new Date().toISOString();
}

// ---------- meta helpers ----------

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const rec = await db.meta.get(key);
  return rec === undefined ? fallback : (rec.value as T);
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

/** Merge stored settings with defaults so new settings fields always exist. */
export function normalizeSettings(stored: Partial<AppSettings> | undefined | null): AppSettings {
  const d = defaultSettings();
  if (!stored || typeof stored !== 'object') return d;
  const merged: AppSettings = {
    ...d,
    ...stored,
    print: { ...d.print, ...(stored.print ?? {}) },
    timer: { ...d.timer, ...(stored.timer ?? {}) },
  };
  if (!Array.isArray(merged.groupColors) || merged.groupColors.length < 2) merged.groupColors = d.groupColors;
  const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : fallback);
  merged.defaultRotationMinutes = num(merged.defaultRotationMinutes, d.defaultRotationMinutes, 1, 240);
  merged.defaultTransitionMinutes = num(merged.defaultTransitionMinutes, d.defaultTransitionMinutes, 0, 60);
  merged.defaultStationCapacity = num(merged.defaultStationCapacity, d.defaultStationCapacity, 1, 99);
  merged.backupReminderDays = num(merged.backupReminderDays, d.backupReminderDays, 1, 365);
  merged.timer.warningSeconds = num(merged.timer.warningSeconds, d.timer.warningSeconds, 0, 600);
  return merged;
}

export async function loadSettings(): Promise<AppSettings> {
  return normalizeSettings(await getMeta<Partial<AppSettings> | null>('settings', null));
}

export async function saveSettings(s: AppSettings): Promise<void> {
  await setMeta('settings', s);
}

// ---------- change tracking ----------

type Listener = () => void;
const saveListeners = new Set<Listener>();
let lastSavedAt: string | null = null;

export function getLastSavedAt() {
  return lastSavedAt;
}

export function onSaved(fn: Listener) {
  saveListeners.add(fn);
  return () => {
    saveListeners.delete(fn);
  };
}

export function markSaved() {
  lastSavedAt = nowISO();
  for (const fn of saveListeners) fn();
}

let trackingInstalled = false;
/** Dexie fires `storagemutated` after write transactions commit. */
export function installChangeTracking() {
  if (trackingInstalled) return;
  trackingInstalled = true;
  Dexie.on('storagemutated', () => markSaved());
}
