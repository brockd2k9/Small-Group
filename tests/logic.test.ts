import { describe, expect, it } from 'vitest';
import { applyAction, buildPhases, newLiveSession, viewAt } from '../src/lib/live';
import { parseCsv, parseStudentCsv } from '../src/lib/csvImport';
import { escapeCell, toCsv } from '../src/lib/csv';
import { formatCountdown, formatTime, overlaps, contains, isValidTime } from '../src/lib/time';
import { missedEntries, participationByStudent, stationUsage, completionRate, unassignedStudents } from '../src/lib/insights';
import { sessionsCsv, schedulesCsv, studentsCsv } from '../src/lib/exports';
import { buildSampleBackup } from '../src/lib/sample';
import { weekStartFor, weekdayOf } from '../src/lib/dates';
import type { Group, Schedule, SessionRecord, Staff, Station, Student } from '../src/lib/types';

const schedule: Schedule = {
  id: 's',
  name: 'S',
  days: ['mon'],
  startTime: '09:00',
  endTime: '10:30',
  blocks: [
    { id: 'r1', kind: 'rotation', start: '09:00', end: '09:20' },
    { id: 't1', kind: 'transition', start: '09:20', end: '09:25' },
    { id: 'r2', kind: 'rotation', start: '09:25', end: '09:45' },
    { id: 'l', kind: 'break', start: '09:45', end: '10:00', label: 'Recess' },
    { id: 'r3', kind: 'rotation', start: '10:00', end: '10:10' },
  ],
  groupIds: [],
  stationIds: [],
  staff: [],
  rules: [],
  repeatPolicy: 'avoid',
  usePreferredStations: false,
  assignments: [],
  createdAt: '',
  updatedAt: '',
};

describe('live rotation timer', () => {
  const phases = buildPhases(schedule);
  const t0 = 1_700_000_000_000;
  const min = 60_000;

  it('builds rotation, transition and break phases from the timeline', () => {
    expect(phases.map((p) => `${p.kind}:${p.label}:${p.seconds}`)).toEqual(['rotation:Rotation 1:1200', 'transition:Transition:300', 'rotation:Rotation 2:1200', 'break:Recess:900', 'rotation:Rotation 3:600']);
  });

  it('counts down from timestamps, not from a running interval', () => {
    let s = applyAction(newLiveSession('s', '2026-03-02', false), phases, 'start', t0);
    expect(viewAt(s, phases, t0 + 5 * min).remaining).toBe(15 * 60);
    // overtime without auto-advance is shown as negative remaining time
    expect(viewAt(s, phases, t0 + 22 * min).remaining).toBe(-120);
    expect(viewAt(s, phases, t0 + 22 * min).phaseIndex).toBe(0);
    s = applyAction(s, phases, 'next', t0 + 22 * min);
    expect(viewAt(s, phases, t0 + 22 * min).phase?.kind).toBe('transition');
  });

  it('pause and resume exclude paused time', () => {
    let s = applyAction(newLiveSession('s', 'd', true), phases, 'start', t0);
    s = applyAction(s, phases, 'pause', t0 + 5 * min);
    expect(viewAt(s, phases, t0 + 50 * min).remaining).toBe(15 * 60); // frozen while paused
    s = applyAction(s, phases, 'resume', t0 + 50 * min);
    expect(viewAt(s, phases, t0 + 55 * min).remaining).toBe(10 * 60);
  });

  it('auto-advances through phases and recovers after the app was closed', () => {
    const s = applyAction(newLiveSession('s', 'd', true), phases, 'start', t0);
    // reopened 27 minutes later: rotation 1 (20) + transition (5) passed, 2 minutes into rotation 2
    const restored = JSON.parse(JSON.stringify(s));
    const v = viewAt(restored, phases, t0 + 27 * min);
    expect(v.phase?.label).toBe('Rotation 2');
    expect(v.remaining).toBe(18 * 60);
    // long after the end: last phase, finished, time never negative with auto-advance
    const end = viewAt(s, phases, t0 + 300 * min);
    expect(end.phaseIndex).toBe(4);
    expect(end.finished).toBe(true);
  });

  it('next, previous and restart work from the displayed phase', () => {
    let s = applyAction(newLiveSession('s', 'd', true), phases, 'start', t0);
    s = applyAction(s, phases, 'next', t0 + 27 * min); // shown: Rotation 2 -> next is Recess
    expect(viewAt(s, phases, t0 + 27 * min).phase?.label).toBe('Recess');
    s = applyAction(s, phases, 'previous', t0 + 28 * min);
    expect(viewAt(s, phases, t0 + 28 * min).phase?.label).toBe('Rotation 2');
    expect(viewAt(s, phases, t0 + 28 * min).remaining).toBe(20 * 60);
    s = applyAction(s, phases, 'restart', t0 + 30 * min);
    expect(viewAt(s, phases, t0 + 31 * min).remaining).toBe(19 * 60);
    s = applyAction(s, phases, 'end', t0 + 32 * min);
    expect(s.status).toBe('ended');
  });

  it('formats countdowns', () => {
    expect(formatCountdown(1200)).toBe('20:00');
    expect(formatCountdown(59.2)).toBe('1:00');
    expect(formatCountdown(-5)).toBe('0:00');
    expect(formatCountdown(3725)).toBe('1:02:05');
  });
});

