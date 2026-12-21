// Constraint-aware rotation scheduling engine.
//
// The engine is deterministic: the same input always produces the same output.
// Search effort is bounded by a node count (never by wall-clock time), so a
// result never depends on how fast the computer is.
//
// Model
//   A schedule has rotation periods (slots) and participating groups. Every
//   group needs one station in every rotation ("cell"). Each cell is assigned
//   a station or left empty.
//
// Hard constraints (a schedule that breaks any of these is never called valid)
//   H1  the station is in the schedule, active and available on the schedule's
//       days and during the rotation's time
//   H2  students at a station in a rotation never exceed its capacity
//   H3  a station that does not allow sharing hosts at most one group
//   H4  every teacher-led station in use has its own available adult:
//       fixed-staff stations need that person; others need any free adult
//   H5  locked assignments are kept exactly
//   H6  rules marked "required" (must visit, must get teacher-led time,
//       must not use a station, must not share with a group, station days)
//   H7  repeat policy "never": a group never visits the same station twice
//   H8  every group has a station in every rotation
// Preferences (improved after a valid schedule is found)
//   rules marked "preferred", avoiding repeats, preferred stations, spreading
//   groups out instead of sharing stations.
//
// See DEVELOPMENT.md, "Scheduling engine", for the full description.

import type { Assignment, Group, Schedule, ScheduleRule, Staff, Station, Student, TimeBlock, Weekday } from './types';
import { durationMinutes, formatRange, overlaps, toMinutes, addMinutes, contains, isValidTime } from './time';

// ---------------------------------------------------------------- Public types

export interface EngineInput {
  schedule: Schedule;
  groups: Group[];
  stations: Station[];
  staff: Staff[];
  students: Student[];
  timeFormat?: '12h' | '24h';
}

export interface Slot {
  id: string;
  index: number;
  label: string;
  start: string;
  end: string;
}

export type ConflictCode =
  | 'no-rotations'
  | 'no-groups'
  | 'no-stations'
  | 'timeline'
  | 'unassigned'
  | 'unknown-station'
  | 'station-unavailable'
  | 'capacity'
  | 'sharing'
  | 'teacher'
  | 'avoid-station'
  | 'separate-groups'
  | 'repeat'
  | 'require-station'
  | 'require-teacher-led'
  | 'student-overlap'
  | 'empty-group'
  | 'missing-record'
  | 'station-days';

export interface Conflict {
  key: string;
  severity: 'error' | 'warning';
  code: ConflictCode;
  title: string;
  message: string;
  suggestion?: string;
  groupIds: string[];
  stationIds: string[];
  blockIds: string[];
}

export interface Analysis {
  slots: Slot[];
  conflicts: Conflict[];
  errors: number;
  warnings: number;
  /** For each rotation block, which adult leads each teacher-led station in use. */
  staffing: Record<string, Record<string, string | null>>;
  /** Cells (groupId|blockId) affected by an error, for highlighting. */
  errorCells: Set<string>;
  warningCells: Set<string>;
  assignedCells: number;
  totalCells: number;
  valid: boolean;
}

export type GenerateStatus = 'valid' | 'infeasible' | 'incomplete';

export interface Suggestion {
  key: string;
  message: string;
}

export interface GenerateResult {
  status: GenerateStatus;
  assignments: Assignment[];
  /** Plain-language reasons the required rules cannot all be met. */
  findings: Conflict[];
  /** Single changes that were tested and would allow a valid schedule. */
  suggestions: Suggestion[];
  nodes: number;
  /** True when search stopped at its effort limit without a proof either way. */
  limitReached: boolean;
  score: number;
}

export interface GenerateOptions {
  /** 'all' regenerates every unlocked cell; 'fill' keeps existing assignments and fills empty cells. */
  mode?: 'all' | 'fill';
  nodeBudget?: number;
  /** Skip the relaxation tests (used internally while diagnosing). */
  skipDiagnosis?: boolean;
}

export const cellKey = (groupId: string, blockId: string) => `${groupId}|${blockId}`;

// ---------------------------------------------------------------- Timeline helpers

export function rotationSlots(blocks: TimeBlock[]): Slot[] {
  return blocks
    .filter((b) => b.kind === 'rotation')
    .slice()
    .sort((a, b) => (a.start === b.start ? a.id.localeCompare(b.id) : toMinutes(a.start) - toMinutes(b.start)))
    .map((b, i) => ({ id: b.id, index: i, label: b.label?.trim() || `Rotation ${i + 1}`, start: b.start, end: b.end }));
}

export interface TimelineParams {
  startTime: string;
  rotationCount: number;
  rotationMinutes: number;
  transitionMinutes: number;
  /** Extra non-rotation periods inserted after a rotation number (1-based). */
  breaks?: { afterRotation: number; minutes: number; kind: 'break' | 'lunch' | 'unavailable'; label?: string }[];
}

/** Build a timeline of rotation, transition and break blocks. Ids are supplied by the caller. */
export function buildTimeline(p: TimelineParams, makeId: () => string): { blocks: TimeBlock[]; endTime: string } {
  const blocks: TimeBlock[] = [];
  let t = p.startTime;
  for (let i = 1; i <= p.rotationCount; i++) {
    const end = addMinutes(t, p.rotationMinutes);
    blocks.push({ id: makeId(), kind: 'rotation', start: t, end, label: `Rotation ${i}` });
    t = end;
    const extra = (p.breaks ?? []).filter((b) => b.afterRotation === i);
    const last = i === p.rotationCount;
    if (!last && p.transitionMinutes > 0 && !extra.length) {
      const e = addMinutes(t, p.transitionMinutes);
      blocks.push({ id: makeId(), kind: 'transition', start: t, end: e, label: 'Transition' });
      t = e;
    }
    for (const b of extra) {
      const e = addMinutes(t, b.minutes);
      blocks.push({ id: makeId(), kind: b.kind, start: t, end: e, label: b.label || (b.kind === 'lunch' ? 'Lunch' : b.kind === 'break' ? 'Break' : 'Unavailable') });
      t = e;
    }
  }
  return { blocks, endTime: t };
}

/** Minutes the timeline needs, for "insufficient time" warnings in the builder. */
export function timelineMinutes(p: TimelineParams): number {
  const breaks = (p.breaks ?? []).reduce((n, b) => n + b.minutes, 0);
  const transitions = Math.max(0, p.rotationCount - 1 - new Set((p.breaks ?? []).map((b) => b.afterRotation).filter((n) => n < p.rotationCount)).size) * p.transitionMinutes;
  return p.rotationCount * p.rotationMinutes + transitions + breaks;
}

// ---------------------------------------------------------------- Context

interface Ctx {
  input: EngineInput;
  slots: Slot[];
  groups: Group[]; // participating groups that exist, in schedule order
  sizes: number[];
  stations: Station[]; // stations in the schedule that exist and are active
  avail: boolean[][]; // [station][slot]
  availReason: (string | null)[][];
  softDayPenalty: boolean[]; // station breaks a preferred station-days rule
  staff: { id: string; name: string; avail: boolean[] }[];
  staffIndex: Map<string, number>;
  reqStations: Set<number>[]; // per group, required station indexes
  prefStations: Set<number>[];
  reqTL: boolean[];
  prefTL: boolean[];
  reqAvoid: Set<number>[];
  prefAvoid: Set<number>[];
  reqSeparate: Set<number>[]; // per group, partner group indexes
  prefSeparate: Set<number>[];
  preferred: number[]; // per group, preferred station index or -1
  stationIdx: Map<string, number>;
  groupIdx: Map<string, number>;
  slotIdx: Map<string, number>;
  groupName: (id: string) => string;
  stationName: (id: string) => string;
  fmt: '12h' | '24h';
  missingGroupIds: string[];
  missingStationIds: string[];
  inactiveStations: Station[];
}

