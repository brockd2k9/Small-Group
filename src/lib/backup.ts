// Backup, restore, validation and local recovery snapshots.
//
// Strategy:
// - Primary storage is IndexedDB (atomic transactions per write).
// - A full JSON recovery snapshot is mirrored into localStorage a few seconds
//   after each change (when it fits). If IndexedDB is ever found empty or
//   unreadable while a snapshot exists, the app offers to recover from it.
// - Restores are validated first, then written inside a single transaction so
//   an interrupted restore cannot leave a half-imported database. A copy of the
//   data that existed before the restore is kept for undo.

import { db, DATA_TABLES, type DataTableName, getMeta, setMeta, normalizeSettings, nowISO } from './db';
import type { AppSettings } from './types';
import { isValidISODate } from './dates';

export const BACKUP_APP_ID = 'small-group-rotation-manager';
export const BACKUP_FORMAT_VERSION = 1;
export const APP_VERSION = '1.0.0';

export type BackupData = Record<DataTableName, Record<string, unknown>[]>;

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  settings: AppSettings | null;
  data: BackupData;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  backup?: BackupFile;
  counts?: Record<DataTableName, number>;
  sampleCounts?: Record<DataTableName, number>;
}

const LABELS: Record<DataTableName, string> = {
  students: 'Students',
  groups: 'Groups',
  staff: 'Teachers and staff',
  stations: 'Stations',
  schedules: 'Schedules',
  weekPlans: 'Weekly plans',
  sessions: 'Session records',
  templates: 'Saved templates',
  activity: 'Activity entries',
};

export function tableLabel(t: DataTableName) {
  return LABELS[t];
}

export async function createBackup(opts: { excludeSample?: boolean } = {}): Promise<BackupFile> {
  const data = {} as BackupData;
  await db.transaction('r', [...DATA_TABLES.map((t) => db.table(t)), db.meta], async () => {
    for (const t of DATA_TABLES) {
      let rows = (await db.table(t).toArray()) as Record<string, unknown>[];
      if (opts.excludeSample) rows = rows.filter((r) => !r.isSample);
      data[t] = rows;
    }
  });
  const settings = normalizeSettings(await getMeta<Partial<AppSettings> | null>('settings', null));
  return {
    app: BACKUP_APP_ID,
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowISO(),
    settings,
    data,
  };
}

export function countRecords(data: BackupData): number {
  return DATA_TABLES.reduce((n, t) => n + (data[t]?.length ?? 0), 0);
}

// Required string fields per table, used for structural validation.
const REQUIRED: Record<DataTableName, string[]> = {
  students: ['id', 'firstName', 'grade', 'status'],
  groups: ['id', 'name', 'color'],
  staff: ['id', 'name'],
  stations: ['id', 'name', 'type'],
  schedules: ['id', 'name', 'startTime', 'endTime'],
  weekPlans: ['id', 'weekStart'],
  sessions: ['id', 'date', 'scheduleName', 'groupName', 'stationName'],
  templates: ['id', 'name'],
  activity: ['id', 'at', 'text'],
};

const ARRAY_FIELDS: Partial<Record<DataTableName, string[]>> = {
  groups: ['studentIds'],
  stations: ['availableDays', 'availableTimes'],
  schedules: ['days', 'blocks', 'groupIds', 'stationIds', 'staff', 'rules', 'assignments'],
  sessions: ['students'],
};

const NUMBER_FIELDS: Partial<Record<DataTableName, string[]>> = {
  stations: ['capacity'],
};

const DATE_FIELDS: Partial<Record<DataTableName, string[]>> = {
  sessions: ['date'],
};

