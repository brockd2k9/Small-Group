import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SgrmDatabase, useDatabase, db, newId } from '../src/lib/db';
import * as repo from '../src/lib/repo';
import { createBackup, restoreBackup, undoLastRestore, validateBackupText, clearAllData, removeSampleData, hasPreRestoreBackup } from '../src/lib/backup';
import { buildSampleBackup, loadSampleData } from '../src/lib/sample';
import { analyzeSchedule } from '../src/lib/scheduler';
import type { Schedule, Station } from '../src/lib/types';

let n = 0;
beforeEach(async () => {
  const instance = new SgrmDatabase(`test-${++n}`);
  await instance.open();
  useDatabase(instance);
});

const stationInput = (name: string, extra: Partial<Station> = {}) => ({
  name,
  capacity: 6,
  type: 'independent' as const,
  availableDays: [],
  availableTimes: [],
  teacherLed: false,
  allowSharing: false,
  active: true,
  ...extra,
});

describe('students', () => {
  it('adds, edits, archives, restores and requires archiving before delete', async () => {
    const s = await repo.saveStudent({ firstName: ' Avery ', lastName: 'Test', grade: '2' });
    expect(s.firstName).toBe('Avery');
    expect(s.status).toBe('active');
    await repo.saveStudent({ firstName: 'Avery', lastName: 'Tested', grade: '3' }, s.id);
    expect((await db.students.get(s.id))?.lastName).toBe('Tested');
    await expect(repo.deleteStudent(s.id)).rejects.toThrow(/Archive/);
    await repo.setStudentStatus(s.id, 'archived');
    expect((await db.students.get(s.id))?.status).toBe('archived');
    await repo.setStudentStatus(s.id, 'active');
    expect((await db.students.get(s.id))?.status).toBe('active');
  });

  it('rejects missing first name or grade', async () => {
    await expect(repo.saveStudent({ firstName: '', lastName: 'X', grade: '2' })).rejects.toThrow(/First name/);
    await expect(repo.saveStudent({ firstName: 'A', lastName: 'X', grade: '' })).rejects.toThrow(/Grade/);
  });

  it('delete cascades to group memberships and participation lists', async () => {
    const s = await repo.saveStudent({ firstName: 'A', lastName: 'B', grade: '1' });
    const g = await repo.saveGroup({ name: 'Blue', color: '#000', studentIds: [s.id] });
    await repo.addSessionRecords([{ date: '2026-03-02', scheduleName: 'X', groupName: 'Blue', groupId: g.id, stationName: 'Rug', rotationLabel: 'Rotation 1', startTime: '09:00', endTime: '09:20', durationMinutes: 20, students: [{ studentId: s.id, status: 'completed' }], source: 'manual' }]);
    await repo.setStudentStatus(s.id, 'archived');
    await repo.deleteStudent(s.id);
    expect((await db.groups.get(g.id))?.studentIds).toEqual([]);
    expect((await db.sessions.toArray())[0].students).toEqual([]);
  });

  it('student can belong to several groups; setStudentGroups is exact', async () => {
    const s = await repo.saveStudent({ firstName: 'A', lastName: 'B', grade: '1' });
    const g1 = await repo.saveGroup({ name: 'Reading A', color: '#000', studentIds: [] });
    const g2 = await repo.saveGroup({ name: 'Math B', color: '#000', studentIds: [] });
    await repo.setStudentGroups(s.id, [g1.id, g2.id]);
    expect((await db.groups.toArray()).filter((g) => g.studentIds.includes(s.id)).length).toBe(2);
    await repo.setStudentGroups(s.id, [g2.id]);
    expect((await db.groups.get(g1.id))?.studentIds).toEqual([]);
  });

  it('CSV import skips duplicates and creates named groups', async () => {
    await repo.saveStudent({ firstName: 'Ana', lastName: 'Lee', grade: '2' });
    const res = await repo.importStudents([
      { firstName: 'Ana', lastName: 'Lee', grade: '2' },
      { firstName: 'Bo', lastName: 'Kim', grade: '2', group: 'Blue Group' },
      { firstName: 'Cy', lastName: 'Ng', grade: '2', group: 'blue group' },
      { firstName: '', lastName: 'Nobody', grade: '2' },
    ]);
    expect(res).toEqual({ added: 2, skipped: 2 });
    const groups = await db.groups.toArray();
    expect(groups.length).toBe(1);
    expect(groups[0].studentIds.length).toBe(2);
  });
});

