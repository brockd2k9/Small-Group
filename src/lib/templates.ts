// Turning templates into schedules and schedules into templates.
import type { Schedule, ScheduleRule, ScheduleTemplate, Station, TemplateConfig, TimeBlock, Weekday } from './types';
import { buildTimeline, rotationSlots, type TimelineParams } from './scheduler';
import { toMinutes } from './time';

export interface ApplyOptions {
  name: string;
  days: Weekday[];
  groupIds: string[];
  /** Existing stations, matched to template stations by name (case-insensitive). */
  stations: Station[];
  staffIds: string[];
  makeId: () => string;
  now: string;
}

/**
 * Build a schedule from a template. Template stations are matched to the
 * user's stations by name; unmatched ones are returned so the caller can
 * create them (with the given ids) or leave them out.
 */
export function scheduleFromTemplate(t: ScheduleTemplate, o: ApplyOptions): { schedule: Schedule; missingStations: (TemplateConfig['stations'][number] & { id: string })[] } {
  const cfg = t.config;
  const byName = new Map(o.stations.map((s) => [s.name.trim().toLowerCase(), s]));
  const keyToId = new Map<string, string>();
  const missing: (TemplateConfig['stations'][number] & { id: string })[] = [];
  for (const ts of cfg.stations) {
    const match = byName.get(ts.name.trim().toLowerCase());
    if (match) keyToId.set(ts.key, match.id);
    else {
      const id = o.makeId();
      keyToId.set(ts.key, id);
      missing.push({ ...ts, id });
    }
  }
  const blocks: TimeBlock[] = cfg.blocks.map((b) => ({ ...b, id: o.makeId() }));
  const rules: ScheduleRule[] = cfg.rules.flatMap((r): ScheduleRule[] => {
    if (r.type === 'require-station' || r.type === 'avoid-station') {
      const sid = r.stationKey ? keyToId.get(r.stationKey) : undefined;
      return sid ? [{ id: o.makeId(), type: r.type, strength: r.strength, groupId: 'all', stationId: sid }] : [];
    }
    if (r.type === 'require-teacher-led') return [{ id: o.makeId(), type: r.type, strength: r.strength, groupId: 'all' }];
    return [];
  });
  const start = blocks.length ? blocks.map((b) => b.start).sort()[0] : cfg.startTime;
  const end = blocks.length ? blocks.map((b) => b.end).sort().slice(-1)[0] : cfg.startTime;
  const schedule: Schedule = {
    id: o.makeId(),
    name: o.name,
    description: t.builtIn ? `Started from the "${t.name}" sample configuration.` : `Started from the template "${t.name}".`,
    days: o.days,
    startTime: start,
    endTime: end,
    blocks,
    groupIds: o.groupIds,
    stationIds: cfg.stations.map((s) => keyToId.get(s.key)!),
    staff: o.staffIds.map((staffId) => ({ staffId, unavailable: [] })),
    rules,
    repeatPolicy: cfg.repeatPolicy,
    usePreferredStations: true,
    assignments: [],
    generated: null,
    templateId: t.id,
    createdAt: o.now,
    updatedAt: o.now,
  };
  return { schedule, missingStations: missing };
}

/** Save a schedule's structure (timeline, stations, generic rules) as a reusable template. */
export function templateFromSchedule(s: Schedule, stations: Station[]): TemplateConfig {
  const used = s.stationIds.map((id) => stations.find((x) => x.id === id)).filter((x): x is Station => !!x);
  return {
    startTime: s.startTime,
    blocks: [...s.blocks].sort((a, b) => toMinutes(a.start) - toMinutes(b.start)).map(({ kind, start, end, label }) => ({ kind, start, end, label })),
    groupCount: s.groupIds.length,
    stations: used.map((x) => ({ key: x.id, name: x.name, type: x.type, capacity: x.capacity, teacherLed: x.teacherLed, allowSharing: x.allowSharing, description: x.description })),
    rules: s.rules
      .filter((r) => r.groupId === 'all' && (r.type === 'require-teacher-led' || r.type === 'require-station' || r.type === 'avoid-station'))
      .map((r) => ({ type: r.type, strength: r.strength, stationKey: r.stationId })),
    repeatPolicy: s.repeatPolicy,
  };
}

/**
 * Regenerate a schedule's timeline while keeping assignments: rotation i of
 * the new timeline reuses the id of rotation i of the old one.
 */
export function rebuildTimeline(s: Schedule, params: TimelineParams, makeId: () => string): { blocks: TimeBlock[]; endTime: string; dropped: number } {
  const old = rotationSlots(s.blocks);
  let i = 0;
  const { blocks, endTime } = buildTimeline(params, makeId);
  const out = blocks.map((b) => (b.kind === 'rotation' && old[i] ? { ...b, id: old[i++].id } : b.kind === 'rotation' ? (i++, b) : b));
  const dropped = Math.max(0, old.length - params.rotationCount);
  return { blocks: out, endTime, dropped };
}