/** Parse and validate a backup file's text. Never throws. */
export function validateBackupText(text: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['This file is not valid JSON. It may be damaged or not a backup file.'], warnings };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['This file does not contain a Small Group Rotation Manager backup.'], warnings };
  }
  const p = parsed as Partial<BackupFile>;
  if (p.app !== BACKUP_APP_ID) {
    return {
      ok: false,
      errors: ['This file was not created by Small Group Rotation Manager (missing application identifier).'],
      warnings,
    };
  }
  if (typeof p.formatVersion !== 'number' || p.formatVersion < 1) {
    errors.push('The backup format version is missing or invalid.');
  } else if (p.formatVersion > BACKUP_FORMAT_VERSION) {
    errors.push(
      `This backup was created by a newer version of the application (format ${p.formatVersion}). Please update the application before restoring it.`,
    );
  }
  if (!p.data || typeof p.data !== 'object') {
    errors.push('The backup does not contain a data section.');
    return { ok: false, errors, warnings };
  }

  const data = {} as BackupData;
  const counts = {} as Record<DataTableName, number>;
  const sampleCounts = {} as Record<DataTableName, number>;
  const ids: Partial<Record<DataTableName, Set<string>>> = {};

  for (const t of DATA_TABLES) {
    const rows = (p.data as Record<string, unknown>)[t];
    if (rows === undefined) {
      data[t] = [];
      counts[t] = 0;
      sampleCounts[t] = 0;
      continue;
    }
    if (!Array.isArray(rows)) {
      errors.push(`"${LABELS[t]}" is not a list.`);
      continue;
    }
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) {
        errors.push(`${LABELS[t]} record ${i + 1} is not a valid record.`);
        return;
      }
      const rec = r as Record<string, unknown>;
      for (const f of REQUIRED[t]) {
        if (typeof rec[f] !== 'string' || (f === 'id' && !rec[f])) {
          errors.push(`${LABELS[t]} record ${i + 1} is missing "${f}".`);
        }
      }
      for (const f of ARRAY_FIELDS[t] ?? []) {
        if (!Array.isArray(rec[f])) errors.push(`${LABELS[t]} record ${i + 1} has an invalid "${f}" list.`);
      }
      for (const f of NUMBER_FIELDS[t] ?? []) {
        if (typeof rec[f] !== 'number' || !Number.isFinite(rec[f] as number)) errors.push(`${LABELS[t]} record ${i + 1} has an invalid "${f}".`);
      }
      if (t === 'templates' && (!rec.config || typeof rec.config !== 'object')) errors.push(`${LABELS[t]} record ${i + 1} has no configuration.`);
      for (const f of DATE_FIELDS[t] ?? []) {
        if (typeof rec[f] === 'string' && !isValidISODate(rec[f])) {
          errors.push(`${LABELS[t]} record ${i + 1} has an invalid date "${String(rec[f])}".`);
        }
      }
      if (typeof rec.id === 'string') {
        if (seen.has(rec.id)) errors.push(`${LABELS[t]} contains a duplicated record id.`);
        seen.add(rec.id);
      }
    });
    if (errors.length > 25) {
      errors.splice(25, errors.length, 'Too many problems were found; validation stopped.');
      break;
    }
    ids[t] = seen;
    data[t] = rows as Record<string, unknown>[];
    counts[t] = rows.length;
    sampleCounts[t] = rows.filter((r) => (r as Record<string, unknown>).isSample === true).length;
  }

  if (!errors.length) {
    const weeks = data.weekPlans.map((w) => w.weekStart as string);
    if (new Set(weeks).size !== weeks.length) errors.push('Weekly plans contain the same week more than once.');
  }

  // Relationship checks (warnings: records still restore; the app tolerates
  // missing references and shows them as conflicts or "deleted" labels).
  if (!errors.length) {
    const studentIds = ids.students ?? new Set<string>();
    const groupIds = ids.groups ?? new Set<string>();
    const stationIds = ids.stations ?? new Set<string>();
    const missingMembers = data.groups.reduce((n, g) => n + ((g.studentIds as string[]) ?? []).filter((id) => !studentIds.has(id)).length, 0);
    if (missingMembers) warnings.push(`${missingMembers} group membership${missingMembers === 1 ? ' refers' : 's refer'} to a student not in this backup.`);
    const badSchedules = data.schedules.filter(
      (s) => ((s.groupIds as string[]) ?? []).some((id) => !groupIds.has(id)) || ((s.stationIds as string[]) ?? []).some((id) => !stationIds.has(id)),
    ).length;
    if (badSchedules) warnings.push(`${badSchedules} schedule${badSchedules === 1 ? ' refers' : 's refer'} to a group or station not in this backup.`);
    if (DATA_TABLES.every((t) => counts[t] === 0)) warnings.push('This backup contains no records.');
    if (p.settings !== undefined && p.settings !== null && typeof p.settings !== 'object') {
      warnings.push('Settings in this backup are unreadable and will be ignored.');
    }
  }

  if (errors.length) return { ok: false, errors, warnings };
  const backup: BackupFile = {
    app: BACKUP_APP_ID,
    formatVersion: p.formatVersion as number,
    appVersion: typeof p.appVersion === 'string' ? p.appVersion : 'unknown',
    exportedAt: typeof p.exportedAt === 'string' ? p.exportedAt : '',
    settings: p.settings && typeof p.settings === 'object' ? normalizeSettings(p.settings) : null,
    data,
  };
  return { ok: true, errors, warnings, backup, counts, sampleCounts };
}