describe('groups', () => {
  it('prevents duplicate students in a group and duplicate group names', async () => {
    const s = await repo.saveStudent({ firstName: 'A', lastName: 'B', grade: '1' });
    const g = await repo.saveGroup({ name: 'Blue', color: '#000', studentIds: [s.id, s.id] });
    expect(g.studentIds).toEqual([s.id]);
    expect(await repo.addStudentsToGroup(g.id, [s.id])).toBe(0);
    expect((await db.groups.get(g.id))?.studentIds).toEqual([s.id]);
    await expect(repo.saveGroup({ name: ' blue ', color: '#111', studentIds: [] })).rejects.toThrow(/already exists/);
  });

  it('duplicates a group with a unique name', async () => {
    const g = await repo.saveGroup({ name: 'Blue', color: '#000', studentIds: [] });
    const c1 = await repo.duplicateGroup(g.id);
    const c2 = await repo.duplicateGroup(g.id);
    expect([c1.name, c2.name]).toEqual(['Blue (copy)', 'Blue (copy 2)']);
  });

  it('deleting a group removes it from schedules and rules', async () => {
    const g = await repo.saveGroup({ name: 'Blue', color: '#000', studentIds: [] });
    const sched = await repo.saveSchedule(emptySchedule({ groupIds: [g.id], rules: [{ id: 'r', type: 'require-teacher-led', strength: 'required', groupId: g.id }], assignments: [{ groupId: g.id, blockId: 'b1', stationId: null }] }));
    await repo.deleteGroup(g.id);
    const after = (await db.schedules.get(sched.id))!;
    expect(after.groupIds).toEqual([]);
    expect(after.rules).toEqual([]);
    expect(after.assignments).toEqual([]);
  });
});

function emptySchedule(extra: Partial<Schedule> = {}): Schedule {
  return {
    id: newId(),
    name: 'Test schedule',
    days: ['mon'],
    startTime: '09:00',
    endTime: '10:00',
    blocks: [{ id: 'b1', kind: 'rotation', start: '09:00', end: '09:20' }],
    groupIds: [],
    stationIds: [],
    staff: [],
    rules: [],
    repeatPolicy: 'avoid',
    usePreferredStations: true,
    assignments: [],
    createdAt: '',
    updatedAt: '',
    ...extra,
  };
}

describe('stations', () => {
  it('validates capacity and time windows', async () => {
    await expect(repo.saveStation(stationInput('Bad', { capacity: 0 }))).rejects.toThrow(/Capacity/);
    await expect(repo.saveStation(stationInput('Bad', { availableTimes: [{ start: '10:00', end: '09:00' }] }))).rejects.toThrow(/end after/);
  });

  it('deleting a station empties its assignments (surfacing a conflict) instead of silently reassigning', async () => {
    const st = await repo.saveStation(stationInput('Rug'));
    const g = await repo.saveGroup({ name: 'Blue', color: '#000', studentIds: [], preferredStationId: st.id });
    const sched = await repo.saveSchedule(emptySchedule({ groupIds: [g.id], stationIds: [st.id], assignments: [{ groupId: g.id, blockId: 'b1', stationId: st.id, locked: true }] }));
    await repo.deleteStation(st.id);
    const after = (await db.schedules.get(sched.id))!;
    expect(after.stationIds).toEqual([]);
    expect(after.assignments).toEqual([{ groupId: g.id, blockId: 'b1', stationId: null }]);
    expect((await db.groups.get(g.id))?.preferredStationId).toBeUndefined();
    const a = analyzeSchedule({ schedule: after, groups: await db.groups.toArray(), stations: [], staff: [], students: [] });
    expect(a.conflicts.some((c) => c.code === 'unassigned')).toBe(true);
  });
});

