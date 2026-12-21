import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import type { Group, Schedule, SessionRecord, Staff, Station, Student, WeekPlan } from '../lib/types';
import type { LiveSession } from '../lib/live';

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true });

export const sortStudents = (a: Student, b: Student) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);

export function useStudents(): Student[] | undefined {
  return useLiveQuery(async () => (await db.students.toArray()).sort(sortStudents), []);
}
export function useGroups(): Group[] | undefined {
  return useLiveQuery(async () => (await db.groups.toArray()).sort(byName), []);
}
export function useStations(): Station[] | undefined {
  return useLiveQuery(async () => (await db.stations.toArray()).sort(byName), []);
}
export function useStaff(): Staff[] | undefined {
  return useLiveQuery(async () => (await db.staff.toArray()).sort(byName), []);
}
export function useSchedules(): Schedule[] | undefined {
  return useLiveQuery(async () => (await db.schedules.toArray()).sort(byName), []);
}
export function useWeekPlans(): WeekPlan[] | undefined {
  return useLiveQuery(() => db.weekPlans.toArray(), []);
}
export function useSessions(): SessionRecord[] | undefined {
  return useLiveQuery(async () => (await db.sessions.toArray()).sort((a, b) => b.date.localeCompare(a.date) || a.startTime.localeCompare(b.startTime) || a.groupName.localeCompare(b.groupName)), []);
}
export function useLive(): LiveSession | null | undefined {
  return useLiveQuery(async () => ((await db.meta.get('live'))?.value as LiveSession | undefined) ?? null, []);
}

/** Everything the scheduler needs, or undefined while loading. */
export function useEngineData() {
  const students = useStudents();
  const groups = useGroups();
  const stations = useStations();
  const staff = useStaff();
  if (!students || !groups || !stations || !staff) return undefined;
  return { students, groups, stations, staff };
}