function buildCtx(input: EngineInput, overrideRules?: ScheduleRule[]): Ctx {
  const { schedule } = input;
  const fmt = input.timeFormat ?? '12h';
  const slots = rotationSlots(schedule.blocks);
  const groupById = new Map(input.groups.map((g) => [g.id, g]));
  const stationById = new Map(input.stations.map((s) => [s.id, s]));
  const activeStudents = new Set(input.students.filter((s) => s.status === 'active').map((s) => s.id));

  const groups: Group[] = [];
  const missingGroupIds: string[] = [];
  for (const id of schedule.groupIds) {
    const g = groupById.get(id);
    if (g && !groups.includes(g)) groups.push(g);
    else if (!g) missingGroupIds.push(id);
  }
  const sizes = groups.map((g) => new Set(g.studentIds.filter((id) => activeStudents.has(id))).size);

  const stations: Station[] = [];
  const missingStationIds: string[] = [];
  const inactiveStations: Station[] = [];
  for (const id of schedule.stationIds) {
    const s = stationById.get(id);
    if (!s) missingStationIds.push(id);
    else if (!s.active) inactiveStations.push(s);
    else if (!stations.includes(s)) stations.push(s);
  }

  const rules = overrideRules ?? schedule.rules;
  const stationIdx = new Map(stations.map((s, i) => [s.id, i]));
  const groupIdx = new Map(groups.map((g, i) => [g.id, i]));
  const slotIdx = new Map(slots.map((s, i) => [s.id, i]));
  const days = schedule.days;

  const avail: boolean[][] = [];
  const availReason: (string | null)[][] = [];
  const softDayPenalty: boolean[] = [];
  stations.forEach((st) => {
    let dayReason: string | null = null;
    if (st.availableDays.length && days.length) {
      const bad = days.filter((d) => !st.availableDays.includes(d));
      if (bad.length) dayReason = `${st.name} is not available on ${bad.map(dayName).join(', ')}, and this schedule runs on ${bad.length > 1 ? 'those days' : 'that day'}.`;
    }
    let soft = false;
    for (const r of rules) {
      if (r.type !== 'station-days' || r.stationId !== st.id || !r.days?.length || !days.length) continue;
      const bad = days.filter((d) => !r.days!.includes(d));
      if (!bad.length) continue;
      if (r.strength === 'required') dayReason ??= `A required rule limits ${st.name} to ${r.days.map(dayName).join(', ')}, but this schedule also runs on ${bad.map(dayName).join(', ')}.`;
      else soft = true;
    }
    softDayPenalty.push(soft);
    avail.push(
      slots.map((sl) => {
        if (dayReason) return false;
        if (st.availableTimes.length && !st.availableTimes.some((w) => contains(w, sl))) return false;
        return true;
      }),
    );
    availReason.push(
      slots.map((sl) => {
        if (dayReason) return dayReason;
        if (st.availableTimes.length && !st.availableTimes.some((w) => contains(w, sl)))
          return `${st.name} is only available ${st.availableTimes.map((w) => formatRange(w, fmt)).join(' and ')}, which does not cover ${sl.label} (${formatRange(sl, fmt)}).`;
        return null;
      }),
    );
  });

  const staffById = new Map(input.staff.map((s) => [s.id, s]));
  const staff = schedule.staff
    .filter((a) => staffById.has(a.staffId))
    .map((a) => ({
      id: a.staffId,
      name: staffById.get(a.staffId)!.name,
      avail: slots.map((sl) => !a.unavailable.some((u) => isValidTime(u.start) && isValidTime(u.end) && overlaps(u, sl))),
    }));
  const staffIndex = new Map(staff.map((s, i) => [s.id, i]));

  const n = groups.length;
  const mk = <T,>(f: () => T) => Array.from({ length: n }, f);
  const ctx: Ctx = {
    input,
    slots,
    groups,
    sizes,
    stations,
    avail,
    availReason,
    softDayPenalty,
    staff,
    staffIndex,
    reqStations: mk(() => new Set<number>()),
    prefStations: mk(() => new Set<number>()),
    reqTL: mk(() => false),
    prefTL: mk(() => false),
    reqAvoid: mk(() => new Set<number>()),
    prefAvoid: mk(() => new Set<number>()),
    reqSeparate: mk(() => new Set<number>()),
    prefSeparate: mk(() => new Set<number>()),
    preferred: groups.map((g) => (schedule.usePreferredStations && g.preferredStationId ? stationIdx.get(g.preferredStationId) ?? -1 : -1)),
    stationIdx,
    groupIdx,
    slotIdx,
    groupName: (id) => groupById.get(id)?.name ?? 'Deleted group',
    stationName: (id) => stationById.get(id)?.name ?? 'Deleted station',
    fmt,
    missingGroupIds,
    missingStationIds,
    inactiveStations,
  };

  const targets = (r: ScheduleRule): number[] => {
    if (r.groupId === 'all' || !r.groupId) return groups.map((_, i) => i);
    const i = groupIdx.get(r.groupId);
    return i === undefined ? [] : [i];
  };
  for (const r of rules) {
    const req = r.strength === 'required';
    if (r.type === 'require-station' && r.stationId) {
      const s = stationIdx.get(r.stationId);
      if (s === undefined) continue;
      for (const g of targets(r)) (req ? ctx.reqStations : ctx.prefStations)[g].add(s);
    } else if (r.type === 'require-teacher-led') {
      for (const g of targets(r)) (req ? ctx.reqTL : ctx.prefTL)[g] = true;
    } else if (r.type === 'avoid-station' && r.stationId) {
      const s = stationIdx.get(r.stationId);
      if (s === undefined) continue;
      for (const g of targets(r)) (req ? ctx.reqAvoid : ctx.prefAvoid)[g].add(s);
    } else if (r.type === 'separate-groups' && r.groupId && r.otherGroupId) {
      const a = groupIdx.get(r.groupId);
      const b = groupIdx.get(r.otherGroupId);
      if (a === undefined || b === undefined || a === b) continue;
      (req ? ctx.reqSeparate : ctx.prefSeparate)[a].add(b);
      (req ? ctx.reqSeparate : ctx.prefSeparate)[b].add(a);
    }
  }
  // A required visit to a station the group must avoid is contradictory; the
  // avoid rule wins in search and the contradiction is reported by diagnosis.
  return ctx;
}

function dayName(d: Weekday) {
  return { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }[d];
}

