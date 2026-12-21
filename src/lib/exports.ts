// CSV exports. All use the shared writer (BOM, CRLF, formula-injection guard).
import { toCsv } from './csv';
import type { Group, Schedule, SessionRecord, Staff, Station, Student, TimeFormat } from './types';
import { rotationSlots, analyzeSchedule } from './scheduler';
import { formatTime, formatDays } from './time';
import { statusLabel } from './insights';

export function studentsCsv(students: Student[], groups: Group[]): string {
  const rows = [...students]
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
    .map((s) => [s.firstName, s.lastName, s.grade, s.studentCode ?? '', groups.filter((g) => g.studentIds.includes(s.id)).map((g) => g.name).join('; '), s.status === 'active' ? 'Active' : 'Archived', s.notes ?? '', s.isSample ? 'Yes' : '']);
  return toCsv(['First Name', 'Last Name', 'Grade', 'Student ID', 'Groups', 'Status', 'Notes', 'Sample'], rows);
}

/** One row per student per rotation session. */
export function sessionsCsv(sessions: SessionRecord[], students: Student[], fmt: TimeFormat): string {
  const name = new Map(students.map((s) => [s.id, `${s.firstName} ${s.lastName}`.trim()]));
  const sorted = [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.groupName.localeCompare(b.groupName));
  const rows = sorted.flatMap((r) =>
    (r.students.length ? r.students : [{ studentId: '', status: null, note: undefined }]).map((p) => [
      r.date,
      r.scheduleName,
      r.rotationLabel,
      formatTime(r.startTime, fmt),
      formatTime(r.endTime, fmt),
      r.durationMinutes,
      r.groupName,
      r.stationName,
      p.studentId ? name.get(p.studentId) ?? 'Deleted student' : '',
      p.studentId ? statusLabel(p.status) : '',
      p.note ?? '',
      r.notes ?? '',
    ]),
  );
  return toCsv(['Date', 'Schedule', 'Rotation', 'Start', 'End', 'Minutes', 'Group', 'Station', 'Student', 'Status', 'Student Note', 'Session Notes'], rows);
}

/** One row per group per rotation, for every schedule given. */
export function schedulesCsv(schedules: Schedule[], groups: Group[], stations: Station[], staff: Staff[], students: Student[], fmt: TimeFormat): string {
  const gName = new Map(groups.map((g) => [g.id, g.name]));
  const sName = new Map(stations.map((s) => [s.id, s.name]));
  const pName = new Map(staff.map((s) => [s.id, s.name]));
  const rows: (string | number)[][] = [];
  for (const sch of schedules) {
    const analysis = analyzeSchedule({ schedule: sch, groups, stations, staff, students, timeFormat: fmt });
    for (const sl of rotationSlots(sch.blocks)) {
      for (const gid of sch.groupIds) {
        const a = sch.assignments.find((x) => x.groupId === gid && x.blockId === sl.id);
        const lead = a?.stationId ? analysis.staffing[sl.id]?.[a.stationId] : undefined;
        rows.push([sch.name, formatDays(sch.days), sl.label, formatTime(sl.start, fmt), formatTime(sl.end, fmt), gName.get(gid) ?? 'Deleted group', a?.stationId ? sName.get(a.stationId) ?? 'Deleted station' : '(unassigned)', a?.activity ?? '', lead ? pName.get(lead) ?? '' : '', a?.locked ? 'Yes' : '']);
      }
    }
  }
  return toCsv(['Schedule', 'Days', 'Rotation', 'Start', 'End', 'Group', 'Station', 'Activity', 'Led By', 'Locked'], rows);
}
