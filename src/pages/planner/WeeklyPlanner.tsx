// Weekly planner: which schedule runs on each weekday. The recurring week
// ("default") applies to every week; a specific week can override any day.
import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, CopyPlus, Eraser, ExternalLink, Pencil, Printer, Repeat } from 'lucide-react';
import { useSchedules, useWeekPlans, useEngineData } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { addDays, dateOfWeekday, shortDate, startOfWeek, todayISO, formatDate } from '../../lib/dates';
import { clearWeekPlan, copyWeekPlan, duplicateSchedule, setWeekDay, setWeekNotes, unsetWeekDay } from '../../lib/repo';
import { scheduleForDate, type PlanSource } from '../../lib/plan';
import { analyzeSchedule, rotationSlots } from '../../lib/scheduler';
import { DAY_LABELS, DAY_SHORT } from '../../lib/time';
import { SCHOOL_DAYS, type Schedule, type WeekPlan, type Weekday } from '../../lib/types';
import { Badge, Button, Card, EmptyState, PageHeader, Segmented, Select, Spinner, Textarea, cx, useFieldId } from '../../components/ui';
import { ColorDot } from '../../components/domain';

const FOLLOW = '__follow__';
const NONE = '__none__';

export function WeeklyPlanner({ query }: { query: URLSearchParams }) {
  const schedules = useSchedules();
  const plans = useWeekPlans();
  const data = useEngineData();
  const { settings, fmt } = useSettings();
  const { toast, confirm } = useUi();
  const [showWeekend, setShowWeekend] = useState(false);
  const param = query.get('week');
  const thisWeek = startOfWeek(todayISO());
  const week = param === 'default' ? 'default' : param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? startOfWeek(param) : thisWeek;
  const isDefault = week === 'default';
  const go = (w: string) => navigate(`/planner?week=${w}`, { replace: true });

  const days: Weekday[] = showWeekend ? ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] : SCHOOL_DAYS;
  const plan = plans?.find((p) => p.weekStart === week);
  const defaultPlan = plans?.find((p) => p.weekStart === 'default');

  const validity = useMemo(() => {
    const m = new Map<string, boolean>();
    if (!schedules || !data) return m;
    for (const s of schedules) m.set(s.id, analyzeSchedule({ schedule: s, ...data, timeFormat: settings.timeFormat }).valid);
    return m;
  }, [schedules, data, settings.timeFormat]);

  if (!schedules || !plans || !data) return <Spinner />;

  const resolve = (day: Weekday): { schedule: Schedule | null; source: PlanSource } => {
    if (!isDefault) return scheduleForDate(plans, schedules, dateOfWeekday(week, day));
    if (defaultPlan && day in defaultPlan.days) {
      const id = defaultPlan.days[day];
      return { schedule: id ? schedules.find((s) => s.id === id) ?? null : null, source: 'default' };
    }
    const byDay = schedules.filter((s) => s.days.includes(day)).sort((a, b) => a.name.localeCompare(b.name))[0];
    return byDay ? { schedule: byDay, source: 'schedule-days' } : { schedule: null, source: 'none' };
  };

  const selectValue = (day: Weekday) => {
    if (!plan || !(day in plan.days)) return FOLLOW;
    return plan.days[day] ?? NONE;
  };

  const choose = async (day: Weekday, v: string) => {
    if (v === FOLLOW) await unsetWeekDay(week, day);
    else await setWeekDay(week, day, v === NONE ? null : v);
  };

  const copyDay = async (from: Weekday, to: Weekday) => {
    const r = resolve(from);
    await setWeekDay(week, to, r.schedule ? r.schedule.id : null);
    toast(`${DAY_LABELS[from]} copied to ${DAY_LABELS[to]}.`);
  };

  const editDay = async (day: Weekday) => {
    const r = resolve(day);
    if (!r.schedule) return;
    const ok = await confirm({
      title: `Edit ${DAY_LABELS[day]} only?`,
      message: `This makes an independent copy of "${r.schedule.name}" for ${isDefault ? `every ${DAY_LABELS[day]}` : `${DAY_LABELS[day]}, ${shortDate(dateOfWeekday(week, day))}`} and opens it. Other days keep the original.`,
      confirmLabel: 'Make a copy and edit',
    });
    if (!ok) return;
    const copy = await duplicateSchedule(r.schedule.id, `${r.schedule.name} (${isDefault ? DAY_SHORT[day] : `${DAY_SHORT[day]} ${shortDate(dateOfWeekday(week, day))}`})`, []);
    await setWeekDay(week, day, copy.id);
    navigate(`/builder/${copy.id}?step=grid`);
  };

  const duplicatePrevious = async () => {
    const prev = addDays(week, -7);
    if (!plans.some((p) => p.weekStart === prev)) {
      toast('The previous week has no changes of its own to copy. It follows the recurring week.', 'info');
      return;
    }
    if (plan && Object.keys(plan.days).length && !(await confirm({ title: 'Replace this week?', message: 'Days planned for this week will be replaced by the previous week’s plan.', confirmLabel: 'Replace' }))) return;
    await copyWeekPlan(prev, week);
    toast('Previous week copied.');
  };

  const copyToNext = async () => {
    if (!plan) return;
    const next = addDays(week, 7);
    if (plans.some((p) => p.weekStart === next) && !(await confirm({ title: 'Replace next week?', message: 'Next week already has its own plan. It will be replaced.', confirmLabel: 'Replace' }))) return;
    await copyWeekPlan(week, next);
    toast('Copied to next week.');
    go(next);
  };

  const saveAsRecurring = async () => {
    if (!plan) return;
    if (!(await confirm({ title: 'Make this the recurring week?', message: 'The recurring week will use this week’s choices for the days set here. Weeks with their own changes keep them.', confirmLabel: 'Update recurring week' }))) return;
    for (const [d, id] of Object.entries(plan.days) as [Weekday, string | null][]) await setWeekDay('default', d, id);
    toast('Recurring week updated.');
  };

  const clearWeek = async () => {
    if (!plan) return;
    if (!(await confirm({ title: isDefault ? 'Clear the recurring week?' : 'Clear this week’s changes?', message: isDefault ? 'Days will fall back to each schedule’s own days.' : 'Every day will follow the recurring week again.', confirmLabel: 'Clear', tone: 'danger' }))) return;
    await clearWeekPlan(week);
    toast('Cleared.');
  };

  const sourceLabel = (src: PlanSource) =>
    ({ week: 'Set for this week', default: isDefault ? 'Set in recurring week' : 'From recurring week', 'schedule-days': 'From the schedule’s days', none: 'Nothing planned' })[src];

  return (
    <div>
      <PageHeader
        title="Weekly Planner"
        description="Choose which rotation schedule runs each day. The recurring week repeats every week; any week can change individual days."
        actions={
          <>
            <Button icon={Printer} onClick={() => navigate(`/reports?report=weekly${isDefault ? '' : `&week=${week}`}`)}>
              Print week
            </Button>
          </>
        }
      />

      {schedules.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No schedules yet" action={<Button variant="primary" onClick={() => navigate('/builder/new')}>New schedule</Button>}>
          Create a rotation schedule first, then plan which days it runs.
        </EmptyState>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <Segmented
              label="Week to plan"
              value={isDefault ? 'default' : 'week'}
              onChange={(v) => go(v === 'default' ? 'default' : thisWeek)}
              options={[
                { value: 'week', label: 'Specific week' },
                { value: 'default', label: 'Recurring week' },
              ]}
            />
            {!isDefault && (
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => go(addDays(week, -7))} aria-label="Previous week" />
                <span className="min-w-52 text-center text-sm font-semibold text-heading" aria-live="polite">
                  Week of {fmt(week)}
                </span>
                <Button size="sm" variant="ghost" icon={ChevronRight} onClick={() => go(addDays(week, 7))} aria-label="Next week" />
                {week !== thisWeek && (
                  <Button size="sm" variant="ghost" onClick={() => go(thisWeek)}>
                    This week
                  </Button>
                )}
              </div>
            )}
            <label className="ml-auto flex items-center gap-2 text-[13px] text-soft">
              <input type="checkbox" className="h-4 w-4 accent-[var(--c-primary)]" checked={showWeekend} onChange={(e) => setShowWeekend(e.target.checked)} /> Show weekend
            </label>
          </div>

          <div className="mb-4 flex flex-wrap gap-2">
            {!isDefault && (
              <>
                <Button size="sm" icon={Copy} onClick={duplicatePrevious}>
                  Duplicate previous week
                </Button>
                <Button size="sm" icon={CopyPlus} onClick={copyToNext} disabled={!plan}>
                  Copy to next week
                </Button>
                <Button size="sm" icon={Repeat} onClick={saveAsRecurring} disabled={!plan || !Object.keys(plan.days).length}>
                  Save as recurring week
                </Button>
              </>
            )}
            <Button size="sm" icon={Eraser} onClick={clearWeek} disabled={!plan}>
              {isDefault ? 'Clear recurring week' : 'Clear this week’s changes'}
            </Button>
          </div>

          <div className={cx('grid gap-4', showWeekend ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2 xl:grid-cols-5')}>
            {days.map((day) => {
              const r = resolve(day);
              const date = isDefault ? null : dateOfWeekday(week, day);
              const slots = r.schedule ? rotationSlots(r.schedule.blocks) : [];
              const valid = r.schedule ? validity.get(r.schedule.id) : undefined;
              const isToday = date === todayISO();
              return (
                <section key={day} className={cx('card flex flex-col', isToday && 'border-blue')} aria-label={isDefault ? `Every ${DAY_LABELS[day]}` : `${DAY_LABELS[day]}, ${formatDate(date, settings.dateFormat)}`}>
                  <header className="flex items-baseline justify-between gap-2 border-b border-line px-4 py-3">
                    <h2 className="text-[15px] font-semibold text-heading">{DAY_LABELS[day]}</h2>
                    <span className="text-[12.5px] text-muted">{isDefault ? 'Every week' : `${shortDate(date!)}${isToday ? ' · Today' : ''}`}</span>
                  </header>
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <Select aria-label={`Schedule for ${DAY_LABELS[day]}`} value={selectValue(day)} onChange={(e) => choose(day, e.target.value)}>
                      <option value={FOLLOW}>{isDefault ? 'Use schedule’s own days' : 'Follow recurring week'}</option>
                      <option value={NONE}>No rotations</option>
                      {schedules.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                    {r.schedule ? (
                      <div className="flex-1">
                        <a href={`#/builder/${r.schedule.id}?step=grid`} className="font-semibold text-heading hover:underline">
                          {r.schedule.name}
                        </a>
                        <p className="text-[12.5px] text-muted">
                          {slots.length} rotation{slots.length === 1 ? '' : 's'} · {r.schedule.groupIds.length} groups
                        </p>
                        <p className="mt-1">{valid ? <Badge tone="sage">Valid</Badge> : <Badge tone="red">Has conflicts</Badge>}</p>
                        <DayPreview schedule={r.schedule} data={data} />
                      </div>
                    ) : (
                      <p className="flex-1 text-[13px] text-muted">No rotations{r.source === 'none' ? ' planned' : ''}.</p>
                    )}
                    <p className="text-[11.5px] text-muted">{sourceLabel(r.source)}</p>
                    <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
                      <CopyDayMenu day={day} days={days} onCopy={copyDay} />
                      {r.schedule && (
                        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => editDay(day)} title="Make an independent copy for this day and edit it">
                          Edit day
                        </Button>
                      )}
                      {r.schedule && date === todayISO() && (
                        <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => navigate(`/live?schedule=${r.schedule!.id}`)}>
                          Run live
                        </Button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
          <WeekNotes key={week + (plan?.notes ? '1' : '0')} week={week} plan={plan} />
        </>
      )}
    </div>
  );
}

function CopyDayMenu({ day, days, onCopy }: { day: Weekday; days: Weekday[]; onCopy: (from: Weekday, to: Weekday) => void }) {
  return (
    <Select
      aria-label={`Copy ${DAY_LABELS[day]} to another day`}
      className="h-8 w-auto py-0 text-[12.5px]"
      value=""
      onChange={(e) => {
        if (e.target.value) onCopy(day, e.target.value as Weekday);
      }}
    >
      <option value="">Copy to…</option>
      {days
        .filter((d) => d !== day)
        .map((d) => (
          <option key={d} value={d}>
            {DAY_LABELS[d]}
          </option>
        ))}
    </Select>
  );
}

function DayPreview({ schedule, data }: { schedule: Schedule; data: NonNullable<ReturnType<typeof useEngineData>> }) {
  const { range } = useSettings();
  const slots = rotationSlots(schedule.blocks);
  const groups = schedule.groupIds.map((id) => data.groups.find((g) => g.id === id)).filter((g) => !!g);
  return (
    <ol className="mt-3 space-y-2">
      {slots.map((sl) => (
        <li key={sl.id} className="text-[12px]">
          <span className="font-medium text-ink">{sl.label}</span> <span className="text-muted">{range(sl)}</span>
          <ul className="mt-0.5 space-y-0.5">
            {groups.map((g) => {
              const a = schedule.assignments.find((x) => x.groupId === g.id && x.blockId === sl.id);
              const st = a?.stationId ? data.stations.find((s) => s.id === a.stationId) : undefined;
              return (
                <li key={g.id} className="flex min-w-0 items-center gap-1.5" title={`${g.name}: ${st?.name ?? 'unassigned'}`}>
                  <ColorDot color={g.color} size={8} className="shrink-0" />
                  <span className="sr-only">{g.name}:</span>
                  <span className={cx('truncate', st ? 'text-ink' : 'text-danger-ink')}>{st?.name ?? 'Unassigned'}</span>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function WeekNotes({ week, plan }: { week: string; plan: WeekPlan | undefined }) {
  const [text, setText] = useState(plan?.notes ?? '');
  const id = useFieldId();
  const dirty = text !== (plan?.notes ?? '');
  return (
    <Card title={week === 'default' ? 'Notes for the recurring week' : 'Notes for this week'} className="mt-5">
      <label htmlFor={id} className="sr-only">
        Week notes
      </label>
      <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} placeholder="e.g. Assembly on Wednesday, Gold group meets with the reading specialist on Friday." onBlur={() => dirty && setWeekNotes(week, text)} />
      <p className="mt-1 text-[12px] text-muted">{dirty ? 'Saves when you leave the box.' : 'Saved.'}</p>
    </Card>
  );
}