describe('schedules and week plans', () => {
  it('duplicates a schedule with independent block ids', async () => {
    const s = await repo.saveSchedule(emptySchedule({ assignments: [{ groupId: 'g', blockId: 'b1', stationId: 'x' }] }));
    const copy = await repo.duplicateSchedule(s.id, 'Tuesday copy', ['tue']);
    expect(copy.blocks[0].id).not.toBe('b1');
    expect(copy.assignments[0].blockId).toBe(copy.blocks[0].id);
    expect(copy.days).toEqual(['tue']);
  });

  it('resolves a date: specific week first, then the recurring week', async () => {
    await repo.setWeekDay('default', 'mon', 'A');
    await repo.setWeekDay('2026-03-02', 'mon', 'B');
    await repo.setWeekDay('2026-03-02', 'tue', null);
    const plans = await db.weekPlans.toArray();
    expect(repo.resolveScheduleId(plans, '2026-03-02', 'mon')).toBe('B');
    expect(repo.resolveScheduleId(plans, '2026-03-09', 'mon')).toBe('A');
    expect(repo.resolveScheduleId(plans, '2026-03-02', 'tue')).toBeNull();
    expect(repo.resolveScheduleId(plans, '2026-03-02', 'wed')).toBeUndefined();
  });

  it('duplicates a previous week', async () => {
    await repo.setWeekDay('2026-03-02', 'mon', 'A');
    await repo.setWeekDay('2026-03-02', 'fri', 'C');
    await repo.copyWeekPlan('2026-03-02', '2026-03-09');
    const p = await repo.getWeekPlan('2026-03-09');
    expect(p?.days).toEqual({ mon: 'A', fri: 'C' });
    await expect(repo.copyWeekPlan('2026-01-05', '2026-03-16')).rejects.toThrow(/nothing planned/);
  });

  it('deleting a schedule clears it from week plans', async () => {
    const s = await repo.saveSchedule(emptySchedule());
    await repo.setWeekDay('default', 'mon', s.id);
    await repo.deleteSchedule(s.id);
    expect((await repo.getWeekPlan('default'))?.days.mon).toBeNull();
  });
});

