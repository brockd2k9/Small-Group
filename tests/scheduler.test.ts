import { describe, expect, it } from 'vitest';
import { analyzeSchedule, buildTimeline, cellKey, generateSchedule, rotationSlots, timelineMinutes, type EngineInput } from '../src/lib/scheduler';
import type { Assignment, Group, Schedule, ScheduleRule, Staff, Station, Student, TimeBlock, Weekday } from '../src/lib/types';

// ---------------------------------------------------------------- fixtures

const T0 = '2026-01-01T00:00:00.000Z';
let counter = 0;
const id = (p: string) => `${p}-${++counter}`;

function students(n: number, prefix: string): Student[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-s${i}`, firstName: `${prefix}${i}`, lastName: 'Test', grade: '2', status: 'active' as const, createdAt: T0, updatedAt: T0 }));
}

function group(name: string, size: number, extra: Partial<Group> = {}): { group: Group; students: Student[] } {
  const st = students(size, name);
  return { group: { id: `g-${name}`, name, color: '#6C8FB3', studentIds: st.map((s) => s.id), createdAt: T0, updatedAt: T0, ...extra }, students: st };
}

function station(name: string, extra: Partial<Station> = {}): Station {
  return {
    id: `st-${name}`,
    name,
    capacity: 6,
    type: extra.teacherLed ? 'teacher-led' : 'independent',
    availableDays: [],
    availableTimes: [],
    teacherLed: false,
    allowSharing: false,
    active: true,
    createdAt: T0,
    updatedAt: T0,
    ...extra,
  };
}

function rotations(count: number, minutes = 20, transition = 5, start = '09:00'): { blocks: TimeBlock[]; end: string } {
  const { blocks, endTime } = buildTimeline({ startTime: start, rotationCount: count, rotationMinutes: minutes, transitionMinutes: transition }, () => id('b'));
  return { blocks, end: endTime };
}

interface Fixture {
  groups: { name: string; size: number; extra?: Partial<Group> }[];
  stations: Station[];
  rotations?: number;
  blocks?: TimeBlock[];
  rules?: Omit<ScheduleRule, 'id'>[];
  staff?: { name: string; unavailable?: { start: string; end: string }[] }[];
  repeatPolicy?: Schedule['repeatPolicy'];
  days?: Weekday[];
  assignments?: Assignment[];
  endTime?: string;
  sharedStudents?: [string, string];
}

function make(f: Fixture): EngineInput {
  const built = f.groups.map((g) => group(g.name, g.size, g.extra));
  const allStudents = built.flatMap((b) => b.students);
  if (f.sharedStudents) {
    const [a, b] = f.sharedStudents;
    const ga = built.find((x) => x.group.name === a)!.group;
    const gb = built.find((x) => x.group.name === b)!.group;
    gb.studentIds.push(ga.studentIds[0]);
  }
  const tl = f.blocks ? { blocks: f.blocks, end: f.endTime ?? '15:00' } : rotations(f.rotations ?? 4);
  const staff: Staff[] = (f.staff ?? [{ name: 'Teacher' }]).map((s, i) => ({ id: `staff-${i}`, name: s.name, createdAt: T0, updatedAt: T0 }));
  const schedule: Schedule = {
    id: 'sched',
    name: 'Test',
    days: f.days ?? ['mon'],
    startTime: tl.blocks[0]?.start ?? '09:00',
    endTime: f.endTime ?? tl.end,
    blocks: tl.blocks,
    groupIds: built.map((b) => b.group.id),
    stationIds: f.stations.map((s) => s.id),
    staff: (f.staff ?? [{ name: 'Teacher' }]).map((s, i) => ({ staffId: `staff-${i}`, unavailable: s.unavailable ?? [] })),
    rules: (f.rules ?? []).map((r, i) => ({ id: `r${i}`, ...r })),
    repeatPolicy: f.repeatPolicy ?? 'avoid',
    usePreferredStations: true,
    assignments: f.assignments ?? [],
    createdAt: T0,
    updatedAt: T0,
  };
  return { schedule, groups: built.map((b) => b.group), stations: f.stations, staff, students: allStudents };
}

function withAssignments(input: EngineInput, assignments: Assignment[]): EngineInput {
  return { ...input, schedule: { ...input.schedule, assignments } };
}

function grid(input: EngineInput, assignments: Assignment[]) {
  const slots = rotationSlots(input.schedule.blocks);
  return input.groups.map((g) => slots.map((s) => assignments.find((a) => a.groupId === g.id && a.blockId === s.id)?.stationId ?? null));
}

const four = () => [station('Teacher', { teacherLed: true }), station('Reading'), station('Writing'), station('Tech')];

// ---------------------------------------------------------------- tests

describe('timeline', () => {
  it('builds rotations with transitions and breaks', () => {
    let n = 0;
    const { blocks, endTime } = buildTimeline(
      { startTime: '09:00', rotationCount: 3, rotationMinutes: 20, transitionMinutes: 5, breaks: [{ afterRotation: 2, minutes: 15, kind: 'break', label: 'Recess' }] },
      () => `b${++n}`,
    );
    expect(blocks.map((b) => `${b.kind}:${b.start}-${b.end}`)).toEqual(['rotation:09:00-09:20', 'transition:09:20-09:25', 'rotation:09:25-09:45', 'break:09:45-10:00', 'rotation:10:00-10:20']);
    expect(endTime).toBe('10:20');
    expect(timelineMinutes({ startTime: '09:00', rotationCount: 3, rotationMinutes: 20, transitionMinutes: 5, breaks: [{ afterRotation: 2, minutes: 15, kind: 'break' }] })).toBe(80);
  });

  it('orders rotation slots by start time and labels them', () => {
    const slots = rotationSlots([
      { id: 'b', kind: 'rotation', start: '10:00', end: '10:20' },
      { id: 'x', kind: 'break', start: '09:40', end: '10:00' },
      { id: 'a', kind: 'rotation', start: '09:00', end: '09:20', label: 'Warm-up' },
    ]);
    expect(slots.map((s) => [s.id, s.label])).toEqual([
      ['a', 'Warm-up'],
      ['b', 'Rotation 2'],
    ]);
  });
});

describe('generation: feasible schedules', () => {
  it('four groups, four stations, four rotations: every group visits every station once', () => {
    const input = make({ groups: [{ name: 'Blue', size: 5 }, { name: 'Red', size: 5 }, { name: 'Green', size: 5 }, { name: 'Gold', size: 5 }], stations: four(), repeatPolicy: 'never', rules: [{ type: 'require-teacher-led', strength: 'required', groupId: 'all' }] });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const g = grid(input, res.assignments);
    for (const row of g) expect(new Set(row).size).toBe(4); // no repeats
    for (let s = 0; s < 4; s++) expect(new Set(g.map((r) => r[s])).size).toBe(4); // one group per station
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.errors).toBe(0);
    expect(a.valid).toBe(true);
  });

  it('is deterministic: identical input gives identical output', () => {
    const f: Fixture = { groups: [{ name: 'A', size: 4 }, { name: 'B', size: 5 }, { name: 'C', size: 3 }, { name: 'D', size: 6 }, { name: 'E', size: 4 }], stations: [...four(), station('Listening'), station('Math', { capacity: 8, allowSharing: true })], rotations: 5 };
    const r1 = generateSchedule(make(f));
    const r2 = generateSchedule(make(f));
    expect(r1.status).toBe('valid');
    expect(JSON.stringify(grid(make(f), r1.assignments))).toBe(JSON.stringify(grid(make(f), r2.assignments)));
  });

  it('lets two small groups share a station when sharing is allowed and capacity permits', () => {
    const input = make({ groups: [{ name: 'A', size: 3 }, { name: 'B', size: 3 }, { name: 'C', size: 3 }], stations: [station('Big', { capacity: 6, allowSharing: true }), station('Small', { capacity: 3 })], rotations: 2 });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.errors).toBe(0);
  });

  it('handles uneven rotation durations', () => {
    const blocks: TimeBlock[] = [
      { id: 'r1', kind: 'rotation', start: '09:00', end: '09:15' },
      { id: 't1', kind: 'transition', start: '09:15', end: '09:18' },
      { id: 'r2', kind: 'rotation', start: '09:18', end: '09:43' },
      { id: 'r3', kind: 'rotation', start: '09:43', end: '10:13' },
    ];
    const input = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }], stations: four().slice(0, 3), blocks, endTime: '10:15', repeatPolicy: 'never' });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.slots.map((s) => s.label)).toEqual(['Rotation 1', 'Rotation 2', 'Rotation 3']);
    expect(a.valid).toBe(true);
  });

  it('respects station time windows (unavailable time blocks for a station)', () => {
    const tech = station('Tech', { availableTimes: [{ start: '09:00', end: '09:45' }] });
    const input = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: [station('Reading', { capacity: 8, allowSharing: true }), tech], rotations: 4 });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const slots = rotationSlots(input.schedule.blocks);
    for (const a of res.assignments) {
      const sl = slots.find((s) => s.id === a.blockId)!;
      if (a.stationId === tech.id) expect(sl.end <= '09:45').toBe(true);
    }
  });

  it('respects station available days', () => {
    const tech = station('Tech', { availableDays: ['mon', 'wed'] });
    const input = make({ groups: [{ name: 'A', size: 4 }], stations: [station('Reading'), tech], rotations: 2, days: ['tue'] });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    expect(res.assignments.every((a) => a.stationId !== tech.id)).toBe(true);
  });

  it('gives every group a teacher-led session with one teacher (never two teacher-led stations at once)', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }, { name: 'D', size: 4 }],
      stations: [station('Teacher', { teacherLed: true }), station('Guided', { teacherLed: true }), station('Reading'), station('Writing'), station('Tech')],
      rules: [{ type: 'require-teacher-led', strength: 'required', groupId: 'all' }],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const slots = rotationSlots(input.schedule.blocks);
    for (const s of slots) {
      const tl = res.assignments.filter((a) => a.blockId === s.id && (a.stationId === 'st-Teacher' || a.stationId === 'st-Guided'));
      expect(tl.length).toBeLessThanOrEqual(1);
    }
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.valid).toBe(true);
  });

  it('uses two adults to run two teacher-led stations at the same time', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }],
      stations: [station('Teacher', { teacherLed: true }), station('Aide', { teacherLed: true })],
      rotations: 2,
      staff: [{ name: 'Ms. Lee' }, { name: 'Mr. Ortiz' }],
      repeatPolicy: 'never',
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    const first = a.slots[0].id;
    expect(Object.values(a.staffing[first]).sort()).toEqual(['staff-0', 'staff-1']);
  });

  it('keeps required separate groups apart and required avoid rules', () => {
    const input = make({
      groups: [{ name: 'A', size: 2 }, { name: 'B', size: 2 }, { name: 'C', size: 2 }],
      stations: [station('Rug', { capacity: 10, allowSharing: true }), station('Desk', { capacity: 10, allowSharing: true })],
      rotations: 3,
      rules: [
        { type: 'separate-groups', strength: 'required', groupId: 'g-A', otherGroupId: 'g-B' },
        { type: 'avoid-station', strength: 'required', groupId: 'g-C', stationId: 'st-Desk' },
      ],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const g = grid(input, res.assignments);
    for (let s = 0; s < 3; s++) expect(g[0][s]).not.toBe(g[1][s]);
    expect(g[2].every((x) => x === 'st-Rug')).toBe(true);
  });

  it('meets required station visits for every group', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }],
      stations: [station('Writing'), station('Reading'), station('Tech'), station('Puzzle')],
      rotations: 3,
      rules: [{ type: 'require-station', strength: 'required', groupId: 'all', stationId: 'st-Writing' }],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    for (const row of grid(input, res.assignments)) expect(row).toContain('st-Writing');
  });

  it('keeps locked assignments exactly', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }], stations: four().slice(0, 3), rotations: 3, repeatPolicy: 'never' });
    const slots = rotationSlots(base.schedule.blocks);
    const input = withAssignments(base, [{ groupId: 'g-B', blockId: slots[0].id, stationId: 'st-Teacher', locked: true }]);
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const cell = res.assignments.find((a) => a.groupId === 'g-B' && a.blockId === slots[0].id)!;
    expect(cell.stationId).toBe('st-Teacher');
    expect(cell.locked).toBe(true);
  });

  it('fill mode keeps existing assignments and fills only empty cells', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: four().slice(1), rotations: 2 });
    const slots = rotationSlots(base.schedule.blocks);
    const input = withAssignments(base, [{ groupId: 'g-A', blockId: slots[1].id, stationId: 'st-Tech', activity: 'Typing practice' }]);
    const res = generateSchedule(input, { mode: 'fill' });
    expect(res.status).toBe('valid');
    const kept = res.assignments.find((a) => a.groupId === 'g-A' && a.blockId === slots[1].id)!;
    expect(kept.stationId).toBe('st-Tech');
    expect(kept.activity).toBe('Typing practice');
    expect(res.assignments.every((a) => a.stationId)).toBe(true);
  });

  it('solves a large classroom quickly (8 groups, 8 rotations, 10 stations)', () => {
    const groups = Array.from({ length: 8 }, (_, i) => ({ name: `G${i}`, size: 3 + (i % 3) }));
    const stations = [station('T1', { teacherLed: true }), ...Array.from({ length: 9 }, (_, i) => station(`S${i}`))];
    const input = make({ groups, stations, rotations: 8, repeatPolicy: 'never', rules: [{ type: 'require-teacher-led', strength: 'required', groupId: 'all' }] });
    const t = Date.now();
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    expect(Date.now() - t).toBeLessThan(5000);
    expect(analyzeSchedule(withAssignments(input, res.assignments)).valid).toBe(true);
  });
});

describe('generation: impossible schedules are explained, never silently invalid', () => {
  it('more groups than available stations', () => {
    const input = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }, { name: 'D', size: 4 }, { name: 'E', size: 4 }], stations: four() });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    const f = res.findings.find((x) => x.title.startsWith('Not enough stations'));
    expect(f?.message).toMatch(/5 groups, but the stations available then can take at most 4/);
    expect(f?.blockIds.length).toBe(1);
    // the partial result is honest: analysis reports the unassigned cells
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.valid).toBe(false);
    expect(a.conflicts.some((c) => c.code === 'unassigned')).toBe(true);
  });

  it('station capacity exceeded by a group', () => {
    const input = make({ groups: [{ name: 'Big', size: 7 }], stations: [station('Reading', { capacity: 4 }), station('Writing', { capacity: 6 })], rotations: 2 });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    const f = res.findings.find((x) => x.groupIds.includes('g-Big'));
    expect(f?.message).toBe('Big has 7 students, but the largest station it can use holds 6.');
    expect(f?.suggestion).toMatch(/at least 7/);
  });

  it('manual edit that overfills a station is flagged as a capacity conflict', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: [station('Rug', { capacity: 6, allowSharing: true }), station('Desk')], rotations: 1 });
    const s = rotationSlots(base.schedule.blocks)[0].id;
    const a = analyzeSchedule(withAssignments(base, [
      { groupId: 'g-A', blockId: s, stationId: 'st-Rug' },
      { groupId: 'g-B', blockId: s, stationId: 'st-Rug' },
    ]));
    const c = a.conflicts.find((x) => x.code === 'capacity')!;
    expect(c.message).toMatch(/Rug has 8 students during Rotation 1 \(A and B\), but holds 6/);
    expect(a.errorCells.has(cellKey('g-A', s))).toBe(true);
    expect(a.valid).toBe(false);
  });

  it('teacher assigned to two teacher-led stations at the same time is a conflict', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: [station('Teacher', { teacherLed: true }), station('Guided', { teacherLed: true })], rotations: 1 });
    const s = rotationSlots(base.schedule.blocks)[0].id;
    const a = analyzeSchedule(withAssignments(base, [
      { groupId: 'g-A', blockId: s, stationId: 'st-Teacher' },
      { groupId: 'g-B', blockId: s, stationId: 'st-Guided' },
    ]));
    expect(a.conflicts.some((c) => c.code === 'teacher' && /No adult is free/.test(c.message))).toBe(true);
    // and the generator refuses to create that situation
    const res = generateSchedule(base);
    expect(res.status).toBe('infeasible');
  });

  it('a fixed-staff station cannot run while that person is unavailable', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }],
      stations: [station('Lee Table', { teacherLed: true, staffId: 'staff-0' })],
      rotations: 2,
      staff: [{ name: 'Ms. Lee', unavailable: [{ start: '09:25', end: '09:45' }] }],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    expect(a.conflicts.some((c) => c.code === 'unassigned')).toBe(true);
  });

  it('a group required to get teacher-led time but kept away from the only teacher-led station is named', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }],
      stations: four(),
      rules: [
        { type: 'require-teacher-led', strength: 'required', groupId: 'all' },
        { type: 'avoid-station', strength: 'required', groupId: 'g-A', stationId: 'st-Teacher' },
      ],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    const f = res.findings.find((x) => x.key === 'tl-impossible-g-A');
    expect(f?.message).toBe('A must receive a teacher-led session, but a required rule keeps it away from Teacher, the only teacher-led station available.');
    expect(f?.groupIds).toEqual(['g-A']);
  });

  it('teacher unavailable for part of the schedule leaves too little teacher-led time', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }, { name: 'D', size: 4 }],
      stations: [...four(), station('Listening')],
      staff: [{ name: 'Teacher', unavailable: [{ start: '09:25', end: '09:45' }] }],
      rules: [{ type: 'require-teacher-led', strength: 'required', groupId: 'all' }],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    const f = res.findings.find((x) => x.code === 'require-teacher-led');
    expect(f?.message).toMatch(/4 groups must receive a teacher-led session, but .* only 3 teacher-led sessions fit/);
    expect(res.suggestions.some((s) => /teacher-led session" from required to preferred/.test(s.message))).toBe(true);
  });

  it('two teacher-led stations required for everyone but only one adult: proven infeasible by search', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }, { name: 'C', size: 4 }, { name: 'D', size: 4 }],
      stations: [station('Teacher', { teacherLed: true }), station('Guided', { teacherLed: true }), station('Reading'), station('Writing')],
      rules: [
        { type: 'require-station', strength: 'required', groupId: 'all', stationId: 'st-Teacher' },
        { type: 'require-station', strength: 'required', groupId: 'all', stationId: 'st-Guided' },
      ],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    expect(res.limitReached).toBe(false);
    expect(res.findings.length).toBeGreaterThan(0);
    expect(analyzeSchedule(withAssignments(input, res.assignments)).valid).toBe(false);
  });

  it('insufficient available time: rotations run past the end of the schedule', () => {
    const input = make({ groups: [{ name: 'A', size: 4 }], stations: four(), rotations: 4, endTime: '10:00' });
    const res = generateSchedule(input);
    const a = analyzeSchedule(withAssignments(input, res.assignments));
    const t = a.conflicts.filter((c) => c.code === 'timeline');
    expect(t.length).toBeGreaterThan(0);
    expect(t[0].message).toMatch(/falls outside the schedule's time/);
    expect(a.valid).toBe(false);
  });

  it('rotation overlapping lunch or an unavailable block is an error', () => {
    const blocks: TimeBlock[] = [
      { id: 'r1', kind: 'rotation', start: '11:00', end: '11:30' },
      { id: 'l', kind: 'lunch', start: '11:20', end: '12:00', label: 'Lunch' },
      { id: 'r2', kind: 'rotation', start: '12:00', end: '12:30' },
      { id: 'u', kind: 'unavailable', start: '12:25', end: '12:40', label: 'Assembly' },
    ];
    const input = make({ groups: [{ name: 'A', size: 4 }], stations: four(), blocks, endTime: '13:00' });
    const a = analyzeSchedule(input);
    const overlaps = a.conflicts.filter((c) => c.code === 'timeline' && c.severity === 'error');
    expect(overlaps.map((c) => c.title)).toEqual(['Rotation overlaps lunch', 'Rotation overlaps an unavailable time']);
  });

  it('conflicting locked assignments are reported and an unlock is suggested', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: four(), rotations: 2 });
    const s = rotationSlots(base.schedule.blocks)[0].id;
    const input = withAssignments(base, [
      { groupId: 'g-A', blockId: s, stationId: 'st-Reading', locked: true },
      { groupId: 'g-B', blockId: s, stationId: 'st-Reading', locked: true },
    ]);
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    expect(res.findings.some((f) => f.title === 'Locked assignment cannot be kept' && /does not allow sharing/.test(f.message))).toBe(true);
    expect(res.suggestions.some((x) => /^Unlock B at Reading during Rotation 1/.test(x.message))).toBe(true);
    // locks are never silently dropped
    expect(res.assignments.filter((a) => a.locked && a.blockId === s && a.stationId === 'st-Reading').length).toBe(2);
    expect(analyzeSchedule(withAssignments(input, res.assignments)).conflicts.some((c) => c.code === 'sharing')).toBe(true);
  });

  it('missing student assignments: empty groups warn, shared students are an error', () => {
    const input = make({ groups: [{ name: 'A', size: 0 }, { name: 'B', size: 3 }, { name: 'C', size: 3 }], stations: four(), rotations: 1, sharedStudents: ['B', 'C'] });
    const a = analyzeSchedule(input);
    expect(a.conflicts.find((c) => c.code === 'empty-group')?.severity).toBe('warning');
    const overlap = a.conflicts.find((c) => c.code === 'student-overlap');
    expect(overlap?.severity).toBe('error');
    expect(overlap?.message).toMatch(/B0 Test is in both B and C/);
  });

  it('more required visits than rotations', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }],
      stations: four(),
      rotations: 2,
      rules: four().slice(1).map((s) => ({ type: 'require-station' as const, strength: 'required' as const, groupId: 'g-A', stationId: s.id })),
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    expect(res.findings.some((f) => /must make 3 required visits, but the schedule has only 2 rotations/.test(f.message))).toBe(true);
  });

  it('no-repeat policy with too few stations explains itself and suggests allowing repeats', () => {
    const input = make({ groups: [{ name: 'A', size: 4 }], stations: [station('Reading'), station('Writing')], rotations: 3, repeatPolicy: 'never' });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    expect(res.findings.some((f) => f.code === 'repeat')).toBe(true);
    expect(res.suggestions.some((s) => s.key === 'repeat')).toBe(true);
  });

  it('required station-days rule removes the station on other days', () => {
    const input = make({
      groups: [{ name: 'A', size: 4 }],
      stations: [station('Reading'), station('Science')],
      rotations: 1,
      days: ['tue'],
      rules: [
        { type: 'station-days', strength: 'required', stationId: 'st-Science', days: ['mon'] },
        { type: 'require-station', strength: 'required', groupId: 'g-A', stationId: 'st-Science' },
      ],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('infeasible');
    expect(res.findings.some((f) => f.title === 'Science is never available')).toBe(true);
  });

  it('a station not available at the locked time is reported in plain language', () => {
    const base = make({ groups: [{ name: 'A', size: 4 }], stations: [station('Reading'), station('Tech', { availableTimes: [{ start: '13:00', end: '14:00' }] })], rotations: 1 });
    const s = rotationSlots(base.schedule.blocks)[0].id;
    const a = analyzeSchedule(withAssignments(base, [{ groupId: 'g-A', blockId: s, stationId: 'st-Tech' }]));
    const c = a.conflicts.find((x) => x.code === 'station-unavailable')!;
    expect(c.message).toMatch(/Tech is only available 1:00 PM–2:00 PM, which does not cover Rotation 1/);
  });
});

describe('preferences', () => {
  it('honors a preferred station and preferred rules when possible', () => {
    const input = make({
      groups: [{ name: 'A', size: 4, extra: { preferredStationId: 'st-Tech' } }, { name: 'B', size: 4 }],
      stations: four(),
      rotations: 2,
      rules: [{ type: 'require-station', strength: 'preferred', groupId: 'g-B', stationId: 'st-Writing' }],
    });
    const res = generateSchedule(input);
    expect(res.status).toBe('valid');
    const g = grid(input, res.assignments);
    expect(g[0]).toContain('st-Tech');
    expect(g[1]).toContain('st-Writing');
    expect(analyzeSchedule(withAssignments(input, res.assignments)).warnings).toBe(0);
  });

  it('avoids repeats when possible under the default policy', () => {
    const input = make({ groups: [{ name: 'A', size: 4 }, { name: 'B', size: 4 }], stations: four(), rotations: 4 });
    const res = generateSchedule(input);
    for (const row of grid(input, res.assignments)) expect(new Set(row).size).toBe(4);
  });
});

import { BUILT_IN_TEMPLATES } from '../src/lib/defaults';
import { rebuildTimeline, scheduleFromTemplate, templateFromSchedule } from '../src/lib/templates';

describe('templates', () => {
  it('every built-in template generates a valid schedule with matching groups and stations', () => {
    for (const t of BUILT_IN_TEMPLATES) {
      let k = 0;
      const groups = Array.from({ length: t.config.groupCount }, (_, i) => group(`T${i}`, 5).group);
      const studs = groups.flatMap((g) => g.studentIds.map((sid) => ({ id: sid, firstName: sid, lastName: '', grade: '2', status: 'active' as const, createdAt: T0, updatedAt: T0 })));
      const twoAdults = /two adults/.test(t.name);
      const staffIds = twoAdults ? ['staff-0', 'staff-1'] : ['staff-0'];
      const { schedule, missingStations } = scheduleFromTemplate(t, { name: t.name, days: ['mon'], groupIds: groups.map((g) => g.id), stations: [], staffIds, makeId: () => `id${++k}`, now: T0 });
      const stations = missingStations.map((m) => station(m.name, { id: m.id, capacity: m.capacity, teacherLed: m.teacherLed, allowSharing: m.allowSharing, type: m.type }));
      const staff = staffIds.map((id) => ({ id, name: id, createdAt: T0, updatedAt: T0 }));
      const res = generateSchedule({ schedule, groups, stations, staff, students: studs });
      if (twoAdults) {
        // With one adult the template is honestly reported as infeasible, with a reason.
        const one = generateSchedule({ schedule: { ...schedule, staff: [schedule.staff[0]] }, groups, stations, staff, students: studs });
        expect(one.status).toBe('infeasible');
        expect(one.findings.some((f) => /cannot be used because not enough adults are free/.test(f.message))).toBe(true);
      }
      expect(res.status, t.name).toBe('valid');
      expect(analyzeSchedule({ schedule: { ...schedule, assignments: res.assignments }, groups, stations, staff, students: studs }).valid, t.name).toBe(true);
    }
  });

  it('matches existing stations by name and round-trips through a saved template', () => {
    const t = BUILT_IN_TEMPLATES[0];
    let k = 0;
    const existing = station('teacher table', { teacherLed: true });
    const { schedule, missingStations } = scheduleFromTemplate(t, { name: 'X', days: ['mon'], groupIds: [], stations: [existing], staffIds: [], makeId: () => `n${++k}`, now: T0 });
    expect(schedule.stationIds[0]).toBe(existing.id);
    expect(missingStations.length).toBe(3);
    const cfg = templateFromSchedule(schedule, [existing]);
    expect(cfg.blocks.length).toBe(t.config.blocks.length);
    expect(cfg.rules).toEqual([{ type: 'require-teacher-led', strength: 'required', stationKey: undefined }]);
  });

  it('rebuilding the timeline keeps rotation ids so assignments survive', () => {
    const input = make({ groups: [{ name: 'A', size: 3 }], stations: four(), rotations: 3 });
    const oldIds = rotationSlots(input.schedule.blocks).map((s) => s.id);
    let k = 0;
    const r = rebuildTimeline(input.schedule, { startTime: '10:00', rotationCount: 2, rotationMinutes: 30, transitionMinutes: 0 }, () => `x${++k}`);
    expect(rotationSlots(r.blocks).map((s) => s.id)).toEqual(oldIds.slice(0, 2));
    expect(r.dropped).toBe(1);
    expect(r.endTime).toBe('11:00');
  });
});
