// Live Rotations: start a session for a schedule, run the timer, and open the
// classroom display. Participation is recorded only when the teacher confirms
// it (Record participation); nothing is recorded automatically.
import { useMemo, useState } from 'react';
import { ClipboardCheck, Maximize2, MonitorPlay, Pause, Play, RotateCcw, SkipBack, SkipForward, Square, Volume2, VolumeX } from 'lucide-react';
import { useSchedules, useWeekPlans, useEngineData } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { setMeta, db } from '../../lib/db';
import { newLiveSession, type Phase } from '../../lib/live';
import { scheduleForDate } from '../../lib/plan';
import { analyzeSchedule, rotationSlots } from '../../lib/scheduler';
import { todayISO, isValidISODate } from '../../lib/dates';
import { formatCountdown } from '../../lib/time';
import { logActivity } from '../../lib/repo';
import { Badge, Button, Card, Checkbox, EmptyState, Field, Input, Notice, PageHeader, ProgressBar, Select, Spinner, cx, useFieldId } from '../../components/ui';
import { ColorDot } from '../../components/domain';
import type { Schedule } from '../../lib/types';
import { useLiveSounds, useLiveTimer } from './useLiveTimer';

export function LivePage({ query }: { query: URLSearchParams }) {
  const t = useLiveTimer();
  useLiveSounds(t.view, t.live?.status);
  if (t.loading) return <Spinner />;
  const active = t.live && t.live.status !== 'ended' && t.schedule;
  return (
    <div>
      <PageHeader title="Live Rotations" description="Run today's rotations with a timer and a classroom display. The timer keeps correct time if you switch tabs or close and reopen the app." />
      {active ? <Running t={t} /> : <StartPanel query={query} ended={t.live?.status === 'ended' ? t.live : null} endedSchedule={t.schedule ?? null} />}
    </div>
  );
}

// ------------------------------------------------------------------ Start