export type RestoreMode = 'replace' | 'merge';

export interface RestoreResult {
  added: number;
  skipped: number;
  replaced: boolean;
}

/**
 * Restore a validated backup.
 * - replace: all current records are replaced (a pre-restore copy is kept).
 * - merge: only records whose id does not already exist are added; existing
 *   records are never overwritten.
 * The whole operation is one IndexedDB transaction: it either fully succeeds
 * or leaves the database untouched.
 */
export async function restoreBackup(
  backup: BackupFile,
  mode: RestoreMode,
  opts: { restoreSettings?: boolean; skipUndo?: boolean } = {},
): Promise<RestoreResult> {
  const before = opts.skipUndo ? null : await createBackup();
  let added = 0;
  let skipped = 0;
  await db.transaction('rw', [...DATA_TABLES.map((t) => db.table(t)), db.meta], async () => {
    // Keep the pre-restore data so the user can undo.
    if (before) {
      await db.meta.put({ key: 'preRestoreBackup', value: before });
      await db.meta.put({ key: 'preRestoreAt', value: nowISO() });
    }
    // A running live session may point at a schedule that is being replaced.
    if (mode === 'replace') await db.meta.delete('live');
    for (const t of DATA_TABLES) {
      const table = db.table(t);
      const rows = backup.data[t] ?? [];
      if (mode === 'replace') {
        await table.clear();
        if (rows.length) await table.bulkAdd(rows);
        added += rows.length;
      } else {
        const existing = new Set((await table.toCollection().primaryKeys()) as string[]);
        // weekStart is unique: a week that is already planned here is kept as is.
        const weeks = t === 'weekPlans' ? new Set((await db.weekPlans.toArray()).map((w) => w.weekStart)) : null;
        const fresh = rows.filter((r) => !existing.has(r.id as string) && !(weeks && weeks.has(r.weekStart as string)));
        skipped += rows.length - fresh.length;
        if (fresh.length) await table.bulkAdd(fresh);
        added += fresh.length;
      }
    }
    if (backup.settings && (mode === 'replace' || opts.restoreSettings)) {
      const current = normalizeSettings((await db.meta.get('settings'))?.value as Partial<AppSettings>);
      await db.meta.put({
        key: 'settings',
        value: { ...backup.settings, onboardingComplete: true, sidebarCollapsed: current.sidebarCollapsed },
      });
    }
  });
  return { added, skipped, replaced: mode === 'replace' };
}

export async function hasPreRestoreBackup(): Promise<string | null> {
  return getMeta<string | null>('preRestoreAt', null);
}

export async function undoLastRestore(): Promise<boolean> {
  const b = await getMeta<BackupFile | null>('preRestoreBackup', null);
  if (!b) return false;
  await restoreBackup(b, 'replace');
  // restoreBackup stored the undone state as the new pre-restore copy; drop it
  await db.meta.bulkDelete(['preRestoreBackup', 'preRestoreAt']);
  return true;
}

export async function clearAllData(opts: { keepSettings?: boolean } = {}): Promise<void> {
  await db.transaction('rw', [...DATA_TABLES.map((t) => db.table(t)), db.meta], async () => {
    for (const t of DATA_TABLES) await db.table(t).clear();
    const keep = opts.keepSettings ? await db.meta.get('settings') : undefined;
    await db.meta.clear();
    if (keep) await db.meta.put(keep);
  });
  clearRecoverySnapshot();
}