function plural(n: number, one: string, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

// ---------------------------------------------------------------- Teacher staffing

/**
 * Assign adults to the teacher-led stations used in one rotation.
 * Fixed-staff stations take their person; the rest take any free adult in list
 * order. Greedy is optimal here because unfixed stations accept anyone.
 */
function staffSlot(ctx: Ctx, slot: number, tlStations: number[]): { ok: boolean; map: Map<number, number | null>; problems: { station: number; reason: string }[] } {
  const map = new Map<number, number | null>();
  const problems: { station: number; reason: string }[] = [];
  const taken = new Set<number>();
  const sorted = [...tlStations].sort((a, b) => a - b);
  for (const st of sorted) {
    const fixed = ctx.stations[st].staffId;
    if (!fixed) continue;
    const pi = ctx.staffIndex.get(fixed);
    if (pi === undefined) {
      map.set(st, null);
      problems.push({ station: st, reason: `${ctx.stations[st].name} must be led by a specific staff member who is not included in this schedule's staff list.` });
    } else if (!ctx.staff[pi].avail[slot]) {
      map.set(st, null);
      problems.push({ station: st, reason: `${ctx.staff[pi].name} leads ${ctx.stations[st].name} but is not available during ${ctx.slots[slot].label}.` });
    } else if (taken.has(pi)) {
      map.set(st, null);
      problems.push({ station: st, reason: `${ctx.staff[pi].name} cannot lead two teacher-led stations at the same time during ${ctx.slots[slot].label}.` });
    } else {
      taken.add(pi);
      map.set(st, pi);
    }
  }
  for (const st of sorted) {
    if (ctx.stations[st].staffId) continue;
    const pi = ctx.staff.findIndex((p, i) => p.avail[slot] && !taken.has(i));
    if (pi === -1) {
      map.set(st, null);
      problems.push({
        station: st,
        reason: ctx.staff.length
          ? `No adult is free to lead ${ctx.stations[st].name} during ${ctx.slots[slot].label}; every available adult is already leading another teacher-led station.`
          : `${ctx.stations[st].name} is teacher-led, but no teacher or staff member is included in this schedule.`,
      });
    } else {
      taken.add(pi);
      map.set(st, pi);
    }
  }
  return { ok: problems.length === 0, map, problems };
}

// ---------------------------------------------------------------- Search state

const NONE = -1; // explicitly empty cell
const UNSET = -2; // not decided yet

class State {
  cell: Int16Array; // [g * S + s] -> station index | NONE | UNSET
  load: Int32Array; // [st * S + s] -> students
  count: Int16Array; // [st * S + s] -> groups
  visits: Int16Array; // [g * T + st]
  tl: Int16Array; // [g] -> teacher-led sessions
  constructor(
    public G: number,
    public S: number,
    public T: number,
  ) {
    this.cell = new Int16Array(G * S).fill(UNSET);
    this.load = new Int32Array(T * S);
    this.count = new Int16Array(T * S);
    this.visits = new Int16Array(G * T);
    this.tl = new Int16Array(G);
  }
}

class Solver {
  st: State;
  nodes = 0;
  limitReached = false;
  locked: Uint8Array;
  constructor(
    public ctx: Ctx,
    public opts: { strict: boolean; repeatPolicy: Schedule['repeatPolicy']; budget: number; allowSharingAll?: boolean },
  ) {
    this.st = new State(ctx.groups.length, ctx.slots.length, ctx.stations.length);
    this.locked = new Uint8Array(ctx.groups.length * ctx.slots.length);
  }

  get G() {
    return this.ctx.groups.length;
  }
  get S() {
    return this.ctx.slots.length;
  }

  tlStationsIn(s: number, extra?: number): number[] {
    const out: number[] = [];
    const { st } = this;
    for (let t = 0; t < this.ctx.stations.length; t++) {
      if (!this.ctx.stations[t].teacherLed) continue;
      if (st.count[t * this.S + s] > 0 || t === extra) out.push(t);
    }
    return out;
  }

  sharingAllowed(t: number) {
    return this.opts.allowSharingAll || this.ctx.stations[t].allowSharing;
  }

  /** Hard-constraint check for placing group g at station t in slot s (cell currently unset). */
  canPlace(g: number, s: number, t: number): boolean {
    const { ctx, st, S } = this;
    if (!ctx.avail[t][s]) return false;
    const k = t * S + s;
    if (ctx.sizes[g] > ctx.stations[t].capacity - st.load[k]) return false;
    if (st.count[k] > 0 && !this.sharingAllowed(t)) return false;
    if (ctx.reqAvoid[g].has(t)) return false;
    for (const p of ctx.reqSeparate[g]) if (st.cell[p * S + s] === t) return false;
    if (this.opts.repeatPolicy === 'never' && st.visits[g * ctx.stations.length + t] > 0) return false;
    if (ctx.stations[t].teacherLed && st.count[k] === 0) {
      if (!staffSlot(ctx, s, this.tlStationsIn(s, t)).ok) return false;
    }
    return true;
  }

  place(g: number, s: number, t: number) {
    const { st, S, ctx } = this;
    st.cell[g * S + s] = t;
    if (t < 0) return;
    const k = t * S + s;
    st.load[k] += ctx.sizes[g];
    st.count[k] += 1;
    st.visits[g * ctx.stations.length + t] += 1;
    if (ctx.stations[t].teacherLed) st.tl[g] += 1;
  }

  unplace(g: number, s: number) {
    const { st, S, ctx } = this;
    const t = st.cell[g * S + s];
    st.cell[g * S + s] = UNSET;
    if (t < 0) return;
    const k = t * S + s;
    st.load[k] -= ctx.sizes[g];
    st.count[k] -= 1;
    st.visits[g * ctx.stations.length + t] -= 1;
    if (ctx.stations[t].teacherLed) st.tl[g] -= 1;
  }

  /** Can group g still meet its required visits with its undecided rotations? */
  coverageFeasible(g: number): boolean {
    const { ctx, st, S } = this;
    const T = ctx.stations.length;
    const open: number[] = [];
    for (let s = 0; s < S; s++) if (st.cell[g * S + s] === UNSET) open.push(s);
    let need = 0;
    let needsTLViaStation = false;
    for (const t of ctx.reqStations[g]) {
      if (ctx.reqAvoid[g].has(t)) return false;
      if (st.visits[g * T + t] > 0) continue;
      need++;
      if (ctx.stations[t].teacherLed) needsTLViaStation = true;
      if (!open.some((s) => ctx.avail[t][s] && ctx.sizes[g] <= ctx.stations[t].capacity)) return false;
    }
    if (ctx.reqTL[g] && st.tl[g] === 0 && !needsTLViaStation) {
      need++;
      const ok = open.some((s) => ctx.stations.some((x, t) => x.teacherLed && ctx.avail[t][s] && !ctx.reqAvoid[g].has(t) && ctx.sizes[g] <= x.capacity));
      if (!ok) return false;
    }
    return need <= open.length;
  }

  /** Heuristic desirability of a value, used to order the search. */
  valueScore(g: number, s: number, t: number): number {
    const { ctx, st, S } = this;
    const T = ctx.stations.length;
    const v = st.visits[g * T + t];
    let score = 0;
    if (ctx.reqStations[g].has(t) && v === 0) score += 100;
    if (ctx.prefStations[g].has(t) && v === 0) score += 30;
    if (ctx.stations[t].teacherLed && st.tl[g] === 0) score += ctx.reqTL[g] ? 80 : ctx.prefTL[g] ? 25 : 0;
    if (v > 0) score -= this.opts.repeatPolicy === 'allow' ? 5 * v : 40 * v;
    if (ctx.preferred[g] === t && v === 0) score += 10;
    if (ctx.prefAvoid[g].has(t)) score -= 50;
    for (const p of ctx.prefSeparate[g]) if (st.cell[p * S + s] === t) score -= 40;
    if (ctx.softDayPenalty[t]) score -= 30;
    score -= 8 * st.count[t * S + s];
    return score - t * 0.001;
  }

  domain(g: number, s: number): number[] {
    const out: number[] = [];
    for (let t = 0; t < this.ctx.stations.length; t++) if (this.canPlace(g, s, t)) out.push(t);
    return out;
  }

  /** Depth-first search with most-constrained-cell ordering. Returns true when every cell is decided. */
  dfs(): boolean {
    if (++this.nodes > this.opts.budget) {
      this.limitReached = true;
      return false;
    }
    const { G, S } = this;
    let best = -1;
    let bestDomain: number[] | null = null;
    for (let s = 0; s < S && (bestDomain === null || bestDomain.length > 0); s++) {
      for (let g = 0; g < G; g++) {
        if (this.st.cell[g * S + s] !== UNSET) continue;
        const d = this.domain(g, s);
        if (bestDomain === null || d.length < bestDomain.length) {
          best = g * S + s;
          bestDomain = d;
          if (d.length === 0) break;
        }
      }
    }
    if (best === -1) return true;
    const g = Math.floor(best / S);
    const s = best % S;
    const values = bestDomain!.map((t) => ({ t, v: this.valueScore(g, s, t) })).sort((a, b) => b.v - a.v || a.t - b.t);
    for (const { t } of values) {
      this.place(g, s, t);
      if (!this.opts.strict || this.coverageFeasible(g)) {
        if (this.dfs()) return true;
      }
      this.unplace(g, s);
      if (this.limitReached) return false;
    }
    if (!this.opts.strict) {
      this.place(g, s, NONE);
      if (this.dfs()) return true;
      this.unplace(g, s);
    }
    return false;
  }

  /** Global objective (higher is better). Hard constraints are assumed to hold. */
  objective(): number {
    const { ctx, st, G, S } = this;
    const T = ctx.stations.length;
    let score = 0;
    for (let g = 0; g < G; g++) {
      let distinct = 0;
      for (let s = 0; s < S; s++) {
        const t = st.cell[g * S + s];
        if (t < 0) {
          score -= 1000;
          continue;
        }
        if (ctx.prefAvoid[g].has(t)) score -= 40;
        if (ctx.softDayPenalty[t]) score -= 25;
        for (const p of ctx.prefSeparate[g]) if (p > g && st.cell[p * S + s] === t) score -= 40;
      }
      for (let t = 0; t < T; t++) {
        const v = st.visits[g * T + t];
        if (v > 0) distinct++;
        if (v > 1) score -= (this.opts.repeatPolicy === 'allow' ? 3 : 30) * (v - 1);
        if (ctx.reqStations[g].has(t) && v === 0) score -= 400;
        if (ctx.prefStations[g].has(t) && v === 0) score -= 60;
      }
      if (ctx.reqTL[g] && st.tl[g] === 0) score -= 400;
      if (ctx.prefTL[g] && st.tl[g] === 0) score -= 60;
      if (ctx.preferred[g] >= 0 && st.visits[g * T + ctx.preferred[g]] > 0) score += 8;
      score += 2 * distinct;
    }
    for (let k = 0; k < T * S; k++) if (st.count[k] > 1) score -= 5 * (st.count[k] - 1);
    return score;
  }

  coverageMet(g: number): boolean {
    const { ctx, st } = this;
    const T = ctx.stations.length;
    for (const t of ctx.reqStations[g]) if (st.visits[g * T + t] === 0) return false;
    if (ctx.reqTL[g] && st.tl[g] === 0) return false;
    return true;
  }

  /**
   * Deterministic first-improvement local search. Moves: change one cell to
   * another station (or fill an empty cell), or swap two groups' stations in
   * the same rotation. Every move is checked against the hard constraints.
   */
  improve(maxPasses = 40) {
    const { G, S, ctx } = this;
    const T = ctx.stations.length;
    let current = this.objective();
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let s = 0; s < S; s++) {
        for (let g = 0; g < G; g++) {
          if (this.locked[g * S + s]) continue;
          const old = this.st.cell[g * S + s];
          // single-cell change
          for (let t = 0; t < T; t++) {
            if (t === old) continue;
            this.unplace(g, s);
            if (this.canPlace(g, s, t)) {
              this.place(g, s, t);
              const ok = !this.opts.strict || this.coverageMet(g);
              const val = this.objective();
              if (ok && val > current + 1e-9) {
                current = val;
                improved = true;
                break;
              }
              this.unplace(g, s);
            }
            this.place(g, s, old);
          }
          const now = this.st.cell[g * S + s];
          if (now !== old) continue;
          // swap with another group in the same rotation
          for (let h = g + 1; h < G; h++) {
            if (this.locked[h * S + s]) continue;
            const a = this.st.cell[g * S + s];
            const b = this.st.cell[h * S + s];
            if (a === b) continue;
            this.unplace(g, s);
            this.unplace(h, s);
            let ok = true;
            if (b >= 0 && this.canPlace(g, s, b)) this.place(g, s, b);
            else if (b < 0 && !this.opts.strict) this.place(g, s, NONE);
            else ok = false;
            if (ok) {
              if (a >= 0 && this.canPlace(h, s, a)) this.place(h, s, a);
              else if (a < 0 && !this.opts.strict) this.place(h, s, NONE);
              else {
                ok = false;
                this.unplace(g, s);
              }
            }
            if (ok) {
              const cov = !this.opts.strict || (this.coverageMet(g) && this.coverageMet(h));
              const val = this.objective();
              if (cov && val > current + 1e-9) {
                current = val;
                improved = true;
                break;
              }
              this.unplace(g, s);
              this.unplace(h, s);
            }
            this.place(g, s, a);
            this.place(h, s, b);
          }
        }
      }
      if (!improved) break;
    }
    return current;
  }
}

