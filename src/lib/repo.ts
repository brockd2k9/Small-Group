// Every write goes through this module so integrity rules live in one tested place.
//
// Rules
// - Students are archived before they can be deleted; deleting removes them from
//   groups and from participation lists (session records keep their other data).
// - Deleting a group, station or staff member removes it from every schedule.
//   Assignments that used a deleted station become empty, so the schedule shows
//   a conflict instead of silently changing.
// - Session records store names as well as ids, so history stays readable after
//   a group, station or schedule is deleted.
// - A group never contains the same student twice.

import { db, newId, nowISO } from './db';
import type { ActivityEntry, Assignment, Group, Schedule, ScheduleTemplate, SessionRecord, Staff, Station, Student, WeekPlan, Weekday } from './types';
import { GROUP_COLORS } from './defaults';

const ACTIVITY_LIMIT = 200;

export async function logActivity(text: string, href?: string) {
  const entry: ActivityEntry = { id: newId(), at: nowISO(), text, href };
  await db.activity.add(entry);
  const count = await db.activity.count();
  if (count > ACTIVITY_LIMIT) {
    const old = await db.activity.orderBy('at').limit(count - ACTIVITY_LIMIT).primaryKeys();
    await db.activity.bulkDelete(old);
  }
}

const clean = (s: string | undefined | null) => (s ?? '').trim();
export const fullName = (s: Pick<Student, 'firstName' | 'lastName'>) => `${s.firstName} ${s.lastName}`.trim();

// ---------------------------------------------------------------- Students

export type StudentInput = Pick<Student, 'firstName' | 'lastName' | 'grade'> & Partial<Pick<Student, 'studentCode' | 'notes' | 'status'>>;

export function validateStudent(s: StudentInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!clean(s.firstName)) e.firstName = 'First name is required.';
  if (!clean(s.grade)) e.grade = 'Grade is required.';
  if (clean(s.firstName).length > 60) e.firstName = 'Use 60 characters or fewer.';
  if (clean(s.lastName).length > 60) e.lastName = 'Use 60 characters or fewer.';
  return e;
}