export async function removeSampleData(): Promise<number> {
  let removed = 0;
  await db.transaction('rw', [...DATA_TABLES.map((t) => db.table(t)), db.meta], async () => {
    for (const t of DATA_TABLES) {
      removed += await db
        .table(t)
        .filter((r: Record<string, unknown>) => r.isSample === true)
        .delete();
    }
    // Remove references from the user's own records to deleted sample records.
    const studentIds = new Set((await db.students.toCollection().primaryKeys()) as string[]);
    const groupIds = new Set((await db.groups.toCollection().primaryKeys()) as string[]);
    const stationIds = new Set((await db.stations.toCollection().primaryKeys()) as string[]);
    const scheduleIds = new Set((await db.schedules.toCollection().primaryKeys()) as string[]);
    const staffIds = new Set((await db.staff.toCollection().primaryKeys()) as string[]);
    for (const g of await db.groups.toArray()) {
      const kept = g.studentIds.filter((id) => studentIds.has(id));
      const pref = g.preferredStationId && !stationIds.has(g.preferredStationId) ? undefined : g.preferredStationId;
      if (kept.length !== g.studentIds.length || pref !== g.preferredStationId) await db.groups.update(g.id, { studentIds: kept, preferredStationId: pref });
    }
    for (const s of await db.schedules.toArray()) {
      const assignments = s.assignments.filter((a) => groupIds.has(a.groupId)).map((a) => (a.stationId && !stationIds.has(a.stationId) ? { ...a, stationId: null, locked: undefined } : a));
      await db.schedules.update(s.id, {
        groupIds: s.groupIds.filter((id) => groupIds.has(id)),
        stationIds: s.stationIds.filter((id) => stationIds.has(id)),
        staff: s.staff.filter((x) => staffIds.has(x.staffId)),
        rules: s.rules.filter((r) => (!r.stationId || stationIds.has(r.stationId)) && (!r.groupId || r.groupId === 'all' || groupIds.has(r.groupId)) && (!r.otherGroupId || groupIds.has(r.otherGroupId))),
        assignments,
      });
    }
    for (const w of await db.weekPlans.toArray()) {
      const days = Object.fromEntries(Object.entries(w.days).map(([k, v]) => [k, v && scheduleIds.has(v) ? v : null]));
      await db.weekPlans.update(w.id, { days });
    }
    for (const st of await db.stations.toArray()) if (st.staffId && !staffIds.has(st.staffId)) await db.stations.update(st.id, { staffId: undefined });
    const live = (await db.meta.get('live'))?.value as { scheduleId?: string } | undefined;
    if (live?.scheduleId && !scheduleIds.has(live.scheduleId)) await db.meta.delete('live');
    await setMeta('sampleLoaded', false);
  });
  return removed;
}

// ---------- Recovery snapshot (localStorage mirror) ----------

const SNAPSHOT_KEY = 'sgrm.recoverySnapshot.v1';
const SNAPSHOT_MAX_CHARS = 4_000_000; // stay under typical 5 MB localStorage quota

export interface SnapshotInfo {
  savedAt: string;
  students: number;
  records: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export const SNAPSHOT_EVENT = 'sgrm:recovery-snapshot';
let lastSnapshotResult: 'saved' | 'too-large' | 'unavailable' | null = null;
/** Result of the most recent snapshot attempt in this tab (null if none yet). */
export function lastRecoverySnapshotResult() {
  return lastSnapshotResult;
}
function announce(result: 'saved' | 'too-large' | 'unavailable') {
  lastSnapshotResult = result;
  try {
    window.dispatchEvent(new CustomEvent(SNAPSHOT_EVENT, { detail: result }));
  } catch {
    /* non-browser environment */
  }
  return result;
}

export async function writeRecoverySnapshot(): Promise<'saved' | 'too-large' | 'unavailable'> {
  const ls = storage();
  if (!ls) return announce('unavailable');
  const backup = await createBackup();
  const text = JSON.stringify(backup);
  if (text.length > SNAPSHOT_MAX_CHARS) {
    try {
      ls.removeItem(SNAPSHOT_KEY);
    } catch {
      /* ignore */
    }
    return announce('too-large');
  }
  try {
    ls.setItem(SNAPSHOT_KEY, text);
    return announce('saved');
  } catch {
    return announce('too-large');
  }
}

export function readRecoverySnapshot(): { info: SnapshotInfo; text: string } | null {
  const ls = storage();
  if (!ls) return null;
  let text: string | null = null;
  try {
    text = ls.getItem(SNAPSHOT_KEY);
  } catch {
    return null;
  }
  if (!text) return null;
  const v = validateBackupText(text);
  if (!v.ok || !v.backup) return null;
  return {
    text,
    info: {
      savedAt: v.backup.exportedAt,
      students: v.backup.data.students.length,
      records: countRecords(v.backup.data),
    },
  };
}

export function clearRecoverySnapshot() {
  try {
    storage()?.removeItem(SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}

export async function databaseRecordCount(): Promise<number> {
  let n = 0;
  for (const t of DATA_TABLES) n += await db.table(t).count();
  return n;
}

export function backupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `SGRM-Backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.json`;
}