// ---------------------------------------------------------------- Generation

interface Fixed {
  g: number;
  s: number;
  t: number;
  lock: Assignment;
}

function fixedCells(ctx: Ctx, schedule: Schedule, mode: 'all' | 'fill'): { fixed: Fixed[]; unknown: Assignment[] } {
  const fixed: Fixed[] = [];
  const unknown: Assignment[] = [];
  for (const a of schedule.assignments) {
    if (!a.stationId) continue;
    if (!a.locked && mode !== 'fill') continue;
    const g = ctx.groupIdx.get(a.groupId);
    const s = ctx.slotIdx.get(a.blockId);
    if (g === undefined || s === undefined) continue;
    const t = ctx.stationIdx.get(a.stationId);
    if (t === undefined) {
      unknown.push(a);
      continue;
    }
    if (fixed.some((f) => f.g === g && f.s === s)) continue;
    fixed.push({ g, s, t, lock: a });
  }
  return { fixed, unknown };
}

function runSolve(ctx: Ctx, schedule: Schedule, mode: 'all' | 'fill', strict: boolean, budget: number, relax: { repeatPolicy?: Schedule['repeatPolicy']; allowSharingAll?: boolean; ignoreLockKey?: string } = {}) {
  const solver = new Solver(ctx, { strict, repeatPolicy: relax.repeatPolicy ?? schedule.repeatPolicy, budget, allowSharingAll: relax.allowSharingAll });
  const { fixed } = fixedCells(ctx, schedule, mode);
  const lockProblems: { f: Fixed }[] = [];
  for (const f of fixed) {
    if (relax.ignoreLockKey && relax.ignoreLockKey === cellKey(f.lock.groupId, f.lock.blockId)) continue;
    if (solver.canPlace(f.g, f.s, f.t)) {
      solver.place(f.g, f.s, f.t);
      solver.locked[f.g * ctx.slots.length + f.s] = 1;
    } else {
      lockProblems.push({ f });
      if (!strict) {
        // Keep the teacher's choice in a partial result; the validator reports it.
        solver.place(f.g, f.s, f.t);
        solver.locked[f.g * ctx.slots.length + f.s] = 1;
      }
    }
  }
  if (strict && lockProblems.length) return { ok: false, solver, lockProblems };
  if (strict) {
    for (let g = 0; g < ctx.groups.length; g++) if (!solver.coverageFeasible(g)) return { ok: false, solver, lockProblems };
  }
  const ok = solver.dfs();
  return { ok, solver, lockProblems };
}

function toAssignments(ctx: Ctx, solver: Solver, schedule: Schedule): Assignment[] {
  const prev = new Map(schedule.assignments.map((a) => [cellKey(a.groupId, a.blockId), a]));
  const out: Assignment[] = [];
  const S = ctx.slots.length;
  ctx.groups.forEach((g, gi) => {
    ctx.slots.forEach((sl, si) => {
      const t = solver.st.cell[gi * S + si];
      const stationId = t >= 0 ? ctx.stations[t].id : null;
      const old = prev.get(cellKey(g.id, sl.id));
      const keep = old && old.stationId === stationId;
      out.push({
        groupId: g.id,
        blockId: sl.id,
        stationId,
        activity: keep ? old!.activity : undefined,
        locked: keep && solver.locked[gi * S + si] ? old!.locked : undefined,
      });
    });
  });
  return out.map((a) => {
    const clean: Assignment = { groupId: a.groupId, blockId: a.blockId, stationId: a.stationId };
    if (a.activity) clean.activity = a.activity;
    if (a.locked) clean.locked = true;
    return clean;
  });
}

const DEFAULT_BUDGET = 60_000;
const DIAG_BUDGET = 12_000;
const DIAG_TOTAL = 60_000;

export function generateSchedule(input: EngineInput, options: GenerateOptions = {}): GenerateResult {
  const mode = options.mode ?? 'all';
  const budget = options.nodeBudget ?? DEFAULT_BUDGET;
  const ctx = buildCtx(input);
  const schedule = input.schedule;

  if (!ctx.slots.length || !ctx.groups.length || !ctx.stations.length) {
    return { status: 'infeasible', assignments: schedule.assignments, findings: precheck(ctx, schedule, mode), suggestions: [], nodes: 0, limitReached: false, score: 0 };
  }

  const strictRun = runSolve(ctx, schedule, mode, true, budget);
  if (strictRun.ok) {
    const score = strictRun.solver.improve();
    return { status: 'valid', assignments: toAssignments(ctx, strictRun.solver, schedule), findings: [], suggestions: [], nodes: strictRun.solver.nodes, limitReached: false, score };
  }

  // No schedule meets every required rule (or the search limit was reached).
  const findings = precheck(ctx, schedule, mode);
  const suggestions = options.skipDiagnosis ? [] : diagnose(input, ctx, mode);
  const partial = runSolve(ctx, schedule, mode, false, budget);
  partial.solver.improve();
  const limitReached = strictRun.solver.limitReached && findings.every((f) => f.severity !== 'error');
  if (!findings.some((f) => f.severity === 'error')) {
    findings.push({
      key: 'search',
      severity: 'error',
      code: 'unassigned',
      title: limitReached ? 'Search limit reached' : 'Required rules cannot all be met together',
      message: limitReached
        ? `The scheduler tried ${strictRun.solver.nodes.toLocaleString()} combinations without finding a schedule that meets every required rule. One may still exist, but it was not found.`
        : 'Each rule can be met on its own, but no arrangement satisfies all required rules, capacities and staffing at the same time.',
      suggestion: suggestions.length ? 'See the tested suggestions below.' : 'Try changing a required rule to preferred, adding a station, or allowing repeats.',
      groupIds: [],
      stationIds: [],
      blockIds: [],
    });
  }
  return {
    status: limitReached ? 'incomplete' : 'infeasible',
    assignments: toAssignments(ctx, partial.solver, schedule),
    findings,
    suggestions,
    nodes: strictRun.solver.nodes,
    limitReached,
    score: partial.solver.objective(),
  };
}

// ---------------------------------------------------------------- Diagnosis

/**
 * Necessary-condition checks. Each finding is a proven reason that the
 * required rules cannot all be met, explained in plain language.
 */
