// Steps 1–5 of the schedule builder: setup, timeline, groups & stations,
// teachers, and rules. Step 6 (the grid) lives in GridEditor.tsx.
import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowRight, Plus, Trash2, Users, Wand2 } from 'lucide-react';
import { newId } from '../../lib/db';
import { saveStaff } from '../../lib/repo';
import { describeRule, timelineMinutes, type Analysis, type TimelineParams } from '../../lib/scheduler';
import { rebuildTimeline } from '../../lib/templates';
import { DAY_SHORT, durationMinutes, isValidTime, toMinutes, fromMinutes, addMinutes } from '../../lib/time';
import { stationTypeLabel } from '../../lib/defaults';
import { useSettings, useUi } from '../../app/context';
import { Badge, Button, Card, Checkbox, Field, IconButton, Input, Notice, Segmented, Select, Textarea, cx, useFieldId } from '../../components/ui';
import { ColorDot, DayPicker, StationTypeBadge } from '../../components/domain';
import { SCHOOL_DAYS, WEEKDAYS, type BlockKind, type Group, type RuleStrength, type RuleType, type Schedule, type ScheduleRule, type Staff, type Station, type Student, type TimeBlock, type Weekday } from '../../lib/types';
import type { Updater } from './ScheduleBuilder';

export interface EngineData {
  students: Student[];
  groups: Group[];
  stations: Station[];
  staff: Staff[];
}

const sortBlocks = (b: TimeBlock[]) => [...b].sort((x, y) => toMinutes(x.start) - toMinutes(y.start) || toMinutes(x.end) - toMinutes(y.end));

/** Keep only assignments whose rotation block still exists. */
export function pruneAssignments(s: Schedule, blocks: TimeBlock[]) {
  const ids = new Set(blocks.filter((b) => b.kind === 'rotation').map((b) => b.id));
  const keep = (a: { blockId: string }) => ids.has(a.blockId);
  return { assignments: s.assignments.filter(keep), generated: s.generated ? s.generated.filter(keep) : s.generated };
}

function StepFooter({ next, label = 'Continue', children }: { next: () => void; label?: string; children?: ReactNode }) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
      {children}
      <Button variant="primary" iconRight={ArrowRight} onClick={next}>
        {label}
      </Button>
    </div>
  );
}

// ------------------------------------------------------------------ Timeline bar

const KIND_STYLE: Record<BlockKind, string> = {
  rotation: 'bg-blue text-white',
  transition: 'bg-surface-3 text-soft',
  break: 'bg-amber-soft text-amber-ink',
  lunch: 'bg-sage-soft text-sage-ink',
  unavailable: 'bg-danger-soft text-danger-ink',
};
export const KIND_LABEL: Record<BlockKind, string> = { rotation: 'Rotation', transition: 'Transition', break: 'Break', lunch: 'Lunch', unavailable: 'Unavailable' };