describe('backup and restore', () => {
  it('round-trips every table and relationship', async () => {
    await loadSampleData('2026-03-11');
    const b = await createBackup();
    const text = JSON.stringify(b);
    const v = validateBackupText(text);
    expect(v.ok).toBe(true);
    expect(v.counts?.students).toBe(20);
    await clearAllData();
    expect(await db.students.count()).toBe(0);
    await restoreBackup(v.backup!, 'replace');
    expect(await db.students.count()).toBe(20);
    expect(await db.groups.count()).toBe(4);
    expect(await db.stations.count()).toBe(5);
    const sched = (await db.schedules.toArray()).find((s) => s.name === 'Literacy Rotations')!;
    const analysis = analyzeSchedule({ schedule: sched, groups: await db.groups.toArray(), stations: await db.stations.toArray(), staff: await db.staff.toArray(), students: await db.students.toArray() });
    expect(analysis.valid).toBe(true);
    expect((await db.sessions.count()) > 0).toBe(true);
  });

  it('merge adds only missing records and never overwrites', async () => {
    const s = await repo.saveStudent({ firstName: 'Mine', lastName: 'Own', grade: '2' });
    const b = await createBackup();
    await repo.saveStudent({ firstName: 'Changed', lastName: 'Own', grade: '2' }, s.id);
    const other = await repo.saveStudent({ firstName: 'New', lastName: 'One', grade: '2' });
    await db.students.delete(other.id);
    const res = await restoreBackup(b, 'merge');
    expect(res.skipped).toBe(2); // the student and its "Added student" activity entry
    expect((await db.students.get(s.id))?.firstName).toBe('Changed');
  });

  it('merge skips a week that is already planned locally', async () => {
    await repo.setWeekDay('default', 'mon', 'mine');
    const b = await createBackup();
    b.data.weekPlans = [{ id: 'other-id', weekStart: 'default', days: { mon: 'theirs' }, createdAt: '', updatedAt: '' }];
    await restoreBackup(b, 'merge');
    expect((await repo.getWeekPlan('default'))?.days.mon).toBe('mine');
  });

  it('replace can be undone', async () => {
    await repo.saveStudent({ firstName: 'Keep', lastName: 'Me', grade: '2' });
    const empty = await createBackup();
    empty.data.students = [];
    await restoreBackup(empty, 'replace');
    expect(await db.students.count()).toBe(0);
    expect(await hasPreRestoreBackup()).toBeTruthy();
    await undoLastRestore();
    expect(await db.students.count()).toBe(1);
  });

  it('rejects malformed and foreign files with clear messages', () => {
    expect(validateBackupText('not json').errors[0]).toMatch(/not valid JSON/);
    expect(validateBackupText('{"app":"reading-intervention-manager","formatVersion":1,"data":{}}').errors[0]).toMatch(/not created by Small Group Rotation Manager/);
    const v = validateBackupText(JSON.stringify({ app: 'small-group-rotation-manager', formatVersion: 1, data: { students: [{ id: 'a' }], stations: [{ id: 's', name: 'X', type: 'independent', capacity: 'six', availableDays: [], availableTimes: [] }] } }));
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => /missing "firstName"/.test(e))).toBe(true);
    expect(v.errors.some((e) => /invalid "capacity"/.test(e))).toBe(true);
    expect(validateBackupText(JSON.stringify({ app: 'small-group-rotation-manager', formatVersion: 99, data: {} })).errors[0]).toMatch(/newer version/);
  });

  it('a failed restore leaves existing data untouched', async () => {
    await repo.saveStudent({ firstName: 'Safe', lastName: 'Record', grade: '2' });
    const bad = await createBackup();
    // two records with the same id make bulkAdd fail mid-transaction
    bad.data.students = [{ id: 'dup', firstName: 'A', grade: '1', status: 'active' }, { id: 'dup', firstName: 'B', grade: '1', status: 'active' }];
    await expect(restoreBackup(bad, 'replace')).rejects.toBeTruthy();
    expect((await db.students.toArray()).map((s) => s.firstName)).toEqual(['Safe']);
  });
});

describe('sample data', () => {
  it('builds a valid backup with 20 students, 4 groups, 5 stations and completed and missed sessions', () => {
    const b = buildSampleBackup('2026-03-11');
    const v = validateBackupText(JSON.stringify(b));
    expect(v.ok).toBe(true);
    expect(b.data.students.length).toBe(20);
    expect(b.data.groups.length).toBe(4);
    expect(b.data.stations.length).toBe(5);
    expect(b.data.schedules.length).toBe(2);
    expect(b.data.weekPlans.length).toBe(1);
    const statuses = b.data.sessions.flatMap((s) => (s.students as { status: string }[]).map((p) => p.status));
    expect(statuses).toContain('completed');
    expect(statuses).toContain('missed');
    expect(statuses).toContain('absent');
    for (const t of Object.values(b.data)) for (const r of t) expect(r.isSample).toBe(true);
  });

  it('removing sample data keeps the user own records and cleans references', async () => {
    const mine = await repo.saveStudent({ firstName: 'Mine', lastName: 'Own', grade: '2' });
    await loadSampleData('2026-03-11');
    const g = await repo.saveGroup({ name: 'My Group', color: '#000', studentIds: [mine.id, 'sample-student-1'] });
    const st = (await db.stations.toArray()).find((s) => s.isSample)!;
    const mySched = await repo.saveSchedule(emptySchedule({ groupIds: [g.id, 'sample-group-1'], stationIds: [st.id], assignments: [{ groupId: g.id, blockId: 'b1', stationId: st.id }] }));
    await removeSampleData();
    expect((await db.students.toArray()).map((s) => s.firstName)).toEqual(['Mine']);
    expect((await db.groups.get(g.id))?.studentIds).toEqual([mine.id]);
    const after = (await db.schedules.get(mySched.id))!;
    expect(after.groupIds).toEqual([g.id]);
    expect(after.stationIds).toEqual([]);
    expect(after.assignments[0].stationId).toBeNull();
    expect(await db.sessions.count()).toBe(0);
  });
});