function precheck(ctx: Ctx, schedule: Schedule, mode: 'all' | 'fill'): Conflict[] {
  const out: Conflict[] = [];
  const add = (c: Omit<Conflict, 'severity'> & { severity?: Conflict['severity'] }) => out.push({ severity: 'error', ...c });
  const { slots, groups, stations, sizes, fmt } = ctx;

  if (!slots.length)
    add({ key: 'no-rotations', code: 'no-rotations', title: 'No rotation periods', message: 'This schedule has no rotation periods yet.', suggestion: 'Add rotation periods on the Timeline step.', groupIds: [], stationIds: [], blockIds: [] });
  if (!groups.length)
    add({ key: 'no-groups', code: 'no-groups', title: 'No groups selected', message: 'No groups are included in this schedule.', suggestion: 'Choose the groups that rotate on the Groups & stations step.', groupIds: [], stationIds: [], blockIds: [] });
  if (!stations.length)
    add({ key: 'no-stations', code: 'no-stations', title: 'No active stations selected', message: 'No active stations are included in this schedule.', suggestion: 'Choose the stations groups can use on the Groups & stations step.', groupIds: [], stationIds: [], blockIds: [] });
  if (out.length) return out;

  const maxCapEver = (g: number) => Math.max(0, ...stations.map((st, t) => (ctx.reqAvoid[g].has(t) || !ctx.avail[t].some(Boolean) ? 0 : st.capacity)));

  // Group too large for any usable station
  groups.forEach((g, gi) => {
    const cap = maxCapEver(gi);
    if (sizes[gi] > cap)
      add({
        key: `too-big-${g.id}`,
        code: 'capacity',
        title: `${g.name} is larger than every station`,
        message: `${g.name} has ${plural(sizes[gi], 'student')}, but the largest station it can use holds ${cap}.`,
        suggestion: `Raise a station's capacity to at least ${sizes[gi]}, or split ${g.name} into smaller groups.`,
        groupIds: [g.id],
        stationIds: [],
        blockIds: [],
      });
  });

  // Per rotation: enough places for every group?
  const positive = sizes.filter((n) => n > 0);
  const minSize = positive.length ? Math.min(...positive) : 1;
  slots.forEach((sl, s) => {
    let places = 0;
    let seats = 0;
    stations.forEach((st, t) => {
      if (!ctx.avail[t][s]) return;
      seats += st.capacity;
      places += st.allowSharing ? Math.max(1, Math.floor(st.capacity / minSize)) : 1;
    });
    // Teacher-led stations beyond the number of available adults cannot be used.
    const tlAvail = stations.filter((st, t) => st.teacherLed && ctx.avail[t][s]).length;
    const adults = ctx.staff.filter((p) => p.avail[s]).length;
    const unusableTL = Math.max(0, tlAvail - adults);
    places -= unusableTL;
    if (groups.length > places)
      add({
        key: `places-${sl.id}`,
        code: 'capacity',
        title: `Not enough stations during ${sl.label}`,
        message: `${sl.label} (${formatRange(sl, fmt)}) has ${plural(groups.length, 'group')}, but the stations available then can take at most ${places}${unusableTL ? ` (${plural(unusableTL, 'teacher-led station')} cannot be used because not enough adults are free)` : ''}.`,
        suggestion: 'Add a station, allow sharing at a station with spare capacity, make another adult available, or include fewer groups.',
        groupIds: [],
        stationIds: [],
        blockIds: [sl.id],
      });
    const students = sizes.reduce((a, b) => a + b, 0);
    if (students > seats)
      add({
        key: `seats-${sl.id}`,
        code: 'capacity',
        title: `Not enough seats during ${sl.label}`,
        message: `${plural(students, 'student')} rotate during ${sl.label}, but the available stations seat only ${seats} in total.`,
        suggestion: 'Raise station capacities or add another station.',
        groupIds: [],
        stationIds: [],
        blockIds: [sl.id],
      });
  });

  // Teacher-led requirements
  const needTL = groups.map((_, gi) => gi).filter((gi) => ctx.reqTL[gi]);
  if (needTL.length) {
    const tlStations = stations.map((st, t) => (st.teacherLed ? t : -1)).filter((t) => t >= 0);
    if (!tlStations.length) {
      add({
        key: 'no-tl-station',
        code: 'require-teacher-led',
        title: 'No teacher-led station',
        message: `${plural(needTL.length, 'group')} must receive a teacher-led session, but no teacher-led station is included in this schedule.`,
        suggestion: 'Add a teacher-led station (for example Teacher Table) to this schedule.',
        groupIds: needTL.map((gi) => groups[gi].id),
        stationIds: [],
        blockIds: [],
      });
    } else {
      // A group that must get teacher-led time but cannot use any teacher-led station
      for (const gi of needTL) {
        const g = groups[gi];
        const options = tlStations.filter((t) => ctx.avail[t].some(Boolean));
        const allowed = options.filter((t) => !ctx.reqAvoid[gi].has(t));
        const fits = allowed.filter((t) => sizes[gi] <= stations[t].capacity);
        if (fits.length) continue;
        const avoided = options.filter((t) => ctx.reqAvoid[gi].has(t)).map((t) => stations[t].name);
        const small = allowed.map((t) => stations[t]);
        add({
          key: `tl-impossible-${g.id}`,
          code: 'require-teacher-led',
          title: `${g.name} cannot get a teacher-led session`,
          message: avoided.length && !small.length
            ? `${g.name} must receive a teacher-led session, but a required rule keeps it away from ${avoided.join(' and ')}, the only teacher-led station${avoided.length === 1 ? '' : 's'} available.`
            : small.length
              ? `${g.name} must receive a teacher-led session, but has ${plural(sizes[gi], 'student')} and ${small.map((x) => `${x.name} holds ${x.capacity}`).join(', ')}.`
              : `${g.name} must receive a teacher-led session, but no teacher-led station is available during this schedule's rotations.`,
          suggestion: avoided.length && !small.length ? `Remove or make preferred the rule that keeps ${g.name} away from ${avoided[0]}, or add another teacher-led station.` : 'Raise the teacher-led station\'s capacity, change its available times, or make the teacher-led rule preferred for this group.',
          groupIds: [g.id],
          stationIds: options.map((t) => stations[t].id),
          blockIds: [],
        });
      }
      let opportunities = 0;
      slots.forEach((_, s) => {
        const adults = ctx.staff.filter((p) => p.avail[s]).length;
        const usable = tlStations.filter((t) => ctx.avail[t][s]);
        const perStation = usable.map((t) => (stations[t].allowSharing ? Math.max(1, Math.floor(stations[t].capacity / minSize)) : 1));
        perStation.sort((a, b) => b - a);
        opportunities += perStation.slice(0, adults).reduce((a, b) => a + b, 0);
      });
      if (needTL.length > opportunities)
        add({
          key: 'tl-opportunities',
          code: 'require-teacher-led',
          title: 'Not enough teacher-led time',
          message: `${plural(needTL.length, 'group')} must receive a teacher-led session, but with the adults and teacher-led stations available, only ${plural(opportunities, 'teacher-led session')} fit in this schedule.`,
          suggestion: 'Add a rotation, make another adult available, add a teacher-led station, or change the teacher-led rule to preferred for some groups.',
          groupIds: needTL.map((gi) => groups[gi].id),
          stationIds: tlStations.map((t) => stations[t].id),
          blockIds: [],
        });
      if (!ctx.staff.length)
        add({
          key: 'no-staff',
          code: 'teacher',
          title: 'No adults in this schedule',
          message: 'Teacher-led sessions are required, but no teacher or staff member is included in this schedule.',
          suggestion: 'Add yourself (or another adult) on the Teachers step.',
          groupIds: [],
          stationIds: [],
          blockIds: [],
        });
    }
  }

  // Required station visits
  const requiredBy = new Map<number, number[]>();
  groups.forEach((g, gi) => {
    for (const t of ctx.reqStations[gi]) {
      requiredBy.set(t, [...(requiredBy.get(t) ?? []), gi]);
      const st = stations[t];
      if (ctx.reqAvoid[gi].has(t))
        add({
          key: `contradiction-${g.id}-${st.id}`,
          code: 'require-station',
          title: 'Contradictory rules',
          message: `${g.name} is required both to visit and to avoid ${st.name}.`,
          suggestion: 'Remove one of the two rules.',
          groupIds: [g.id],
          stationIds: [st.id],
          blockIds: [],
        });
      else if (sizes[gi] > st.capacity)
        add({
          key: `req-cap-${g.id}-${st.id}`,
          code: 'require-station',
          title: `${g.name} cannot fit at ${st.name}`,
          message: `${g.name} must visit ${st.name}, but has ${plural(sizes[gi], 'student')} and ${st.name} holds ${st.capacity}.`,
          suggestion: `Raise ${st.name}'s capacity to at least ${sizes[gi]}, or make this rule preferred.`,
          groupIds: [g.id],
          stationIds: [st.id],
          blockIds: [],
        });
    }
    const required = ctx.reqStations[gi].size + (ctx.reqTL[gi] && ![...ctx.reqStations[gi]].some((t) => stations[t].teacherLed) ? 1 : 0);
    if (required > slots.length)
      add({
        key: `too-many-req-${g.id}`,
        code: 'require-station',
        title: `${g.name} has more required visits than rotations`,
        message: `${g.name} must make ${plural(required, 'required visit')}, but the schedule has only ${plural(slots.length, 'rotation')}.`,
        suggestion: 'Add rotations or change some required visits to preferred.',
        groupIds: [g.id],
        stationIds: [],
        blockIds: [],
      });
  });
  for (const [t, gis] of requiredBy) {
    const st = stations[t];
    const openSlots = slots.filter((_, s) => ctx.avail[t][s]);
    if (!openSlots.length) {
      const reason = ctx.availReason[t].find(Boolean);
      add({
        key: `req-unavail-${st.id}`,
        code: 'station-unavailable',
        title: `${st.name} is never available`,
        message: `${plural(gis.length, 'group')} must visit ${st.name}, but it is not available during any rotation in this schedule. ${reason ?? ''}`.trim(),
        suggestion: `Change ${st.name}'s available days or times, or make the rule preferred.`,
        groupIds: gis.map((gi) => groups[gi].id),
        stationIds: [st.id],
        blockIds: [],
      });
      continue;
    }
    const perSlot = st.allowSharing ? Math.max(1, Math.floor(st.capacity / minSize)) : 1;
    if (gis.length > openSlots.length * perSlot)
      add({
        key: `req-volume-${st.id}`,
        code: 'require-station',
        title: `Too many groups need ${st.name}`,
        message: `${plural(gis.length, 'group')} must visit ${st.name}, but it is available in only ${plural(openSlots.length, 'rotation')} and can take ${plural(perSlot, 'group')} at a time.`,
        suggestion: `Add rotations when ${st.name} is available, allow sharing at ${st.name}, or make the rule preferred for some groups.`,
        groupIds: gis.map((gi) => groups[gi].id),
        stationIds: [st.id],
        blockIds: [],
      });
  }

  // Repeats not allowed but too few usable stations
  if (schedule.repeatPolicy === 'never') {
    groups.forEach((g, gi) => {
      const usable = stations.filter((st, t) => ctx.avail[t].some(Boolean) && st.capacity >= sizes[gi] && !ctx.reqAvoid[gi].has(t)).length;
      if (usable < slots.length)
        add({
          key: `repeat-${g.id}`,
          code: 'repeat',
          title: `${g.name} would have to repeat a station`,
          message: `${g.name} has ${plural(slots.length, 'rotation')} but can use only ${plural(usable, 'different station')}, and repeat visits are not allowed.`,
          suggestion: 'Allow repeat visits, add stations, or remove a rotation.',
          groupIds: [g.id],
          stationIds: [],
          blockIds: [],
        });
    });
  }

  // Locked (or kept) assignments that break a hard rule on their own
  const probe = new Solver(ctx, { strict: true, repeatPolicy: schedule.repeatPolicy, budget: 1 });
  for (const f of fixedCells(ctx, schedule, mode).fixed) {
    const g = groups[f.g];
    const st = stations[f.t];
    const sl = slots[f.s];
    const reason = lockReason(ctx, probe, f.g, f.s, f.t);
    if (reason) {
      add({
        key: `lock-${f.lock.groupId}-${f.lock.blockId}`,
        code: 'capacity',
        title: `${f.lock.locked ? 'Locked' : 'Kept'} assignment cannot be kept`,
        message: `${g.name} at ${st.name} during ${sl.label}: ${reason}`,
        suggestion: f.lock.locked ? 'Unlock or change this assignment.' : 'Use "Regenerate all" instead of "Fill empty cells", or change this assignment.',
        groupIds: [g.id],
        stationIds: [st.id],
        blockIds: [sl.id],
      });
    } else {
      probe.place(f.g, f.s, f.t);
    }
  }
  for (const a of fixedCells(ctx, schedule, mode).unknown) {
    add({
      key: `lock-unknown-${a.groupId}-${a.blockId}`,
      code: 'unknown-station',
      title: 'Locked station is not in this schedule',
      message: `${ctx.groupName(a.groupId)} is locked to ${ctx.stationName(a.stationId!)}, which is inactive, deleted or not selected for this schedule.`,
      suggestion: 'Unlock the assignment or add the station back.',
      groupIds: [a.groupId],
      stationIds: [a.stationId!],
      blockIds: [a.blockId],
    });
  }
  return out;
}