function StartPanel({ query, ended, endedSchedule }: { query: URLSearchParams; ended: { date: string; scheduleId: string } | null; endedSchedule: Schedule | null }) {
  const schedules = useSchedules();
  const plans = useWeekPlans();
  const data = useEngineData();
  const { settings, fmt } = useSettings();
  const { toast } = useUi();
  const [date, setDate] = useState(todayISO());
  const planned = schedules && plans ? scheduleForDate(plans, schedules, date).schedule : null;
  const [picked, setPicked] = useState<string | null>(query.get('schedule'));
  const [auto, setAuto] = useState(settings.timer.autoAdvance);
  const ids = { date: useFieldId(), sched: useFieldId() };
  const scheduleId = picked ?? planned?.id ?? '';
  const schedule = schedules?.find((s) => s.id === scheduleId);
  const analysis = useMemo(() => (schedule && data ? analyzeSchedule({ schedule, ...data, timeFormat: settings.timeFormat }) : null), [schedule, data, settings.timeFormat]);

  if (!schedules || !plans || !data) return <Spinner />;
  if (!schedules.length)
    return (
      <EmptyState icon={MonitorPlay} title="No schedules to run" action={<Button variant="primary" onClick={() => navigate('/builder/new')}>New schedule</Button>}>
        Build a rotation schedule first.
      </EmptyState>
    );

  const start = async () => {
    if (!schedule) return;
    await setMeta('live', newLiveSession(schedule.id, date, auto));
    await logActivity(`Started live rotations for ${schedule.name}`, '#/live');
    toast('Session ready. Press Start when the class begins.');
  };

  return (
    <div className="space-y-5">
      {ended && endedSchedule && (
        <Notice
          tone="sage"
          icon={ClipboardCheck}
          title="Last session ended"
          action={
            <Button size="sm" variant="primary" onClick={() => navigate(`/history/record?date=${ended.date}&schedule=${ended.scheduleId}`)}>
              Record participation
            </Button>
          }
        >
          {endedSchedule.name} on {fmt(ended.date)}. Record who completed each rotation; nothing is recorded until you confirm it.
        </Notice>
      )}
      <Card title="Start a session">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Date" htmlFor={ids.date}>
            <Input id={ids.date} type="date" value={date} onChange={(e) => isValidISODate(e.target.value) && setDate(e.target.value)} />
          </Field>
          <Field label="Schedule" htmlFor={ids.sched} hint={planned ? `Planned for this date: ${planned.name}` : 'Nothing is planned for this date in the Weekly Planner.'}>
            <Select id={ids.sched} value={scheduleId} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose a schedule…</option>
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="pt-6">
            <Checkbox checked={auto} onChange={setAuto} label="Advance automatically" description="Move to the next rotation or transition when time runs out." />
          </div>
        </div>
        {schedule && analysis && (
          <div className="mt-4 space-y-3">
            {!analysis.valid && (
              <Notice tone="amber" title="This schedule has conflicts or empty cells">
                You can still run it, but check it in the Schedule Builder first.{' '}
                <a className="font-medium underline" href={`#/builder/${schedule.id}?step=grid`}>
                  Open schedule
                </a>
              </Notice>
            )}
            <p className="text-[13px] text-muted">
              {rotationSlots(schedule.blocks).length} rotations · {schedule.groupIds.length} groups
            </p>
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <Button variant="primary" icon={Play} onClick={start} disabled={!schedule || !rotationSlots(schedule.blocks).length}>
            Set up session
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Running

export function useCurrentAssignments(schedule: Schedule | null | undefined, phase: Phase | undefined) {
  const data = useEngineData();
  return useMemo(() => {
    if (!schedule || !data) return { rows: [], next: [] };
    const make = (slotId: string | undefined) =>
      !slotId
        ? []
        : schedule.groupIds
            .map((gid) => data.groups.find((g) => g.id === gid))
            .filter((g) => !!g)
            .map((g) => {
              const a = schedule.assignments.find((x) => x.groupId === g.id && x.blockId === slotId);
              const st = a?.stationId ? data.stations.find((s) => s.id === a.stationId) : undefined;
              const students = data.students.filter((s) => s.status === 'active' && g.studentIds.includes(s.id));
              return { group: g, station: st, activity: a?.activity, students };
            });
    const slots = rotationSlots(schedule.blocks);
    const curSlot = phase?.slot ?? phase?.nextSlot;
    const idx = curSlot ? slots.findIndex((s) => s.id === curSlot.id) : -1;
    const nextSlot = phase?.kind === 'rotation' ? slots[idx + 1] : phase?.nextSlot;
    return { rows: phase?.kind === 'rotation' ? make(phase.slot?.id) : [], next: make(nextSlot?.id), nextSlot };
  }, [schedule, data, phase]);
}

function Running({ t }: { t: ReturnType<typeof useLiveTimer> }) {
  const { settings, update, range, time } = useSettings();
  const { confirm } = useUi();
  const live = t.live!;
  const schedule = t.schedule!;
  const view = t.view;
  const phase = view?.phase;
  const { rows, next, nextSlot } = useCurrentAssignments(schedule, phase);
  const warn = view && live.status === 'running' && view.remaining <= settings.timer.warningSeconds && view.remaining > 0;
  const over = view && view.remaining <= 0;

  const end = async () => {
    if (!(await confirm({ title: 'End this session?', message: 'The timer stops. You can then record participation for this date.', confirmLabel: 'End session' }))) return;
    await t.act('end');
    navigate(`/history/record?date=${live.date}&schedule=${schedule.id}`);
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[13px] text-muted">
                {schedule.name} · {live.date === todayISO() ? 'Today' : live.date}
              </p>
              <h2 className="mt-1 text-2xl font-semibold text-heading">{phase?.label ?? 'No rotations'}</h2>
              {phase?.slot && <p className="text-sm text-muted">{range(phase.slot)}</p>}
              {phase && phase.kind !== 'rotation' && nextSlot && <p className="text-sm text-muted">Next: {nextSlot.label} at {time(nextSlot.start)}</p>}
            </div>
            <div className="text-right">
              <p className={cx('font-mono text-5xl font-semibold tabular-nums', over ? 'text-danger-ink' : warn ? 'text-amber-ink' : 'text-heading')} aria-live="off">
                {view ? (over ? `+${formatCountdown(-view.remaining)}` : formatCountdown(view.remaining)) : '--:--'}
              </p>
              <p className="mt-1 text-[13px] text-muted">
                {live.status === 'ready' ? 'Ready to start' : live.status === 'paused' ? 'Paused' : over ? 'Time is up' : phase?.kind === 'rotation' ? 'Remaining in rotation' : 'Remaining in transition'}
              </p>
            </div>
          </div>
          {view && phase && (
            <div className="mt-4">
              <ProgressBar value={Math.min(100, (view.elapsed / phase.seconds) * 100)} tone={over ? 'amber' : 'blue'} label={`${phase.label} progress`} />
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {live.status === 'ready' && (
              <Button variant="primary" icon={Play} onClick={() => t.act('start')}>
                Start
              </Button>
            )}
            {live.status === 'running' && (
              <Button variant="primary" icon={Pause} onClick={() => t.act('pause')}>
                Pause
              </Button>
            )}
            {live.status === 'paused' && (
              <Button variant="primary" icon={Play} onClick={() => t.act('resume')}>
                Resume
              </Button>
            )}
            <Button icon={SkipBack} onClick={() => t.act('previous')} disabled={!view || view.phaseIndex === 0}>
              Previous
            </Button>
            <Button icon={SkipForward} onClick={() => t.act('next')} disabled={!view || view.phaseIndex >= t.phases.length - 1}>
              Next
            </Button>
            <Button icon={RotateCcw} onClick={() => t.act('restart')} disabled={live.status === 'ready'}>
              Restart {phase?.kind === 'rotation' ? 'rotation' : 'phase'}
            </Button>
            <Button icon={Square} onClick={end}>
              End session
            </Button>
            <span className="ml-auto flex gap-2">
              <Button icon={settings.timer.sound ? Volume2 : VolumeX} onClick={() => update({ timer: { ...settings.timer, sound: !settings.timer.sound } })} aria-pressed={settings.timer.sound}>
                Sound {settings.timer.sound ? 'on' : 'off'}
              </Button>
              <Button icon={Maximize2} onClick={() => navigate('/display')}>
                Classroom display
              </Button>
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[12.5px] text-muted">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={live.autoAdvance} onChange={async (e) => setMeta('live', { ...((await db.meta.get('live'))?.value as object), autoAdvance: e.target.checked })} />
              Advance automatically when time runs out
            </label>
          </div>
        </Card>

        {phase?.kind === 'rotation' ? (
          <Card title="Where everyone is now" bodyClassName="p-0">
            <GroupStationList rows={rows} />
          </Card>
        ) : (
          <Notice tone="blue" title={phase?.label ?? 'Transition'}>
            Groups are moving to their next station.
          </Notice>
        )}
        {next.length > 0 && nextSlot && (
          <Card title={`Up next: ${nextSlot.label}`} description={range(nextSlot)} bodyClassName="p-0">
            <GroupStationList rows={next} compact />
          </Card>
        )}
      </div>

      <Card title="Today's sequence" bodyClassName="p-2">
        <ol className="space-y-0.5">
          {t.phases.map((p, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={async () => {
                  if (live.status === 'ready') await t.act('start', i);
                  else if (await confirm({ title: `Jump to ${p.label}?`, message: 'The timer restarts at the beginning of that part.', confirmLabel: 'Jump' })) {
                    const diff = i - (view?.phaseIndex ?? 0);
                    for (let k = 0; k < Math.abs(diff); k++) await t.act(diff > 0 ? 'next' : 'previous');
                  }
                }}
                aria-current={view?.phaseIndex === i ? 'step' : undefined}
                className={cx('flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[13px]', view?.phaseIndex === i ? 'bg-blue-soft font-semibold text-blue-ink' : i < (view?.phaseIndex ?? 0) ? 'text-muted hover:bg-surface-2' : 'text-ink hover:bg-surface-2')}
              >
                <span>{p.label}</span>
                <span className="text-[12px] tabular-nums">{Math.round(p.seconds / 60)} min</span>
              </button>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

function GroupStationList({ rows, compact }: { rows: ReturnType<typeof useCurrentAssignments>['rows']; compact?: boolean }) {
  const { settings } = useSettings();
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.group.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
          <div className="min-w-40">
            <p className="flex items-center gap-2 font-semibold text-heading">
              <ColorDot color={r.group.color} /> {r.group.name}
            </p>
            {!compact && settings.print.showStudentNames && <p className="mt-0.5 text-[12.5px] text-muted">{r.students.map((s) => s.firstName).join(', ') || 'No students'}</p>}
          </div>
          <div className="text-right">
            <p className={cx('font-medium', r.station ? 'text-ink' : 'text-danger-ink')}>{r.station?.name ?? 'No station assigned'}</p>
            {r.activity && <p className="text-[12.5px] text-soft">{r.activity}</p>}
            {r.station?.location && <p className="text-[12px] text-muted">{r.station.location}</p>}
            {r.station?.teacherLed && <Badge tone="navy">Teacher-led</Badge>}
          </div>
        </li>
      ))}
    </ul>
  );
}