export async function saveStudent(input: StudentInput, id?: string, groupIds?: string[]): Promise<Student> {
  const errors = validateStudent(input);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  const now = nowISO();
  return db.transaction('rw', db.students, db.groups, db.activity, async () => {
    const existing = id ? await db.students.get(id) : undefined;
    const rec: Student = {
      id: existing?.id ?? newId(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      isSample: existing?.isSample,
      firstName: clean(input.firstName),
      lastName: clean(input.lastName),
      grade: clean(input.grade),
      studentCode: clean(input.studentCode) || undefined,
      notes: clean(input.notes) || undefined,
      status: input.status ?? existing?.status ?? 'active',
    };
    await db.students.put(rec);
    if (groupIds) await setStudentGroups(rec.id, groupIds);
    if (!existing) await logActivity(`Added student ${fullName(rec)}`, `#/students/${rec.id}`);
    return rec;
  });
}

/** Make the student a member of exactly these groups. */
export async function setStudentGroups(studentId: string, groupIds: string[]) {
  const want = new Set(groupIds);
  const groups = await db.groups.toArray();
  for (const g of groups) {
    const has = g.studentIds.includes(studentId);
    if (want.has(g.id) && !has) await db.groups.update(g.id, { studentIds: [...g.studentIds, studentId], updatedAt: nowISO() });
    if (!want.has(g.id) && has) await db.groups.update(g.id, { studentIds: g.studentIds.filter((x) => x !== studentId), updatedAt: nowISO() });
  }
}

export async function setStudentStatus(id: string, status: Student['status']) {
  const s = await db.students.get(id);
  if (!s) return;
  await db.transaction('rw', db.students, db.activity, async () => {
    await db.students.update(id, { status, updatedAt: nowISO() });
    await logActivity(`${status === 'archived' ? 'Archived' : 'Restored'} student ${fullName(s)}`, `#/students/${id}`);
  });
}

/** Permanently delete an archived student. */
export async function deleteStudent(id: string) {
  const s = await db.students.get(id);
  if (!s) return;
  if (s.status !== 'archived') throw new Error('Archive the student before deleting them permanently.');
  await db.transaction('rw', [db.students, db.groups, db.sessions, db.activity], async () => {
    await db.students.delete(id);
    for (const g of await db.groups.toArray()) {
      if (g.studentIds.includes(id)) await db.groups.update(g.id, { studentIds: g.studentIds.filter((x) => x !== id) });
    }
    for (const rec of await db.sessions.toArray()) {
      if (rec.students.some((p) => p.studentId === id)) await db.sessions.update(rec.id, { students: rec.students.filter((p) => p.studentId !== id) });
    }
    await logActivity(`Deleted student ${fullName(s)}`);
  });
}

export interface ImportRow {
  firstName: string;
  lastName: string;
  grade: string;
  studentCode?: string;
  notes?: string;
  group?: string;
}

/**
 * Add imported students. Rows that match an existing student (same student ID,
 * or same first name, last name and grade) are skipped, never overwritten.
 */
export async function importStudents(rows: ImportRow[]): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;
  await db.transaction('rw', [db.students, db.groups, db.activity], async () => {
    const existing = await db.students.toArray();
    const key = (r: { firstName: string; lastName: string; grade: string }) => `${r.firstName.trim().toLowerCase()}|${r.lastName.trim().toLowerCase()}|${r.grade.trim().toLowerCase()}`;
    const codes = new Set(existing.map((s) => s.studentCode?.toLowerCase()).filter(Boolean));
    const keys = new Set(existing.map(key));
    const groups = await db.groups.toArray();
    const now = nowISO();
    for (const r of rows) {
      if (Object.keys(validateStudent(r)).length) {
        skipped++;
        continue;
      }
      if ((r.studentCode && codes.has(r.studentCode.toLowerCase())) || keys.has(key(r))) {
        skipped++;
        continue;
      }
      const rec: Student = { id: newId(), createdAt: now, updatedAt: now, firstName: clean(r.firstName), lastName: clean(r.lastName), grade: clean(r.grade), studentCode: clean(r.studentCode) || undefined, notes: clean(r.notes) || undefined, status: 'active' };
      await db.students.add(rec);
      keys.add(key(rec));
      if (rec.studentCode) codes.add(rec.studentCode.toLowerCase());
      added++;
      const gname = clean(r.group).toLowerCase();
      if (gname) {
        let g = groups.find((x) => x.name.trim().toLowerCase() === gname);
        if (!g) {
          g = { id: newId(), name: clean(r.group), color: GROUP_COLORS[groups.length % GROUP_COLORS.length], studentIds: [], createdAt: now, updatedAt: now };
          groups.push(g);
          await db.groups.add(g);
        }
        g.studentIds = [...g.studentIds, rec.id];
        await db.groups.update(g.id, { studentIds: g.studentIds });
      }
    }
    if (added) await logActivity(`Imported ${added} student${added === 1 ? '' : 's'} from CSV`, '#/students');
  });
  return { added, skipped };
}

// ---------------------------------------------------------------- Groups

export type GroupInput = Omit<Group, 'id' | 'createdAt' | 'updatedAt' | 'isSample'>;

