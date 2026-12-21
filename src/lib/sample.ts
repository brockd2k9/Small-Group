// Fictional sample data for exploring the application. Every record has
// isSample: true and every name is invented. Dates are relative to "today".
import type { BackupFile } from './backup';
import { APP_VERSION, BACKUP_APP_ID, BACKUP_FORMAT_VERSION } from './backup';
import type { Group, ParticipationStatus, Schedule, SessionRecord, Staff, Station, Student, WeekPlan, Weekday } from './types';
import { buildTimeline, generateSchedule, rotationSlots } from './scheduler';
import { addDays, parseISODate, weekdayOf } from './dates';
import { durationMinutes } from './time';

const FIRST = ['Amara', 'Ben', 'Carmen', 'Dev', 'Elena', 'Felix', 'Grace', 'Hiro', 'Isla', 'Jonah', 'Kira', 'Leo', 'Maya', 'Nico', 'Olive', 'Priya', 'Quinn', 'Rosa', 'Sami', 'Theo'];
const LAST = ['Abbott', 'Brightwater', 'Castell', 'Dunmore', 'Everly', 'Fairbank', 'Glenwood', 'Hollis', 'Ivers', 'Juniper', 'Kettering', 'Larkspur', 'Merriweather', 'Northcott', 'Oakley', 'Pemberton', 'Quill', 'Redfern', 'Stillwell', 'Thornbury'];

