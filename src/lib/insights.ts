// Calculations derived only from saved records (dashboard, participation, reports).
import type { Group, ParticipationStatus, Schedule, SessionRecord, Station, Student } from './types';
import { inRange } from './dates';

export interface Participation {
  studentId: string;
  scheduled: number; // rotation sessions the student was part of
  completed: number;
  absent: number;
  missed: number;
  rescheduled: number;
  notRecorded: number;
  stations: Map<string, number>; // station name -> completed count
  minutes: number; // completed minutes
  lastDate?: string;
}

export function emptyParticipation(studentId: string): Participation {
  return { studentId, scheduled: 0, completed: 0, absent: 0, missed: 0, rescheduled: 0, notRecorded: 0, stations: new Map(), minutes: 0 };
}

export function participationByStudent(sessions: SessionRecord[], from?: string, to?: string): Map<string, Participation> {
  const out = new Map<string, Participation>();
  for (const r of sessions) {
    if (!inRange(r.date, from, to)) continue;
    for (const p of r.students) {
      const cur = out.get(p.studentId) ?? emptyParticipation(p.studentId);
      cur.scheduled++;
      if (p.status === null) cur.notRecorded++;
      else cur[p.status]++;
      if (p.status === 'completed') {
        cur.stations.set(r.stationName, (cur.stations.get(r.stationName) ?? 0) + 1);
        cur.minutes += r.durationMinutes;
      }
      if (!cur.lastDate || r.date > cur.lastDate) cur.lastDate = r.date;
      out.set(p.studentId, cur);
    }
  }
  return out;
}

export function completionRate(p: Participation | undefined): number | null {
  if (!p) return null;
  const decided = p.completed + p.absent + p.missed;
  return decided ? Math.round((p.completed / decided) * 100) : null;
}

export interface MissedEntry {
  record: SessionRecord;
  studentId: string;
  status: ParticipationStatus;
  note?: string;
}

/** Absent or missed rotations that have not been marked rescheduled. */
export function missedEntries(sessions: SessionRecord[], from?: string, to?: string): MissedEntry[] {
  const out: MissedEntry[] = [];
  for (const r of sessions) {
    if (!inRange(r.date, from, to)) continue;
    for (const p of r.students) if (p.status === 'absent' || p.status === 'missed') out.push({ record: r, studentId: p.studentId, status: p.status, note: p.note });
  }
  return out.sort((a, b) => (a.record.date === b.record.date ? a.record.startTime.localeCompare(b.record.startTime) : b.record.date.localeCompare(a.record.date)));
}

export interface StationUsage {
  name: string;
  stationId?: string | null;
  sessions: number;
  groups: Set<string>;
  studentVisits: number; // completed
  minutes: number;
}

export function stationUsage(sessions: SessionRecord[], from?: string, to?: string): StationUsage[] {
  const map = new Map<string, StationUsage>();
  for (const r of sessions) {
    if (!inRange(r.date, from, to)) continue;
    const key = r.stationId ?? `name:${r.stationName}`;
    const cur = map.get(key) ?? { name: r.stationName, stationId: r.stationId, sessions: 0, groups: new Set<string>(), studentVisits: 0, minutes: 0 };
    cur.sessions++;
    cur.groups.add(r.groupName);
    cur.studentVisits += r.students.filter((p) => p.status === 'completed').length;
    cur.minutes += r.durationMinutes;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

/** Students who are active but belong to no group. */
export function unassignedStudents(students: Student[], groups: Group[]): Student[] {
  const inGroup = new Set(groups.flatMap((g) => g.studentIds));
  return students.filter((s) => s.status === 'active' && !inGroup.has(s.id));
}

/** Stations used by at least one schedule. */
export function stationsInUse(schedules: Schedule[]): Set<string> {
  return new Set(schedules.flatMap((s) => s.stationIds));
}

export function statusLabel(s: ParticipationStatus | null): string {
  return s === null ? 'Not recorded' : { completed: 'Completed', absent: 'Absent', missed: 'Missed', rescheduled: 'Rescheduled' }[s];
}

export function groupsOfStudent(groups: Group[], studentId: string): Group[] {
  return groups.filter((g) => g.studentIds.includes(studentId));
}

export function stationName(stations: Station[], id: string | null | undefined) {
  if (!id) return 'No station';
  return stations.find((s) => s.id === id)?.name ?? 'Deleted station';
}