export async function saveGroup(input: GroupInput, id?: string): Promise<Group> {
  if (!clean(input.name)) throw new Error('Group name is required.');
  const now = nowISO();
  return db.transaction('rw', db.groups, db.activity, async () => {
    const existing = id ? await db.groups.get(id) : undefined;
    const dupe = (await db.groups.toArray()).find((g) => g.id !== id && g.name.trim().toLowerCase() === clean(input.name).toLowerCase());
    if (dupe) throw new Error(`A group named "${dupe.name}" already exists.`);
    const rec: Group = {
      ...input,
      id: existing?.id ?? newId(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      isSample: existing?.isSample,
      name: clean(input.name),
      studentIds: [...new Set(input.studentIds)],
      subject: clean(input.subject) || undefined,
      targetSkill: clean(input.targetSkill) || undefined,
      notes: clean(input.notes) || undefined,
      preferredStationId: input.preferredStationId || undefined,
      preferredMinutes: input.preferredMinutes && input.preferredMinutes > 0 ? Math.round(input.preferredMinutes) : undefined,
    };
    await db.groups.put(rec);
    if (!existing) await logActivity(`Created group ${rec.name}`, `#/groups/${rec.id}`);
    return rec;
  });
}

/** Add students to a group. Students already in the group are ignored (no duplicates). */
export async function addStudentsToGroup(groupId: string, studentIds: string[]): Promise<number> {
  const g = await db.groups.get(groupId);
  if (!g) throw new Error('Group not found.');
  const fresh = [...new Set(studentIds)].filter((id) => !g.studentIds.includes(id));
  if (fresh.length) await db.groups.update(groupId, { studentIds: [...g.studentIds, ...fresh], updatedAt: nowISO() });
  return fresh.length;
}

export async function removeStudentFromGroup(groupId: string, studentId: string) {
  const g = await db.groups.get(groupId);
  if (!g) return;
  await db.groups.update(groupId, { studentIds: g.studentIds.filter((x) => x !== studentId), updatedAt: nowISO() });
}

export async function duplicateGroup(id: string): Promise<Group> {
  const g = await db.groups.get(id);
  if (!g) throw new Error('Group not found.');
  const names = new Set((await db.groups.toArray()).map((x) => x.name.toLowerCase()));
  let name = `${g.name} (copy)`;
  for (let i = 2; names.has(name.toLowerCase()); i++) name = `${g.name} (copy ${i})`;
  const now = nowISO();
  const copy: Group = { ...g, id: newId(), name, createdAt: now, updatedAt: now, isSample: undefined };
  await db.transaction('rw', db.groups, db.activity, async () => {
    await db.groups.add(copy);
    await logActivity(`Duplicated group ${g.name}`, `#/groups/${copy.id}`);
  });
  return copy;
}

export async function deleteGroup(id: string) {
  const g = await db.groups.get(id);
  if (!g) return;
  await db.transaction('rw', [db.groups, db.schedules, db.activity], async () => {
    await db.groups.delete(id);
    for (const s of await db.schedules.toArray()) {
      if (!s.groupIds.includes(id) && !s.rules.some((r) => r.groupId === id || r.otherGroupId === id)) continue;
      await db.schedules.update(s.id, {
        groupIds: s.groupIds.filter((x) => x !== id),
        assignments: s.assignments.filter((a) => a.groupId !== id),
        generated: s.generated?.filter((a) => a.groupId !== id) ?? null,
        rules: s.rules.filter((r) => r.groupId !== id && r.otherGroupId !== id),
        updatedAt: nowISO(),
      });
    }
    await logActivity(`Deleted group ${g.name}`);
  });
}

// ---------------------------------------------------------------- Stations

export type StationInput = Omit<Station, 'id' | 'createdAt' | 'updatedAt' | 'isSample'>;

export function validateStation(s: StationInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!clean(s.name)) e.name = 'Station name is required.';
  if (!Number.isInteger(s.capacity) || s.capacity < 1 || s.capacity > 99) e.capacity = 'Capacity must be a whole number from 1 to 99.';
  for (const w of s.availableTimes) if (!(w.start < w.end)) e.availableTimes = 'Each available time must end after it starts.';
  return e;
}