describe('time helpers', () => {
  it('formats and compares times', () => {
    expect(formatTime('13:05')).toBe('1:05 PM');
    expect(formatTime('00:00')).toBe('12:00 AM');
    expect(formatTime('13:05', '24h')).toBe('13:05');
    expect(isValidTime('24:00')).toBe(false);
    expect(overlaps({ start: '09:00', end: '09:20' }, { start: '09:20', end: '09:40' })).toBe(false);
    expect(overlaps({ start: '09:00', end: '09:21' }, { start: '09:20', end: '09:40' })).toBe(true);
    expect(contains({ start: '09:00', end: '10:00' }, { start: '09:00', end: '10:00' })).toBe(true);
  });

  it('week start preference', () => {
    expect(weekdayOf('2026-03-04')).toBe('wed');
    expect(weekStartFor('2026-03-04', 'monday')).toBe('2026-03-02');
    expect(weekStartFor('2026-03-04', 'sunday')).toBe('2026-03-01');
  });
});

describe('CSV', () => {
  it('parses quoted fields, embedded commas, quotes and line breaks', () => {
    expect(parseCsv('\uFEFFa,"b, c","say ""hi"""\r\n"multi\nline",2,3\n\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['multi\nline', '2', '3'],
    ]);
  });

  it('maps student columns by heading and reports bad rows', () => {
    const r = parseStudentCsv('Last Name,First Name,Grade,Student ID,Group\nLee,Ana,2,77,Blue\nKim,,2,,\n');
    expect(r.rows).toEqual([{ firstName: 'Ana', lastName: 'Lee', grade: '2', studentCode: '77', notes: undefined, group: 'Blue' }]);
    expect(r.errors).toEqual(['Row 3: first name is missing.']);
    expect(parseStudentCsv('Name,Age\nA,7').missingColumns).toEqual(['First Name', 'Grade']);
  });

  it('guards against spreadsheet formula injection and keeps negatives', () => {
    expect(escapeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCell('-3')).toBe('-3');
    expect(toCsv(['a'], [['x,y']])).toBe('\uFEFFa\r\n"x,y"\r\n');
  });

  it('exports students, sessions and schedules from sample data', () => {
    const b = buildSampleBackup('2026-03-11');
    const students = b.data.students as unknown as Student[];
    const groups = b.data.groups as unknown as Group[];
    const stations = b.data.stations as unknown as Station[];
    const staff = b.data.staff as unknown as Staff[];
    const schedules = b.data.schedules as unknown as Schedule[];
    const sessions = b.data.sessions as unknown as SessionRecord[];
    const sc = studentsCsv(students, groups).split('\r\n');
    expect(sc[0]).toBe('\uFEFFFirst Name,Last Name,Grade,Student ID,Groups,Status,Notes,Sample');
    expect(sc.length).toBe(22);
    const ses = sessionsCsv(sessions, students, '12h').split('\r\n');
    expect(ses.length).toBe(sessions.length * 5 + 2);
    const sch = schedulesCsv(schedules, groups, stations, staff, students, '12h').split('\r\n');
    expect(sch.length).toBe(4 * 4 * 2 + 2);
    expect(sch.some((l) => l.includes('Ms. Rivera (sample)'))).toBe(true);
  });
});