export function buildSampleBackup(today: string): BackupFile {
  const at = `${today}T08:00:00.000Z`;
  const base = { createdAt: at, updatedAt: at, isSample: true as const };

  const students: Student[] = FIRST.map((f, i) => ({ ...base, id: `sample-student-${i + 1}`, firstName: f, lastName: LAST[i], grade: '2', status: 'active', studentCode: `S-${String(101 + i)}` }));
  students[3].notes = 'Fictional note: prefers seating near the board.';

  const groupDefs: [string, string, string, string][] = [
    ['Blue Group', '#6C8FB3', 'Reading', 'Short vowel sounds'],
    ['Green Group', '#78947E', 'Reading', 'Consonant blends'],
    ['Gold Group', '#D3A65A', 'Reading', 'Reading fluency'],
    ['Red Group', '#B4534A', 'Reading', 'Comprehension: main idea'],
  ];
  const groups: Group[] = groupDefs.map(([name, color, subject, skill], i) => ({ ...base, id: `sample-group-${i + 1}`, name, color, subject, targetSkill: skill, studentIds: students.slice(i * 5, i * 5 + 5).map((s) => s.id), preferredMinutes: 20 }));
  groups[2].notes = 'Fictional note: practise repeated reading with timers.';

  const staff: Staff[] = [{ ...base, id: 'sample-staff-teacher', name: 'Ms. Rivera (sample)', role: 'Teacher' }];

  const st = (id: string, name: string, extra: Partial<Station>): Station => ({
    ...base,
    id: `sample-station-${id}`,
    name,
    capacity: 6,
    type: 'independent',
    availableDays: [],
    availableTimes: [],
    teacherLed: false,
    allowSharing: false,
    active: true,
    ...extra,
  });
  const stations: Station[] = [
    st('teacher', 'Teacher Table', { type: 'teacher-led', teacherLed: true, location: 'Back kidney table', materials: 'Leveled readers, whiteboards', description: 'Guided small-group lesson.' }),
    st('reading', 'Independent Reading', { location: 'Reading corner', materials: 'Book bins', description: 'Read-to-self with book bins.' }),
    st('wordwork', 'Word Work', { location: 'Center tables', materials: 'Letter tiles, word cards' }),
    st('tech', 'Technology', { type: 'technology', capacity: 5, location: 'Computer counter', materials: '5 tablets', availableTimes: [{ start: '08:00', end: '11:30' }, { start: '12:30', end: '15:00' }] }),
    st('partner', 'Partner Work', { type: 'partner', capacity: 10, allowSharing: true, location: 'Carpet', materials: 'Math games, partner reading cards' }),
  ];

  let n = 0;
  const literacyTimeline = buildTimeline({ startTime: '09:00', rotationCount: 4, rotationMinutes: 20, transitionMinutes: 3 }, () => `sample-block-lit-${++n}`);
  n = 0;
  const mathTimeline = buildTimeline({ startTime: '13:00', rotationCount: 4, rotationMinutes: 15, transitionMinutes: 2 }, () => `sample-block-math-${++n}`);

  const literacy: Schedule = {
    ...base,
    id: 'sample-schedule-literacy',
    name: 'Literacy Rotations',
    description: 'Fictional sample: four reading groups rotate through four stations.',
    days: ['mon', 'wed', 'fri'],
    startTime: '09:00',
    endTime: literacyTimeline.endTime,
    blocks: literacyTimeline.blocks,
    groupIds: groups.map((g) => g.id),
    stationIds: ['teacher', 'reading', 'wordwork', 'tech'].map((k) => `sample-station-${k}`),
    staff: [{ staffId: staff[0].id, unavailable: [] }],
    rules: [{ id: 'sample-rule-1', type: 'require-teacher-led', strength: 'required', groupId: 'all' }],
    repeatPolicy: 'never',
    usePreferredStations: true,
    assignments: [],
  };
  const math: Schedule = {
    ...base,
    id: 'sample-schedule-math',
    name: 'Math Rotations',
    description: 'Fictional sample: shorter afternoon math rotations; Partner Work can hold two groups.',
    days: ['tue', 'thu'],
    startTime: '13:00',
    endTime: mathTimeline.endTime,
    blocks: mathTimeline.blocks,
    groupIds: groups.map((g) => g.id),
    stationIds: ['teacher', 'tech', 'partner'].map((k) => `sample-station-${k}`),
    staff: [{ staffId: staff[0].id, unavailable: [] }],
    rules: [
      { id: 'sample-rule-2', type: 'require-teacher-led', strength: 'required', groupId: 'all' },
      { id: 'sample-rule-3', type: 'require-station', strength: 'preferred', groupId: 'all', stationId: 'sample-station-tech' },
    ],
    repeatPolicy: 'allow',
    usePreferredStations: true,
    assignments: [],
  };
  for (const s of [literacy, math]) {
    const res = generateSchedule({ schedule: s, groups, stations, staff, students });
    if (res.status !== 'valid') throw new Error(`Sample schedule ${s.name} could not be generated.`);
    s.assignments = res.assignments;
    s.generated = res.assignments;
    s.generatedAt = at;
  }
  literacy.assignments = literacy.assignments.map((a) => (a.stationId === 'sample-station-wordwork' ? { ...a, activity: 'Sort short-vowel word cards' } : a));

  const weekPlans: WeekPlan[] = [{ ...base, id: 'sample-week-default', weekStart: 'default', days: { mon: literacy.id, tue: math.id, wed: literacy.id, thu: math.id, fri: literacy.id } }];

  // Session history for the last six school days, with a few absences and missed rotations.
  const sessions: SessionRecord[] = [];
  const byId = new Map(stations.map((s) => [s.id, s]));
  let day = addDays(today, -1);
  let made = 0;
  let k = 0;
  while (made < 6) {
    const wd = weekdayOf(day);
    if (wd !== 'sat' && wd !== 'sun') {
      const sched = (['mon', 'wed', 'fri'] as Weekday[]).includes(wd) ? literacy : math;
      const slots = rotationSlots(sched.blocks);
      for (const sl of slots) {
        for (const g of groups) {
          const a = sched.assignments.find((x) => x.groupId === g.id && x.blockId === sl.id);
          const stn = a?.stationId ? byId.get(a.stationId) : undefined;
          k++;
          const statuses = g.studentIds.map((sid, i) => {
            let status: ParticipationStatus = 'completed';
            if (made === 1 && sid === 'sample-student-7') status = 'absent';
            else if (made === 3 && sid === 'sample-student-12' && sl.index >= 2) status = 'missed';
            else if (made === 4 && sid === 'sample-student-18' && sl.index === 0) status = 'rescheduled';
            else if ((k * 7 + i * 3) % 47 === 0) status = 'missed';
            return { studentId: sid, status };
          });
          sessions.push({
            ...base,
            id: `sample-session-${made}-${sl.index}-${g.id}`,
            createdAt: `${day}T15:00:00.000Z`,
            updatedAt: `${day}T15:00:00.000Z`,
            date: day,
            scheduleId: sched.id,
            scheduleName: sched.name,
            groupId: g.id,
            groupName: g.name,
            stationId: stn?.id ?? null,
            stationName: stn?.name ?? 'No station',
            blockId: sl.id,
            rotationLabel: sl.label,
            startTime: sl.start,
            endTime: sl.end,
            durationMinutes: durationMinutes(sl),
            students: statuses,
            notes: made === 1 && stn?.teacherLed ? 'Fictional note: introduced new vocabulary.' : undefined,
            source: 'live',
          });
        }
      }
      made++;
    }
    day = addDays(day, -1);
    if (!parseISODate(day)) break;
  }

  return {
    app: BACKUP_APP_ID,
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: at,
    settings: null,
    data: {
      students: students as never,
      groups: groups as never,
      staff: staff as never,
      stations: stations as never,
      schedules: [literacy, math] as never,
      weekPlans: weekPlans as never,
      sessions: sessions as never,
      templates: [],
      activity: [],
    },
  };
}

/** Add the fictional sample records. Never overwrites existing records. */
export async function loadSampleData(today: string): Promise<number> {
  const { restoreBackup } = await import('./backup');
  const { setMeta } = await import('./db');
  const res = await restoreBackup(buildSampleBackup(today), 'merge', { skipUndo: true });
  await setMeta('sampleLoaded', true);
  return res.added;
}