export async function saveStation(input: StationInput, id?: string): Promise<Station> {
  const errors = validateStation(input);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  const now = nowISO();
  return db.transaction('rw', db.stations, db.activity, async () => {
    const existing = id ? await db.stations.get(id) : undefined;
    const rec: Station = {
      ...input,
      id: existing?.id ?? newId(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      isSample: existing?.isSample,
      name: clean(input.name),
      description: clean(input.description) || undefined,
      subject: clean(input.subject) || undefined,
      location: clean(input.location) || undefined,
      materials: clean(input.materials) || undefined,
      staffId: input.teacherLed ? input.staffId || undefined : undefined,
    };
    await db.stations.put(rec);
    if (!existing) await logActivity(`Created station ${rec.name}`, '#/stations');
    return rec;
  });
}

export async function deleteStation(id: string) {
  const st = await db.stations.get(id);
  if (!st) return;
  await db.transaction('rw', [db.stations, db.schedules, db.groups, db.activity], async () => {
    await db.stations.delete(id);
    for (const s of await db.schedules.toArray()) {
      const uses = s.stationIds.includes(id) || s.assignments.some((a) => a.stationId === id) || s.rules.some((r) => r.stationId === id);
      if (!uses) continue;
      const strip = (list: Assignment[]) => list.map((a) => (a.stationId === id ? { groupId: a.groupId, blockId: a.blockId, stationId: null } : a));
      await db.schedules.update(s.id, {
        stationIds: s.stationIds.filter((x) => x !== id),
        assignments: strip(s.assignments),
        generated: s.generated ? strip(s.generated) : null,
        rules: s.rules.filter((r) => r.stationId !== id),
        updatedAt: nowISO(),
      });
    }
    for (const g of await db.groups.toArray()) if (g.preferredStationId === id) await db.groups.update(g.id, { preferredStationId: undefined });
    await logActivity(`Deleted station ${st.name}`);
  });
}

// ---------------------------------------------------------------- Staff

export async function saveStaff(name: string, role?: string, id?: string): Promise<Staff> {
  if (!clean(name)) throw new Error('Name is required.');
  const now = nowISO();
  const existing = id ? await db.staff.get(id) : undefined;
  const rec: Staff = { id: existing?.id ?? newId(), createdAt: existing?.createdAt ?? now, updatedAt: now, isSample: existing?.isSample, name: clean(name), role: clean(role) || undefined };
  await db.staff.put(rec);
  return rec;
}

export async function deleteStaff(id: string) {
  await db.transaction('rw', [db.staff, db.schedules, db.stations], async () => {
    await db.staff.delete(id);
    for (const s of await db.schedules.toArray()) {
      if (s.staff.some((x) => x.staffId === id)) await db.schedules.update(s.id, { staff: s.staff.filter((x) => x.staffId !== id), updatedAt: nowISO() });
    }
    for (const st of await db.stations.toArray()) if (st.staffId === id) await db.stations.update(st.id, { staffId: undefined });
  });
}

/** Make sure at least one adult exists (the teacher), creating one from settings if needed. */
export async function ensureDefaultStaff(teacherName: string): Promise<Staff> {
  const all = await db.staff.toArray();
  const real = all.find((s) => !s.isSample);
  if (real) return real;
  if (all.length) return all[0];
  return saveStaff(teacherName.trim() || 'Classroom teacher', 'Teacher');
}

// ---------------------------------------------------------------- Schedules

export async function saveSchedule(s: Schedule): Promise<Schedule> {
  if (!clean(s.name)) throw new Error('Schedule name is required.');
  const now = nowISO();
  const existing = await db.schedules.get(s.id);
  const rec: Schedule = { ...s, name: clean(s.name), updatedAt: now, createdAt: existing?.createdAt ?? s.createdAt ?? now };
  await db.transaction('rw', db.schedules, db.activity, async () => {
    await db.schedules.put(rec);
    if (!existing) await logActivity(`Created schedule ${rec.name}`, `#/builder/${rec.id}`);
  });
  return rec;
}

/** Save only the assignments (used by the grid editor for frequent small edits). */
export async function saveAssignments(scheduleId: string, assignments: Assignment[]) {
  await db.schedules.update(scheduleId, { assignments, updatedAt: nowISO() });
}

export async function duplicateSchedule(id: string, name?: string, days?: Weekday[]): Promise<Schedule> {
  const s = await db.schedules.get(id);
  if (!s) throw new Error('Schedule not found.');
  const now = nowISO();
  // Block ids are regenerated so the copy is fully independent.
  const map = new Map(s.blocks.map((b) => [b.id, newId()]));
  const remap = (list: Assignment[] | null | undefined) => list?.map((a) => ({ ...a, blockId: map.get(a.blockId) ?? a.blockId })) ?? null;
  const copy: Schedule = {
    ...structuredClone(s),
    id: newId(),
    name: name ?? `${s.name} (copy)`,
    days: days ?? s.days,
    blocks: s.blocks.map((b) => ({ ...b, id: map.get(b.id)! })),
    assignments: remap(s.assignments) ?? [],
    generated: remap(s.generated),
    createdAt: now,
    updatedAt: now,
    isSample: undefined,
  };
  await db.transaction('rw', db.schedules, db.activity, async () => {
    await db.schedules.add(copy);
    await logActivity(`Duplicated schedule ${s.name}`, `#/builder/${copy.id}`);
  });
  return copy;
}

export async function deleteSchedule(id: string) {
  const s = await db.schedules.get(id);
  if (!s) return;
  await db.transaction('rw', [db.schedules, db.weekPlans, db.activity, db.meta], async () => {
    await db.schedules.delete(id);
    for (const w of await db.weekPlans.toArray()) {
      const days = { ...w.days };
      let changed = false;
      for (const k of Object.keys(days) as Weekday[]) {
        if (days[k] === id) {
          days[k] = null;
          changed = true;
        }
      }
      if (changed) await db.weekPlans.update(w.id, { days, updatedAt: nowISO() });
    }
    const live = (await db.meta.get('live'))?.value as { scheduleId?: string } | undefined;
    if (live?.scheduleId === id) await db.meta.delete('live');
    await logActivity(`Deleted schedule ${s.name}`);
  });
}

// ---------------------------------------------------------------- Week plans

export async function getWeekPlan(weekStart: string): Promise<WeekPlan | undefined> {
  return db.weekPlans.where('weekStart').equals(weekStart).first();
}

export async function setWeekDay(weekStart: string, day: Weekday, scheduleId: string | null) {
  await db.transaction('rw', db.weekPlans, async () => {
    const now = nowISO();
    const plan = await getWeekPlan(weekStart);
    if (plan) await db.weekPlans.update(plan.id, { days: { ...plan.days, [day]: scheduleId }, updatedAt: now });
    else await db.weekPlans.add({ id: newId(), weekStart, days: { [day]: scheduleId }, createdAt: now, updatedAt: now });
  });
}

/** Remove a day from a week plan so it falls back to the recurring week (or the schedule's own days). */
export async function unsetWeekDay(weekStart: string, day: Weekday) {
  await db.transaction('rw', db.weekPlans, async () => {
    const plan = await getWeekPlan(weekStart);
    if (!plan || !(day in plan.days)) return;
    const days = { ...plan.days };
    delete days[day];
    await db.weekPlans.update(plan.id, { days, updatedAt: nowISO() });
  });
}

export async function setWeekNotes(weekStart: string, notes: string) {
  await db.transaction('rw', db.weekPlans, async () => {
    const now = nowISO();
    const plan = await getWeekPlan(weekStart);
    if (plan) await db.weekPlans.update(plan.id, { notes: notes || undefined, updatedAt: now });
    else if (notes.trim()) await db.weekPlans.add({ id: newId(), weekStart, days: {}, notes, createdAt: now, updatedAt: now });
  });
}

/** Copy one week's plan (including the "default" recurring week) to another week. Existing days are replaced. */
export async function copyWeekPlan(fromWeek: string, toWeek: string) {
  const from = await getWeekPlan(fromWeek);
  if (!from) throw new Error('There is nothing planned in that week to copy.');
  await db.transaction('rw', db.weekPlans, db.activity, async () => {
    const now = nowISO();
    const to = await getWeekPlan(toWeek);
    if (to) await db.weekPlans.update(to.id, { days: { ...from.days }, updatedAt: now });
    else await db.weekPlans.add({ id: newId(), weekStart: toWeek, days: { ...from.days }, createdAt: now, updatedAt: now });
    await logActivity(`Copied week plan to the week of ${toWeek}`, `#/planner?week=${toWeek}`);
  });
}

export async function clearWeekPlan(weekStart: string) {
  const p = await getWeekPlan(weekStart);
  if (p) await db.weekPlans.delete(p.id);
}

/**
 * The schedule planned for a date: the specific week's plan if it sets that
 * day, otherwise the recurring default week. Returns undefined when nothing is planned.
 */
export function resolveScheduleId(plans: WeekPlan[], weekStartISO: string, day: Weekday): string | null | undefined {
  const week = plans.find((p) => p.weekStart === weekStartISO);
  if (week && day in week.days) return week.days[day] ?? null;
  const def = plans.find((p) => p.weekStart === 'default');
  if (def && day in def.days) return def.days[day] ?? null;
  return undefined;
}

// ---------------------------------------------------------------- Sessions

export async function addSessionRecords(records: Omit<SessionRecord, 'id' | 'createdAt' | 'updatedAt'>[]): Promise<SessionRecord[]> {
  const now = nowISO();
  const out = records.map((r) => ({ ...r, id: newId(), createdAt: now, updatedAt: now }));
  await db.transaction('rw', db.sessions, db.activity, async () => {
    await db.sessions.bulkAdd(out);
    if (out.length) await logActivity(`Recorded ${out.length} rotation session${out.length === 1 ? '' : 's'} for ${out[0].date}`, `#/history?from=${out[0].date}&to=${out[0].date}`);
  });
  return out;
}

export async function updateSessionRecord(id: string, patch: Partial<Omit<SessionRecord, 'id' | 'createdAt'>>) {
  await db.sessions.update(id, { ...patch, updatedAt: nowISO() });
}

export async function deleteSessionRecord(id: string) {
  await db.sessions.delete(id);
}

// ---------------------------------------------------------------- Templates

export async function saveTemplate(t: Omit<ScheduleTemplate, 'id' | 'createdAt' | 'updatedAt'>, id?: string): Promise<ScheduleTemplate> {
  if (!clean(t.name)) throw new Error('Template name is required.');
  const now = nowISO();
  const existing = id ? await db.templates.get(id) : undefined;
  const rec: ScheduleTemplate = { ...t, builtIn: false, name: clean(t.name), id: existing?.id ?? newId(), createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.templates.put(rec);
  return rec;
}

export async function deleteTemplate(id: string) {
  await db.templates.delete(id);
}