function lockReason(ctx: Ctx, solver: Solver, g: number, s: number, t: number): string | null {
  const st = ctx.stations[t];
  if (!ctx.avail[t][s]) return ctx.availReason[t][s] ?? `${st.name} is not available then.`;
  const k = t * ctx.slots.length + s;
  if (solver.st.count[k] > 0 && !st.allowSharing) return `${st.name} already has another locked group and does not allow sharing.`;
  if (ctx.sizes[g] > st.capacity - solver.st.load[k]) return `${st.name} would hold ${solver.st.load[k] + ctx.sizes[g]} students, over its capacity of ${st.capacity}.`;
  if (ctx.reqAvoid[g].has(t)) return `a required rule says ${ctx.groups[g].name} must not use ${st.name}.`;
  for (const p of ctx.reqSeparate[g]) if (solver.st.cell[p * ctx.slots.length + s] === t) return `a required rule keeps ${ctx.groups[g].name} and ${ctx.groups[p].name} apart.`;
  if (solver.opts.repeatPolicy === 'never' && solver.st.visits[g * ctx.stations.length + t] > 0) return `${ctx.groups[g].name} is already locked to ${st.name} in another rotation, and repeats are not allowed.`;
  if (st.teacherLed && solver.st.count[k] === 0) {
    const r = staffSlot(ctx, s, solver.tlStationsIn(s, t));
    if (!r.ok) return r.problems[0].reason;
  }
  return null;
}

/** Try single relaxations; report those that make a valid schedule possible. */
function diagnose(input: EngineInput, ctx: Ctx, mode: 'all' | 'fill'): Suggestion[] {
  const schedule = input.schedule;
  const out: Suggestion[] = [];
  // Total effort for all relaxation tests is capped so diagnosis stays quick.
  let spent = 0;
  const attempt = (c: Ctx, relax: Parameters<typeof runSolve>[5]) => {
    if (spent >= DIAG_TOTAL) return false;
    const r = runSolve(c, schedule, mode, true, Math.min(DIAG_BUDGET, DIAG_TOTAL - spent), relax);
    spent += r.solver.nodes;
    return r.ok;
  };
  const tryRules = (rules: ScheduleRule[], relax: Parameters<typeof runSolve>[5] = {}) => attempt(rules === schedule.rules ? ctx : buildCtx(input, rules), relax);
  const MAX_TESTS = 24;
  let tests = 0;

  for (const r of schedule.rules) {
    if (r.strength !== 'required' || tests >= MAX_TESTS) continue;
    tests++;
    const rules = schedule.rules.map((x) => (x.id === r.id ? { ...x, strength: 'preferred' as const } : x));
    if (tryRules(rules)) out.push({ key: `rule-${r.id}`, message: `Change the rule "${describeRule(r, ctx.groupName, ctx.stationName)}" from required to preferred.` });
  }
  if (schedule.repeatPolicy === 'never' && tests < MAX_TESTS) {
    tests++;
    if (tryRules(schedule.rules, { repeatPolicy: 'avoid' })) out.push({ key: 'repeat', message: 'Allow groups to repeat a station when necessary (set repeat visits to "Avoid when possible").' });
  }
  if (ctx.stations.some((s) => !s.allowSharing) && tests < MAX_TESTS) {
    tests++;
    if (tryRules(schedule.rules, { allowSharingAll: true })) out.push({ key: 'sharing', message: 'Allow two smaller groups to share a station when its capacity permits (Stations > edit > "Allow more than one group at a time").' });
  }
  for (const a of schedule.assignments) {
    if (!a.locked || !a.stationId || tests >= MAX_TESTS) continue;
    tests++;
    const key = cellKey(a.groupId, a.blockId);
    if (attempt(ctx, { ignoreLockKey: key })) {
      const sl = ctx.slots.find((s) => s.id === a.blockId);
      out.push({ key: `lock-${key}`, message: `Unlock ${ctx.groupName(a.groupId)} at ${ctx.stationName(a.stationId)}${sl ? ` during ${sl.label}` : ''}.` });
    }
  }
  return out;
}