/** Proportional visual timeline of a schedule's blocks. */
export function TimelineBar({ schedule }: { schedule: Pick<Schedule, 'blocks' | 'startTime' | 'endTime'> }) {
  const { time } = useSettings();
  const blocks = sortBlocks(schedule.blocks);
  const valid = isValidTime(schedule.startTime) && isValidTime(schedule.endTime);
  const starts = blocks.map((b) => toMinutes(b.start));
  const ends = blocks.map((b) => toMinutes(b.end));
  const from = Math.min(valid ? toMinutes(schedule.startTime) : Infinity, ...starts);
  const to = Math.max(valid ? toMinutes(schedule.endTime) : -Infinity, ...ends);
  if (!blocks.length || !Number.isFinite(from) || to <= from) return <p className="text-[13px] text-muted">No time blocks yet.</p>;
  const span = to - from;
  const winStart = valid ? ((toMinutes(schedule.startTime) - from) / span) * 100 : 0;
  const winEnd = valid ? ((toMinutes(schedule.endTime) - from) / span) * 100 : 100;
  return (
    <div>
      <div className="relative h-12 overflow-hidden rounded-md border border-line bg-surface-2" role="img" aria-label={`Timeline from ${time(fromMinutes(from))} to ${time(fromMinutes(to))} with ${blocks.length} blocks`}>
        {valid && (winStart > 0 || winEnd < 100) && (
          <>
            {winStart > 0 && <div className="absolute inset-y-0 left-0 bg-danger/15" style={{ width: `${winStart}%` }} />}
            {winEnd < 100 && <div className="absolute inset-y-0 right-0 bg-danger/15" style={{ left: `${winEnd}%` }} />}
          </>
        )}
        {blocks.map((b) => {
          const left = ((toMinutes(b.start) - from) / span) * 100;
          const width = (Math.max(0, toMinutes(b.end) - toMinutes(b.start)) / span) * 100;
          return (
            <div
              key={b.id}
              className={cx('absolute inset-y-1 flex items-center justify-center overflow-hidden rounded-[4px] border border-surface px-1 text-[11px] font-medium whitespace-nowrap', KIND_STYLE[b.kind])}
              style={{ left: `${left}%`, width: `${width}%` }}
              title={`${b.label || KIND_LABEL[b.kind]}: ${time(b.start)}–${time(b.end)}`}
            >
              {width > 7 ? b.label || KIND_LABEL[b.kind] : ''}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11.5px] text-muted">
        <span>{time(fromMinutes(from))}</span>
        <span>{time(fromMinutes(to))}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Step 1

export function SetupStep({ schedule, update, next }: { schedule: Schedule; update: Updater; next: () => void }) {
  const ids = { name: useFieldId(), desc: useFieldId(), start: useFieldId(), end: useFieldId() };
  const badWindow = isValidTime(schedule.startTime) && isValidTime(schedule.endTime) && toMinutes(schedule.endTime) <= toMinutes(schedule.startTime);
  return (
    <Card title="Schedule details" description="Changes save automatically.">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Schedule name" htmlFor={ids.name} required error={!schedule.name.trim() ? 'Give the schedule a name.' : null}>
          <Input id={ids.name} value={schedule.name} onChange={(e) => update({ name: e.target.value })} maxLength={80} />
        </Field>
        <div>
          <span className="label">Days used</span>
          <DayPicker label="Days used" value={schedule.days} onChange={(days) => update({ days: WEEKDAYS.filter((d) => days.includes(d)) })} days={WEEKDAYS} labels={DAY_SHORT} />
          <p className="mt-1 text-[12.5px] text-muted">The Weekly Planner uses these days unless you plan a week differently.</p>
        </div>
        <Field label="Start time" htmlFor={ids.start} hint="When the rotation block begins.">
          <Input id={ids.start} type="time" value={schedule.startTime} onChange={(e) => isValidTime(e.target.value) && update({ startTime: e.target.value })} />
        </Field>
        <Field label="End time" htmlFor={ids.end} error={badWindow ? 'End time must be after the start time.' : null} hint="The latest time rotations may run.">
          <Input id={ids.end} type="time" value={schedule.endTime} onChange={(e) => isValidTime(e.target.value) && update({ endTime: e.target.value })} />
        </Field>
        <Field label="Description (optional)" htmlFor={ids.desc} className="md:col-span-2">
          <Textarea id={ids.desc} value={schedule.description ?? ''} onChange={(e) => update({ description: e.target.value })} rows={2} maxLength={500} />
        </Field>
      </div>
      <StepFooter next={next} label="Next: timeline" />
    </Card>
  );
}

// ------------------------------------------------------------------ Step 2

function paramsFromBlocks(s: Schedule, defaults: { rotation: number; transition: number }): TimelineParams {
  const sorted = sortBlocks(s.blocks);
  const rotations = sorted.filter((b) => b.kind === 'rotation');
  const transition = sorted.find((b) => b.kind === 'transition');
  const breaks: NonNullable<TimelineParams['breaks']> = [];
  let count = 0;
  for (const b of sorted) {
    if (b.kind === 'rotation') count++;
    else if (b.kind !== 'transition' && count > 0) breaks.push({ afterRotation: count, minutes: durationMinutes(b), kind: b.kind, label: b.label });
  }
  return {
    startTime: rotations[0]?.start ?? s.startTime,
    rotationCount: rotations.length || 4,
    rotationMinutes: rotations[0] ? durationMinutes(rotations[0]) : defaults.rotation,
    transitionMinutes: transition ? durationMinutes(transition) : rotations.length ? 0 : defaults.transition,
    breaks,
  };
}

export function TimelineStep({ schedule, update, analysis, next }: { schedule: Schedule; update: Updater; analysis: Analysis; next: () => void }) {
  const { settings, time } = useSettings();
  const { confirm, toast } = useUi();
  const [p, setP] = useState<TimelineParams>(() => paramsFromBlocks(schedule, { rotation: settings.defaultRotationMinutes, transition: settings.defaultTransitionMinutes }));
  const ids = { start: useFieldId(), count: useFieldId(), mins: useFieldId(), trans: useFieldId() };
  const needed = timelineMinutes(p);
  const windowMinutes = isValidTime(schedule.endTime) && isValidTime(p.startTime) ? toMinutes(schedule.endTime) - toMinutes(p.startTime) : 0;
  const tooLong = needed > windowMinutes;
  const timelineIssues = analysis.conflicts.filter((c) => c.code === 'timeline' || c.code === 'no-rotations');
  const sorted = sortBlocks(schedule.blocks);
  const lastEnd = sorted.length ? sorted[sorted.length - 1].end : schedule.startTime;
  const pastEnd = sorted.length > 0 && isValidTime(schedule.endTime) && toMinutes(lastEnd) > toMinutes(schedule.endTime);

  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

  const apply = async (extend: boolean) => {
    const { blocks, endTime, dropped } = rebuildTimeline(schedule, p, newId);
    if (dropped > 0) {
      const ok = await confirm({
        title: 'Remove rotations?',
        message: `The new timeline has fewer rotations. Assignments in the last ${dropped === 1 ? 'rotation' : `${dropped} rotations`} will be removed.`,
        confirmLabel: 'Apply timeline',
        tone: 'danger',
      });
      if (!ok) return;
    }
    update((s) => ({ blocks, startTime: p.startTime, endTime: extend ? endTime : s.endTime, ...pruneAssignments(s, blocks) }));
    toast('Timeline updated.');
  };

  const setBlock = (id: string, patch: Partial<TimeBlock>) => update((s) => {
    const blocks = s.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b));
    return { blocks, ...pruneAssignments(s, blocks) };
  });
  const removeBlock = async (b: TimeBlock) => {
    if (b.kind === 'rotation' && schedule.assignments.some((a) => a.blockId === b.id && a.stationId)) {
      const ok = await confirm({ title: 'Delete rotation?', message: `Station assignments in ${b.label || 'this rotation'} will be removed.`, confirmLabel: 'Delete', tone: 'danger' });
      if (!ok) return;
    }
    update((s) => {
      const blocks = s.blocks.filter((x) => x.id !== b.id);
      return { blocks, ...pruneAssignments(s, blocks) };
    });
  };
  const addBlock = (kind: BlockKind) => {
    const mins = kind === 'rotation' ? settings.defaultRotationMinutes : kind === 'transition' ? Math.max(1, settings.defaultTransitionMinutes) : 15;
    const n = schedule.blocks.filter((b) => b.kind === 'rotation').length + 1;
    update((s) => ({ blocks: [...s.blocks, { id: newId(), kind, start: lastEnd, end: addMinutes(lastEnd, mins), label: kind === 'rotation' ? `Rotation ${n}` : KIND_LABEL[kind] }] }));
  };

  const setBreak = (i: number, patch: Partial<NonNullable<TimelineParams['breaks']>[number]>) => setP({ ...p, breaks: (p.breaks ?? []).map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  return (
    <div className="space-y-5">
      <Card title="Timeline" description="Rotations are when groups are at stations. Transitions, breaks, lunch and unavailable blocks are times when no group is scheduled.">
        <TimelineBar schedule={schedule} />
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
          {(Object.keys(KIND_STYLE) as BlockKind[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={cx('h-3 w-3 rounded-sm border border-line', KIND_STYLE[k])} aria-hidden /> {KIND_LABEL[k]}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-danger/15" aria-hidden /> Outside the schedule window
          </span>
        </div>
        {timelineIssues.map((c) => (
          <div key={c.key} className="mt-3">
            <Notice tone="red" icon={AlertTriangle} title={c.title}>
              {c.message}
              {c.suggestion && <span className="block">{c.suggestion}</span>}
            </Notice>
          </div>
        ))}
        {pastEnd && (
          <div className="mt-3">
            <Notice tone="amber" icon={AlertTriangle} action={<Button size="sm" onClick={() => update({ endTime: lastEnd })}>Extend end time to {time(lastEnd)}</Button>}>
              The timeline runs past the schedule's end time ({time(schedule.endTime)}).
            </Notice>
          </div>
        )}
      </Card>

      <Card title="Build the timeline" description="Generate evenly spaced rotations. Assignments are kept for rotations that still exist.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="First rotation starts" htmlFor={ids.start}>
            <Input id={ids.start} type="time" value={p.startTime} onChange={(e) => isValidTime(e.target.value) && setP({ ...p, startTime: e.target.value })} />
          </Field>
          <Field label="Number of rotations" htmlFor={ids.count}>
            <Input id={ids.count} type="number" min={1} max={12} value={p.rotationCount} onChange={(e) => setP({ ...p, rotationCount: num(e.target.value, 1, 12) })} />
          </Field>
          <Field label="Minutes per rotation" htmlFor={ids.mins}>
            <Input id={ids.mins} type="number" min={1} max={240} value={p.rotationMinutes} onChange={(e) => setP({ ...p, rotationMinutes: num(e.target.value, 1, 240) })} />
          </Field>
          <Field label="Transition minutes" htmlFor={ids.trans} hint="Between rotations. 0 for none.">
            <Input id={ids.trans} type="number" min={0} max={60} value={p.transitionMinutes} onChange={(e) => setP({ ...p, transitionMinutes: num(e.target.value, 0, 60) })} />
          </Field>
        </div>
        <div className="mt-4">
          <p className="label">Breaks, lunch and unavailable times</p>
          {(p.breaks ?? []).length === 0 && <p className="text-[13px] text-muted">None. Add one to place it after a rotation.</p>}
          <ul className="space-y-2">
            {(p.breaks ?? []).map((b, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                <Select aria-label="Block type" className="w-36" value={b.kind} onChange={(e) => setBreak(i, { kind: e.target.value as 'break', label: KIND_LABEL[e.target.value as BlockKind] })}>
                  <option value="break">Break</option>
                  <option value="lunch">Lunch</option>
                  <option value="unavailable">Unavailable</option>
                </Select>
                <span>of</span>
                <Input aria-label="Minutes" type="number" min={1} max={120} className="w-20" value={b.minutes} onChange={(e) => setBreak(i, { minutes: num(e.target.value, 1, 120) })} />
                <span>minutes after rotation</span>
                <Select aria-label="After rotation" className="w-20" value={b.afterRotation} onChange={(e) => setBreak(i, { afterRotation: Number(e.target.value) })}>
                  {Array.from({ length: p.rotationCount }, (_, k) => (
                    <option key={k} value={k + 1}>
                      {k + 1}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Label" className="w-40" value={b.label ?? ''} onChange={(e) => setBreak(i, { label: e.target.value })} placeholder="Label" />
                <IconButton icon={Trash2} label="Remove break" onClick={() => setP({ ...p, breaks: (p.breaks ?? []).filter((_, j) => j !== i) })} />
              </li>
            ))}
          </ul>
          <Button size="sm" icon={Plus} className="mt-2" onClick={() => setP({ ...p, breaks: [...(p.breaks ?? []), { afterRotation: Math.min(2, p.rotationCount), minutes: 15, kind: 'break', label: 'Break' }] })}>
            Add break
          </Button>
        </div>
        <div className="mt-4 rounded-md border border-line bg-surface-2 px-4 py-3 text-[13px]">
          This timeline needs <strong>{needed} minutes</strong>, ending at <strong>{time(addMinutes(p.startTime, needed))}</strong>.{' '}
          {tooLong ? (
            <span className="text-danger-ink">
              That is {needed - Math.max(0, windowMinutes)} minutes more than the schedule window allows (ends {time(schedule.endTime)}).
            </span>
          ) : (
            <span className="text-muted">It fits before the end time ({time(schedule.endTime)}).</span>
          )}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {tooLong ? (
            <>
              <Button onClick={() => apply(false)}>Apply anyway</Button>
              <Button variant="primary" icon={Wand2} onClick={() => apply(true)}>
                Apply and extend end time
              </Button>
            </>
          ) : (
            <Button variant="primary" icon={Wand2} onClick={() => apply(false)}>
              Apply timeline
            </Button>
          )}
        </div>
      </Card>

      <Card title="Edit blocks" description="Adjust individual blocks for uneven rotation lengths or a mid-block interruption." bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-[12px] font-semibold text-muted uppercase">
              <tr>
                <th className="px-4 py-2">Type</th>
                <th className="px-3 py-2">Label</th>
                <th className="px-3 py-2">Start</th>
                <th className="px-3 py-2">End</th>
                <th className="px-3 py-2">Minutes</th>
                <th className="px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((b) => {
                const bad = toMinutes(b.end) <= toMinutes(b.start);
                return (
                  <tr key={b.id} className="border-t border-line">
                    <td className="px-4 py-2">
                      <Select aria-label="Block type" className="w-36" value={b.kind} onChange={(e) => setBlock(b.id, { kind: e.target.value as BlockKind })}>
                        {(Object.keys(KIND_LABEL) as BlockKind[]).map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABEL[k]}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-3 py-2">
                      <Input aria-label="Block label" className="min-w-32" value={b.label ?? ''} onChange={(e) => setBlock(b.id, { label: e.target.value })} />
                    </td>
                    <td className="px-3 py-2">
                      <Input aria-label="Block start" type="time" value={b.start} onChange={(e) => isValidTime(e.target.value) && setBlock(b.id, { start: e.target.value })} />
                    </td>
                    <td className="px-3 py-2">
                      <Input aria-label="Block end" type="time" value={b.end} onChange={(e) => isValidTime(e.target.value) && setBlock(b.id, { end: e.target.value })} className={bad ? 'border-danger' : undefined} />
                    </td>
                    <td className={cx('px-3 py-2 tabular-nums', bad ? 'text-danger-ink' : 'text-muted')}>{bad ? 'Invalid' : durationMinutes(b)}</td>
                    <td className="px-3 py-2 text-right">
                      <IconButton icon={Trash2} label={`Delete ${b.label || KIND_LABEL[b.kind]}`} onClick={() => removeBlock(b)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
          <Button size="sm" icon={Plus} onClick={() => addBlock('rotation')}>
            Rotation
          </Button>
          <Button size="sm" icon={Plus} onClick={() => addBlock('transition')}>
            Transition
          </Button>
          <Button size="sm" icon={Plus} onClick={() => addBlock('break')}>
            Break
          </Button>
          <Button size="sm" icon={Plus} onClick={() => addBlock('lunch')}>
            Lunch
          </Button>
          <Button size="sm" icon={Plus} onClick={() => addBlock('unavailable')}>
            Unavailable
          </Button>
        </div>
      </Card>
      <StepFooter next={next} label="Next: groups & stations" />
    </div>
  );
}

// ------------------------------------------------------------------ Step 3

export function GroupsStationsStep({ schedule, update, data, next }: { schedule: Schedule; update: Updater; data: EngineData; next: () => void }) {
  const { range } = useSettings();
  const activeIds = useMemo(() => new Set(data.students.filter((s) => s.status === 'active').map((s) => s.id)), [data.students]);
  const size = (g: Group) => g.studentIds.filter((id) => activeIds.has(id)).length;
  const toggle = (key: 'groupIds' | 'stationIds', id: string, on: boolean) => update((s) => ({ [key]: on ? [...s[key], id] : s[key].filter((x) => x !== id) }));
  const chosenGroups = data.groups.filter((g) => schedule.groupIds.includes(g.id));
  const chosenStations = data.stations.filter((s) => schedule.stationIds.includes(s.id) && s.active);
  const students = chosenGroups.reduce((n, g) => n + size(g), 0);
  const seats = chosenStations.reduce((n, s) => n + s.capacity, 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          title="Groups"
          description="Groups that rotate in this schedule."
          actions={
            data.groups.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => update({ groupIds: schedule.groupIds.length === data.groups.length ? [] : data.groups.map((g) => g.id) })}>
                {schedule.groupIds.length === data.groups.length ? 'Clear all' : 'Select all'}
              </Button>
            )
          }
        >
          {data.groups.length === 0 ? (
            <p className="text-[13px] text-muted">
              No groups yet.{' '}
              <a href="#/groups?new=1" className="font-medium text-blue-ink hover:underline">
                Create a group
              </a>
              .
            </p>
          ) : (
            <ul className="space-y-2.5">
              {data.groups.map((g) => (
                <li key={g.id}>
                  <Checkbox
                    checked={schedule.groupIds.includes(g.id)}
                    onChange={(v) => toggle('groupIds', g.id, v)}
                    label={
                      <span className="inline-flex items-center gap-2">
                        <ColorDot color={g.color} /> {g.name}
                      </span>
                    }
                    description={`${size(g)} active student${size(g) === 1 ? '' : 's'}${g.subject ? ` · ${g.subject}` : ''}${g.targetSkill ? ` · ${g.targetSkill}` : ''}`}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Stations"
          description="Stations groups can use. Inactive stations are not offered."
          actions={
            data.stations.some((s) => s.active) && (
              <Button size="sm" variant="ghost" onClick={() => update({ stationIds: chosenStations.length === data.stations.filter((s) => s.active).length ? [] : data.stations.filter((s) => s.active).map((s) => s.id) })}>
                {chosenStations.length === data.stations.filter((s) => s.active).length ? 'Clear all' : 'Select all'}
              </Button>
            )
          }
        >
          {data.stations.length === 0 ? (
            <p className="text-[13px] text-muted">
              No stations yet.{' '}
              <a href="#/stations?new=1" className="font-medium text-blue-ink hover:underline">
                Create a station
              </a>
              .
            </p>
          ) : (
            <ul className="space-y-2.5">
              {data.stations.map((st) => {
                const limits = [
                  st.availableDays.length ? `${st.availableDays.map((d) => DAY_SHORT[d]).join(', ')} only` : '',
                  st.availableTimes.length ? st.availableTimes.map((t) => range(t)).join(', ') : '',
                  st.allowSharing ? 'groups may share' : '',
                ].filter(Boolean);
                return (
                  <li key={st.id}>
                    <Checkbox
                      checked={schedule.stationIds.includes(st.id)}
                      disabled={!st.active && !schedule.stationIds.includes(st.id)}
                      onChange={(v) => toggle('stationIds', st.id, v)}
                      label={
                        <span className="inline-flex flex-wrap items-center gap-2">
                          {st.name} <StationTypeBadge station={st} /> {!st.active && <Badge>Inactive</Badge>}
                        </span>
                      }
                      description={`${stationTypeLabel(st.type)} · up to ${st.capacity} students${limits.length ? ` · ${limits.join(' · ')}` : ''}`}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
          <span className="inline-flex items-center gap-1.5">
            <Users size={15} aria-hidden className="text-muted" /> <strong>{chosenGroups.length}</strong> groups, <strong>{students}</strong> students
          </span>
          <span>
            <strong>{chosenStations.length}</strong> active stations, <strong>{seats}</strong> seats per rotation
          </span>
          {chosenGroups.length > chosenStations.length && chosenStations.length > 0 && !chosenStations.some((s) => s.allowSharing) && (
            <span className="text-danger-ink">More groups than stations, and no station allows sharing: every group cannot be placed in every rotation.</span>
          )}
          {students > seats && seats > 0 && <span className="text-danger-ink">More students than seats: some groups cannot fit at once.</span>}
        </div>
      </Card>
      <StepFooter next={next} label="Next: teachers" />
    </div>
  );
}

// ------------------------------------------------------------------ Step 4

export function TeachersStep({ schedule, update, data, next }: { schedule: Schedule; update: Updater; data: EngineData; next: () => void }) {
  const { range } = useSettings();
  const { toast } = useUi();
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const nameId = useFieldId();
  const roleId = useFieldId();
  const included = new Map(schedule.staff.map((a) => [a.staffId, a]));
  const teacherLed = data.stations.filter((s) => schedule.stationIds.includes(s.id) && s.active && s.teacherLed);

  const setUnavailable = (staffId: string, unavailable: { start: string; end: string }[]) =>
    update((s) => ({ staff: s.staff.map((a) => (a.staffId === staffId ? { ...a, unavailable } : a)) }));
  const include = (staffId: string, on: boolean) =>
    update((s) => ({ staff: on ? [...s.staff.filter((a) => a.staffId !== staffId), { staffId, unavailable: [] }] : s.staff.filter((a) => a.staffId !== staffId) }));

  const add = async () => {
    if (!name.trim()) return;
    const rec = await saveStaff(name, role);
    include(rec.id, true);
    setName('');
    setRole('');
    toast(`${rec.name} added.`);
  };

  return (
    <div className="space-y-5">
      <Card title="Teachers and adults" description="Each teacher-led station needs its own adult during a rotation. One adult cannot lead two stations at once.">
        <div className="mb-4 text-[13px] text-muted">
          {teacherLed.length === 0 ? (
            'No teacher-led stations are selected, so adults are optional for this schedule.'
          ) : (
            <>
              Teacher-led stations in this schedule: <span className="text-ink">{teacherLed.map((s) => s.name + (s.staffId ? ` (${data.staff.find((x) => x.id === s.staffId)?.name ?? 'assigned adult'} only)` : '')).join(', ')}</span>.
            </>
          )}
        </div>
        {data.staff.length === 0 && <p className="text-[13px] text-muted">No adults yet. Add one below.</p>}
        <ul className="divide-y divide-line">
          {data.staff.map((st) => {
            const a = included.get(st.id);
            return (
              <li key={st.id} className="py-3">
                <Checkbox checked={!!a} onChange={(v) => include(st.id, v)} label={st.name} description={st.role || 'Available to lead teacher-led stations in this schedule'} />
                {a && (
                  <div className="mt-2 ml-6.5 space-y-2">
                    {a.unavailable.map((u, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="text-muted">Not available</span>
                        <Input aria-label="Unavailable from" type="time" className="w-32" value={u.start} onChange={(e) => isValidTime(e.target.value) && setUnavailable(st.id, a.unavailable.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                        <span>to</span>
                        <Input aria-label="Unavailable until" type="time" className="w-32" value={u.end} onChange={(e) => isValidTime(e.target.value) && setUnavailable(st.id, a.unavailable.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                        {toMinutes(u.end) <= toMinutes(u.start) && <span className="text-danger-ink">End must be after start</span>}
                        <IconButton icon={Trash2} label="Remove unavailable time" onClick={() => setUnavailable(st.id, a.unavailable.filter((_, j) => j !== i))} />
                      </div>
                    ))}
                    <Button size="sm" variant="ghost" icon={Plus} onClick={() => setUnavailable(st.id, [...a.unavailable, { start: schedule.startTime, end: addMinutes(schedule.startTime, 30) }])}>
                      Add unavailable time
                    </Button>
                    {a.unavailable.length > 0 && <p className="text-[12px] text-muted">Unavailable: {a.unavailable.map((u) => range(u)).join(', ')}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <form
          className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Field label="Add an adult" htmlFor={nameId}>
            <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" maxLength={60} />
          </Field>
          <Field label="Role (optional)" htmlFor={roleId}>
            <Input id={roleId} value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Interventionist" maxLength={60} />
          </Field>
          <Button type="submit" icon={Plus} disabled={!name.trim()}>
            Add
          </Button>
        </form>
      </Card>
      <StepFooter next={next} label="Next: rules" />
    </div>
  );
}

// ------------------------------------------------------------------ Step 5

const RULE_TYPES: { value: RuleType; label: string }[] = [
  { value: 'require-teacher-led', label: 'Must receive a teacher-led session' },
  { value: 'require-station', label: 'Must visit a station' },
  { value: 'avoid-station', label: 'Must not use a station' },
  { value: 'separate-groups', label: 'Two groups never share a station' },
  { value: 'station-days', label: 'Station used only on certain days' },
];

export function RulesStep({ schedule, update, data, next }: { schedule: Schedule; update: Updater; data: EngineData; next: () => void }) {
  const groups = data.groups.filter((g) => schedule.groupIds.includes(g.id));
  const stations = data.stations.filter((s) => schedule.stationIds.includes(s.id));
  const groupName = (id: string) => data.groups.find((g) => g.id === id)?.name ?? 'Deleted group';
  const stationName = (id: string) => data.stations.find((s) => s.id === id)?.name ?? 'Deleted station';
  const [draft, setDraft] = useState<Omit<ScheduleRule, 'id'>>({ type: 'require-teacher-led', strength: 'required', groupId: 'all' });
  const typeId = useFieldId();
  const needsStation = draft.type === 'require-station' || draft.type === 'avoid-station' || draft.type === 'station-days';
  const needsGroup = draft.type !== 'station-days';
  const error =
    needsStation && !draft.stationId
      ? 'Choose a station.'
      : draft.type === 'separate-groups' && (!draft.groupId || draft.groupId === 'all' || !draft.otherGroupId || draft.groupId === draft.otherGroupId)
        ? 'Choose two different groups.'
        : draft.type === 'station-days' && !(draft.days ?? []).length
          ? 'Choose at least one day.'
          : null;

  const addRule = () => {
    if (error) return;
    const r: ScheduleRule = { id: newId(), type: draft.type, strength: draft.strength };
    if (needsGroup) r.groupId = draft.groupId || 'all';
    if (draft.type === 'separate-groups') r.otherGroupId = draft.otherGroupId;
    if (needsStation) r.stationId = draft.stationId;
    if (draft.type === 'station-days') r.days = draft.days;
    update((s) => ({ rules: [...s.rules, r] }));
  };
  const setStrength = (id: string, strength: RuleStrength) => update((s) => ({ rules: s.rules.map((r) => (r.id === id ? { ...r, strength } : r)) }));

  return (
    <div className="space-y-5">
      <Card title="Priorities" description="How the scheduler chooses among valid schedules.">
        <div className="space-y-4">
          <div>
            <p className="label">Repeat visits to the same station</p>
            <Segmented
              label="Repeat policy"
              value={schedule.repeatPolicy}
              onChange={(v) => update({ repeatPolicy: v })}
              options={[
                { value: 'never', label: 'Never repeat' },
                { value: 'avoid', label: 'Avoid when possible' },
                { value: 'allow', label: 'Allow' },
              ]}
            />
            <p className="mt-1 text-[12.5px] text-muted">
              {schedule.repeatPolicy === 'never'
                ? 'A group never visits the same station twice in one day. With more rotations than usable stations this cannot be met.'
                : schedule.repeatPolicy === 'avoid'
                  ? 'Repeats are used only when needed to place every group.'
                  : 'Groups may return to a station, e.g. a teacher table twice.'}
            </p>
          </div>
          <Checkbox
            checked={schedule.usePreferredStations}
            onChange={(v) => update({ usePreferredStations: v })}
            label="Use each group's preferred station when possible"
            description="Set a preferred station on a group's page. This is a preference, never a requirement."
          />
        </div>
      </Card>

      <Card title="Rules" description="Required rules are never broken; if they cannot all be met you get a plain-language explanation. Preferred rules are met when possible.">
        {schedule.rules.length === 0 ? (
          <p className="text-[13px] text-muted">No rules yet. Without rules, the scheduler only enforces capacity, availability, staffing, sharing and repeats.</p>
        ) : (
          <ul className="divide-y divide-line">
            {schedule.rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-sm text-ink">{describeRule(r, groupName, stationName)}</span>
                <span className="flex items-center gap-2">
                  <Segmented
                    size="sm"
                    label="Rule strength"
                    value={r.strength}
                    onChange={(v) => setStrength(r.id, v)}
                    options={[
                      { value: 'required', label: 'Required' },
                      { value: 'preferred', label: 'Preferred' },
                    ]}
                  />
                  <IconButton icon={Trash2} label="Delete rule" onClick={() => update((s) => ({ rules: s.rules.filter((x) => x.id !== r.id) }))} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 rounded-md border border-line bg-surface-2 p-4">
          <p className="mb-3 text-[13px] font-semibold text-heading">Add a rule</p>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Rule" htmlFor={typeId}>
              <Select id={typeId} value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as RuleType, groupId: e.target.value === 'separate-groups' ? groups[0]?.id : 'all', otherGroupId: groups[1]?.id })}>
                {RULE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            {needsGroup && (
              <Field label={draft.type === 'separate-groups' ? 'Group' : 'Applies to'}>
                <Select aria-label="Group" value={draft.groupId ?? 'all'} onChange={(e) => setDraft({ ...draft, groupId: e.target.value })}>
                  {draft.type !== 'separate-groups' && <option value="all">Every group</option>}
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {draft.type === 'separate-groups' && (
              <Field label="Other group">
                <Select aria-label="Other group" value={draft.otherGroupId ?? ''} onChange={(e) => setDraft({ ...draft, otherGroupId: e.target.value })}>
                  <option value="">Choose…</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {needsStation && (
              <Field label="Station">
                <Select aria-label="Station" value={draft.stationId ?? ''} onChange={(e) => setDraft({ ...draft, stationId: e.target.value || undefined })}>
                  <option value="">Choose…</option>
                  {stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {draft.type === 'station-days' && (
              <div>
                <span className="label">Days</span>
                <DayPicker label="Station days" value={draft.days ?? []} onChange={(d: Weekday[]) => setDraft({ ...draft, days: WEEKDAYS.filter((x) => d.includes(x)) })} days={schedule.days.length ? schedule.days : SCHOOL_DAYS} labels={DAY_SHORT} />
              </div>
            )}
            <div>
              <span className="label">Strength</span>
              <Segmented
                label="New rule strength"
                value={draft.strength}
                onChange={(v) => setDraft({ ...draft, strength: v })}
                options={[
                  { value: 'required', label: 'Required' },
                  { value: 'preferred', label: 'Preferred' },
                ]}
              />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-end gap-3">
            {error && <span className="text-[12.5px] text-muted">{error}</span>}
            <Button icon={Plus} onClick={addRule} disabled={!!error}>
              Add rule
            </Button>
          </div>
        </div>
      </Card>
      <StepFooter next={next} label="Next: build the schedule" />
    </div>
  );
}