describe('participation insights', () => {
  const rec = (date: string, station: string, statuses: [string, SessionRecord['students'][number]['status']][]): SessionRecord => ({
    id: date + station,
    createdAt: '',
    updatedAt: '',
    date,
    scheduleName: 'S',
    groupName: 'Blue',
    stationName: station,
    rotationLabel: 'Rotation 1',
    startTime: '09:00',
    endTime: '09:20',
    durationMinutes: 20,
    students: statuses.map(([studentId, status]) => ({ studentId, status })),
    source: 'manual',
  });
  const sessions = [rec('2026-03-02', 'Rug', [['a', 'completed'], ['b', 'absent']]), rec('2026-03-03', 'Desk', [['a', 'missed'], ['b', 'completed']]), rec('2026-03-04', 'Rug', [['a', 'completed'], ['b', 'rescheduled']])];

  it('counts scheduled, completed, missed and stations per student', () => {
    const p = participationByStudent(sessions);
    const a = p.get('a')!;
    expect([a.scheduled, a.completed, a.missed, a.absent]).toEqual([3, 2, 1, 0]);
    expect(a.stations.get('Rug')).toBe(2);
    expect(a.minutes).toBe(40);
    expect(completionRate(a)).toBe(67);
    expect(completionRate(p.get('b'))).toBe(50); // rescheduled is excluded from the rate
    expect(participationByStudent(sessions, '2026-03-03', '2026-03-03').get('a')?.scheduled).toBe(1);
  });

  it('lists missed and absent rotations, newest first', () => {
    const m = missedEntries(sessions);
    expect(m.map((x) => `${x.record.date}:${x.studentId}:${x.status}`)).toEqual(['2026-03-03:a:missed', '2026-03-02:b:absent']);
  });

  it('summarizes station usage', () => {
    const u = stationUsage(sessions);
    expect(u[0]).toMatchObject({ name: 'Rug', sessions: 2, studentVisits: 2, minutes: 40 });
  });

  it('finds active students without a group', () => {
    const st = (id: string, status: 'active' | 'archived' = 'active') => ({ id, firstName: id, lastName: '', grade: '1', status, createdAt: '', updatedAt: '' });
    const groups = [{ id: 'g', name: 'G', color: '', studentIds: ['a'], createdAt: '', updatedAt: '' }];
    expect(unassignedStudents([st('a'), st('b'), st('c', 'archived')], groups).map((s) => s.id)).toEqual(['b']);
  });
});

import { scheduleForDate } from '../src/lib/plan';
describe('schedule for a date', () => {
  const mk = (id: string, days: Schedule['days']) => ({ ...schedule, id, name: id, days });
  const schedules = [mk('A', ['mon']), mk('B', ['tue']), mk('C', [])];
  const plan = (weekStart: string, days: Record<string, string | null>) => ({ id: weekStart, weekStart, days, createdAt: '', updatedAt: '' });
  it('prefers the specific week, then the recurring week, then schedule days', () => {
    const plans = [plan('default', { mon: 'C' }), plan('2026-03-02', { tue: 'C', wed: null })];
    expect(scheduleForDate(plans, schedules, '2026-03-02').schedule?.id).toBe('C'); // default week Monday
    expect(scheduleForDate(plans, schedules, '2026-03-03')).toMatchObject({ source: 'week' });
    expect(scheduleForDate(plans, schedules, '2026-03-04').schedule).toBeNull(); // explicitly none
    expect(scheduleForDate([], schedules, '2026-03-10')).toMatchObject({ source: 'schedule-days' });
    expect(scheduleForDate([], schedules, '2026-03-12')).toMatchObject({ schedule: null, source: 'none' });
  });
});