export function describeRule(r: ScheduleRule, groupName: (id: string) => string, stationName: (id: string) => string): string {
  const who = r.groupId === 'all' || !r.groupId ? 'Every group' : groupName(r.groupId);
  switch (r.type) {
    case 'require-station':
      return `${who} visits ${r.stationId ? stationName(r.stationId) : 'a station'}`;
    case 'require-teacher-led':
      return `${who} receives a teacher-led session`;
    case 'avoid-station':
      return `${who} does not use ${r.stationId ? stationName(r.stationId) : 'a station'}`;
    case 'separate-groups':
      return `${r.groupId ? groupName(r.groupId) : 'A group'} and ${r.otherGroupId ? groupName(r.otherGroupId) : 'another group'} do not share a station`;
    case 'station-days':
      return `${r.stationId ? stationName(r.stationId) : 'A station'} is used only on ${(r.days ?? []).map(dayName).join(', ') || 'no days'}`;
  }
}

// ---------------------------------------------------------------- Validation of any assignment set

/**
 * Check a schedule's current assignments (generated or edited by hand) against
 * every rule. This is the single source of truth for conflicts shown in the app.
 */
export function analyzeSchedule(input: EngineInput): Analysis {
  const ctx = buildCtx(input);
  const { schedule } = input;
  const { slots, groups, stations, sizes, fmt } = ctx;
  const conflicts: Conflict[] = [];
  const errorCells = new Set<string>();
  const warningCells = new Set<string>();
  const staffing: Analysis['staffing'] = {};
  const add = (c: Conflict, cells: string[] = []) => {
    conflicts.push(c);
    for (const k of cells) (c.severity === 'error' ? errorCells : warningCells).add(k);
  };

  // ----- structure
  if (!slots.length) add({ key: 'no-rotations', severity: 'error', code: 'no-rotations', title: 'No rotation periods', message: 'Add at least one rotation period to the timeline.', groupIds: [], stationIds: [], blockIds: [] });
  if (!groups.length) add({ key: 'no-groups', severity: 'error', code: 'no-groups', title: 'No groups selected', message: 'Choose the groups that rotate in this schedule.', groupIds: [], stationIds: [], blockIds: [] });
  if (!stations.length) add({ key: 'no-stations', severity: 'error', code: 'no-stations', title: 'No active stations selected', message: 'Choose the stations groups can use.', groupIds: [], stationIds: [], blockIds: [] });
  if (ctx.missingGroupIds.length)
    add({ key: 'missing-groups', severity: 'warning', code: 'missing-record', title: 'Deleted group', message: `${plural(ctx.missingGroupIds.length, 'group')} in this schedule no longer exist and are ignored.`, suggestion: 'Open the schedule settings and save to tidy the list.', groupIds: [], stationIds: [], blockIds: [] });
  if (ctx.missingStationIds.length)
    add({ key: 'missing-stations', severity: 'warning', code: 'missing-record', title: 'Deleted station', message: `${plural(ctx.missingStationIds.length, 'station')} in this schedule no longer exist and are ignored.`, groupIds: [], stationIds: [], blockIds: [] });
  for (const s of ctx.inactiveStations)
    add({ key: `inactive-${s.id}`, severity: 'warning', code: 'missing-record', title: `${s.name} is inactive`, message: `${s.name} is marked inactive, so it is not used in this schedule.`, suggestion: 'Reactivate it on the Stations page if you need it.', groupIds: [], stationIds: [s.id], blockIds: [] });

  // ----- timeline
  const blocks = schedule.blocks;
  const winStart = schedule.startTime;
  const winEnd = schedule.endTime;
  for (const b of blocks) {
    const name = b.kind === 'rotation' ? slots.find((s) => s.id === b.id)?.label ?? 'Rotation' : b.label || b.kind;
    if (!isValidTime(b.start) || !isValidTime(b.end) || toMinutes(b.end) <= toMinutes(b.start)) {
      add({ key: `bad-time-${b.id}`, severity: 'error', code: 'timeline', title: 'Invalid time block', message: `${name} must end after it starts.`, suggestion: 'Fix the start and end times on the Timeline step.', groupIds: [], stationIds: [], blockIds: [b.id] });
      continue;
    }
    if (b.kind === 'rotation' && isValidTime(winStart) && isValidTime(winEnd) && !contains({ start: winStart, end: winEnd }, b))
      add({
        key: `outside-${b.id}`,
        severity: 'error',
        code: 'timeline',
        title: 'Rotation outside the schedule time',
        message: `${name} (${formatRange(b, fmt)}) falls outside the schedule's time (${formatRange({ start: winStart, end: winEnd }, fmt)}). There is not enough time for every rotation.`,
        suggestion: 'Shorten rotations or transitions, remove a rotation, or extend the end time.',
        groupIds: [],
        stationIds: [],
        blockIds: [b.id],
      });
  }
  const valid = blocks.filter((b) => isValidTime(b.start) && isValidTime(b.end) && toMinutes(b.end) > toMinutes(b.start));
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const a = valid[i];
      const b = valid[j];
      if (!overlaps(a, b)) continue;
      const rot = [a, b].filter((x) => x.kind === 'rotation');
      if (!rot.length) continue;
      const other = rot.length === 2 ? b : a.kind === 'rotation' ? b : a;
      const r = rot[0];
      const rName = slots.find((s) => s.id === r.id)?.label ?? 'A rotation';
      const oName = other.kind === 'rotation' ? slots.find((s) => s.id === other.id)?.label ?? 'another rotation' : `${other.label || other.kind} (${formatRange(other, fmt)})`;
      const severe = other.kind !== 'transition';
      add({
        key: `overlap-${a.id}-${b.id}`,
        severity: severe ? 'error' : 'warning',
        code: 'timeline',
        title: other.kind === 'rotation' ? 'Rotations overlap' : `Rotation overlaps ${other.kind === 'transition' ? 'a transition' : other.kind === 'lunch' ? 'lunch' : other.kind === 'break' ? 'a break' : 'an unavailable time'}`,
        message: `${rName} (${formatRange(r, fmt)}) overlaps ${oName}.`,
        suggestion: 'Adjust the times on the Timeline step so blocks do not overlap.',
        groupIds: [],
        stationIds: [],
        blockIds: [a.id, b.id],
      });
    }
  }

  // ----- groups
  groups.forEach((g, gi) => {
    if (sizes[gi] === 0)
      add({ key: `empty-${g.id}`, severity: 'warning', code: 'empty-group', title: `${g.name} has no active students`, message: `${g.name} has no active students assigned.`, suggestion: 'Assign students on the Groups page, or remove the group from this schedule.', groupIds: [g.id], stationIds: [], blockIds: [] });
  });
  // A student in two groups that rotate at the same time would be in two places at once.
  const studentNames = new Map(input.students.map((s) => [s.id, `${s.firstName} ${s.lastName}`.trim()]));
  const activeIds = new Set(input.students.filter((s) => s.status === 'active').map((s) => s.id));
  for (let a = 0; a < groups.length; a++) {
    for (let b = a + 1; b < groups.length; b++) {
      const shared = groups[a].studentIds.filter((id) => activeIds.has(id) && groups[b].studentIds.includes(id));
      if (!shared.length) continue;
      const names = shared.map((id) => studentNames.get(id) ?? 'A student');
      add({
        key: `overlap-students-${groups[a].id}-${groups[b].id}`,
        severity: 'error',
        code: 'student-overlap',
        title: 'Student in two groups at once',
        message: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} ${shared.length === 1 ? 'is' : 'are'} in both ${groups[a].name} and ${groups[b].name}, which rotate at the same time in this schedule.`,
        suggestion: 'Use groups with no shared students in one schedule. Students can belong to different groups on different days or schedules.',
        groupIds: [groups[a].id, groups[b].id],
        stationIds: [],
        blockIds: [],
      });
    }
  }

  // ----- assignments
  const cellOf = new Map<string, Assignment>();
  for (const a of schedule.assignments) cellOf.set(cellKey(a.groupId, a.blockId), a);
  const S = slots.length;
  const T = stations.length;
  const visits = groups.map(() => new Array<number>(T).fill(0));
  const tlCount = groups.map(() => 0);
  let assigned = 0;

  slots.forEach((sl, s) => {
    const atStation = new Map<number, number[]>(); // station -> groups
    groups.forEach((g, gi) => {
      const k = cellKey(g.id, sl.id);
      const a = cellOf.get(k);
      if (!a || !a.stationId) {
        add(
          { key: `unassigned-${k}`, severity: 'error', code: 'unassigned', title: 'Group without a station', message: `${g.name} has no station during ${sl.label} (${formatRange(sl, fmt)}).`, suggestion: 'Choose a station for this cell or run automatic scheduling.', groupIds: [g.id], stationIds: [], blockIds: [sl.id] },
          [k],
        );
        return;
      }
      const t = ctx.stationIdx.get(a.stationId);
      if (t === undefined) {
        add(
          { key: `unknown-${k}`, severity: 'error', code: 'unknown-station', title: 'Station not available in this schedule', message: `${g.name} is assigned to ${ctx.stationName(a.stationId)} during ${sl.label}, but that station is inactive, deleted or not selected for this schedule.`, suggestion: 'Choose another station.', groupIds: [g.id], stationIds: [a.stationId], blockIds: [sl.id] },
          [k],
        );
        return;
      }
      assigned++;
      atStation.set(t, [...(atStation.get(t) ?? []), gi]);
      visits[gi][t]++;
      if (stations[t].teacherLed) tlCount[gi]++;
      if (!ctx.avail[t][s])
        add({ key: `unavail-${k}`, severity: 'error', code: 'station-unavailable', title: 'Station not available', message: `${g.name} is at ${stations[t].name} during ${sl.label}. ${ctx.availReason[t][s] ?? ''}`.trim(), suggestion: 'Choose a station that is available then.', groupIds: [g.id], stationIds: [stations[t].id], blockIds: [sl.id] }, [k]);
      if (ctx.reqAvoid[gi].has(t) || ctx.prefAvoid[gi].has(t)) {
        const req = ctx.reqAvoid[gi].has(t);
        add(
          { key: `avoid-${k}`, severity: req ? 'error' : 'warning', code: 'avoid-station', title: req ? 'Required rule broken' : 'Preference not met', message: `${g.name} is at ${stations[t].name} during ${sl.label}, but a ${req ? 'required' : 'preferred'} rule says ${g.name} should not use ${stations[t].name}.`, suggestion: 'Choose another station.', groupIds: [g.id], stationIds: [stations[t].id], blockIds: [sl.id] },
          [k],
        );
      }
      if (ctx.softDayPenalty[t])
        add({ key: `days-${k}`, severity: 'warning', code: 'station-days', title: 'Preference not met', message: `${stations[t].name} is used on a day outside its preferred days (${g.name}, ${sl.label}).`, groupIds: [g.id], stationIds: [stations[t].id], blockIds: [sl.id] }, [k]);
    });

    // capacity, sharing, separation
    for (const [t, gis] of atStation) {
      const st = stations[t];
      const cells = gis.map((gi) => cellKey(groups[gi].id, sl.id));
      const students = gis.reduce((n, gi) => n + sizes[gi], 0);
      const names = gis.map((gi) => groups[gi].name).join(' and ');
      if (students > st.capacity)
        add(
          {
            key: `cap-${st.id}-${sl.id}`,
            severity: 'error',
            code: 'capacity',
            title: 'Station over capacity',
            message: `${st.name} has ${plural(students, 'student')} during ${sl.label} (${names}), but holds ${st.capacity}.`,
            suggestion: gis.length > 1 ? 'Move one group to another station.' : `Raise ${st.name}'s capacity or move ${names} to a larger station.`,
            groupIds: gis.map((gi) => groups[gi].id),
            stationIds: [st.id],
            blockIds: [sl.id],
          },
          cells,
        );
      if (gis.length > 1 && !st.allowSharing)
        add(
          { key: `share-${st.id}-${sl.id}`, severity: 'error', code: 'sharing', title: 'Station double-booked', message: `${names} are both at ${st.name} during ${sl.label}, and ${st.name} takes one group at a time.`, suggestion: 'Move one group, or allow sharing for this station.', groupIds: gis.map((gi) => groups[gi].id), stationIds: [st.id], blockIds: [sl.id] },
          cells,
        );
      for (let i = 0; i < gis.length; i++) {
        for (let j = i + 1; j < gis.length; j++) {
          const a = gis[i];
          const b = gis[j];
          const req = ctx.reqSeparate[a].has(b);
          if (!req && !ctx.prefSeparate[a].has(b)) continue;
          add(
            {
              key: `sep-${groups[a].id}-${groups[b].id}-${sl.id}`,
              severity: req ? 'error' : 'warning',
              code: 'separate-groups',
              title: req ? 'Required rule broken' : 'Preference not met',
              message: `${groups[a].name} and ${groups[b].name} share ${st.name} during ${sl.label}, but a ${req ? 'required' : 'preferred'} rule keeps them apart.`,
              suggestion: 'Move one of the groups.',
              groupIds: [groups[a].id, groups[b].id],
              stationIds: [st.id],
              blockIds: [sl.id],
            },
            [cellKey(groups[a].id, sl.id), cellKey(groups[b].id, sl.id)],
          );
        }
      }
    }

    // staffing
    const tlUsed = [...atStation.keys()].filter((t) => stations[t].teacherLed);
    const res = staffSlot(ctx, s, tlUsed);
    staffing[sl.id] = {};
    for (const [t, p] of res.map) staffing[sl.id][stations[t].id] = p === null ? null : ctx.staff[p].id;
    for (const p of res.problems) {
      const gis = atStation.get(p.station) ?? [];
      add(
        { key: `teacher-${stations[p.station].id}-${sl.id}`, severity: 'error', code: 'teacher', title: 'No adult for a teacher-led station', message: p.reason, suggestion: 'Move this group to an independent station, or make another adult available at this time.', groupIds: gis.map((gi) => groups[gi].id), stationIds: [stations[p.station].id], blockIds: [sl.id] },
        gis.map((gi) => cellKey(groups[gi].id, sl.id)),
      );
    }
  });

  // ----- per-group coverage, repeats
  groups.forEach((g, gi) => {
    const rowCells = slots.map((sl) => cellKey(g.id, sl.id));
    for (const t of ctx.reqStations[gi])
      if (visits[gi][t] === 0)
        add({ key: `req-${g.id}-${stations[t].id}`, severity: 'error', code: 'require-station', title: 'Required visit missing', message: `${g.name} must visit ${stations[t].name}, but it is not scheduled there.`, suggestion: `Assign ${g.name} to ${stations[t].name} in one rotation.`, groupIds: [g.id], stationIds: [stations[t].id], blockIds: [] }, rowCells);
    for (const t of ctx.prefStations[gi])
      if (visits[gi][t] === 0)
        add({ key: `pref-${g.id}-${stations[t].id}`, severity: 'warning', code: 'require-station', title: 'Preference not met', message: `${g.name} is not scheduled at ${stations[t].name} (preferred).`, groupIds: [g.id], stationIds: [stations[t].id], blockIds: [] });
    if (ctx.reqTL[gi] && tlCount[gi] === 0)
      add({ key: `reqtl-${g.id}`, severity: 'error', code: 'require-teacher-led', title: 'Teacher-led session missing', message: `${g.name} must receive a teacher-led session, but none is scheduled.`, suggestion: `Assign ${g.name} to a teacher-led station in one rotation.`, groupIds: [g.id], stationIds: [], blockIds: [] }, rowCells);
    else if (ctx.prefTL[gi] && tlCount[gi] === 0)
      add({ key: `preftl-${g.id}`, severity: 'warning', code: 'require-teacher-led', title: 'Preference not met', message: `${g.name} has no teacher-led session (preferred).`, groupIds: [g.id], stationIds: [], blockIds: [] });
    visits[gi].forEach((v, t) => {
      if (v <= 1 || schedule.repeatPolicy === 'allow') return;
      const never = schedule.repeatPolicy === 'never';
      const cells = slots.filter((sl) => cellOf.get(cellKey(g.id, sl.id))?.stationId === stations[t].id).map((sl) => cellKey(g.id, sl.id));
      add(
        { key: `repeat-${g.id}-${stations[t].id}`, severity: never ? 'error' : 'warning', code: 'repeat', title: never ? 'Repeat visit not allowed' : 'Repeat visit', message: `${g.name} visits ${stations[t].name} ${v} times.`, suggestion: never ? 'Choose a different station for one of these rotations.' : undefined, groupIds: [g.id], stationIds: [stations[t].id], blockIds: [] },
        cells,
      );
    });
  });

  const errors = conflicts.filter((c) => c.severity === 'error').length;
  const totalCells = groups.length * S;
  return {
    slots,
    conflicts,
    errors,
    warnings: conflicts.length - errors,
    staffing,
    errorCells,
    warningCells,
    assignedCells: assigned,
    totalCells,
    valid: errors === 0 && totalCells > 0 && assigned === totalCells,
  };
}

/** Total minutes of rotation time in a schedule. */
export function rotationMinutes(blocks: TimeBlock[]): number {
  return blocks.filter((b) => b.kind === 'rotation' && isValidTime(b.start) && isValidTime(b.end)).reduce((n, b) => n + Math.max(0, durationMinutes(b)), 0);
}
