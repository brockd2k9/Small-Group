import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CalendarCheck2, CalendarDays, CheckCircle2, Circle, Clock, History, LayoutGrid, MonitorPlay, Plus, Shapes, UserPlus, Users, UsersRound, UserX } from 'lucide-react';
import { useEngineData, useSchedules, useSessions, useWeekPlans } from '../app/data';
import { useNow, useSettings } from '../app/context';
import { db } from '../lib/db';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner, StatCard, cx } from '../components/ui';
import { ColorDot, GroupChip, StationTypeBadge } from '../components/domain';
import { analyzeSchedule, rotationSlots } from '../lib/scheduler';
import { scheduleForDate } from '../lib/plan';
import { addDays, relativeTime, startOfWeek, todayISO, weekdayOf, toISODate } from '../lib/dates';
import { DAY_LABELS, toMinutes } from '../lib/time';
import { unassignedStudents } from '../lib/insights';
import type { Schedule } from '../lib/types';
import { navigate } from '../app/router';

export function Dashboard() {
  const data = useEngineData();
  const schedules = useSchedules();
  const plans = useWeekPlans();
  const sessions = useSessions();
  const activity = useLiveQuery(() => db.activity.orderBy('at').reverse().limit(8).toArray(), []);
  const { settings, fmt } = useSettings();
  const now = useNow(30_000);
  const today = todayISO(new Date(now));

  const stats = useMemo(() => {
    if (!data || !schedules || !plans || !sessions) return null;
    const { students, groups, stations, staff } = data;
    const active = students.filter((s) => s.status === 'active');
    const conflicts = schedules.map((s) => ({ s, a: analyzeSchedule({ schedule: s, ...data, timeFormat: settings.timeFormat }) }));
    const week = startOfWeek(today);
    let rotationsThisWeek = 0;
    let upcoming = 0;
    const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    for (let i = 0; i < 5; i++) {
      const date = addDays(week, i);
      const sch = scheduleForDate(plans, schedules, date).schedule;
      if (!sch) continue;
      const slots = rotationSlots(sch.blocks);
      rotationsThisWeek += slots.length * sch.groupIds.length;
      if (date > today) upcoming += slots.length * sch.groupIds.length;
      else if (date === today) upcoming += slots.filter((sl) => toMinutes(sl.start) > nowMin).length * sch.groupIds.length;
    }
    const weekEnd = addDays(week, 6);
    const recordedWeek = sessions.filter((r) => r.date >= week && r.date <= weekEnd);
    const completedAll = sessions.filter((r) => r.students.some((p) => p.status === 'completed'));
    return {
      students: active.length,
      groups: groups.filter((g) => g.studentIds.length).length,
      groupsTotal: groups.length,
      stations: stations.filter((s) => s.active).length,
      rotationsThisWeek,
      upcoming,
      completed: completedAll.length,
      completedWeek: recordedWeek.filter((r) => r.students.some((p) => p.status === 'completed')).length,
      conflicts,
      conflictTotal: conflicts.reduce((n, c) => n + c.a.errors, 0),
      unassigned: unassignedStudents(students, groups),
      staffCount: staff.length,
    };
  }, [data, schedules, plans, sessions, today, now, settings.timeFormat]);

  if (!data || !stats || !schedules || !plans || !sessions) return <Spinner />;
  const todayPlan = scheduleForDate(plans, schedules, today);
  const isNew = data.students.length === 0 && data.groups.length === 0 && data.stations.length === 0 && schedules.length === 0;
  const hello = settings.teacherName ? `Welcome back, ${settings.teacherName}` : 'Classroom overview';

  return (
    <div>
      <PageHeader
        title={hello}
        description={`${DAY_LABELS[weekdayOf(today)]}, ${fmt(today)}${settings.schoolName ? ` · ${settings.schoolName}` : ''}`}
        actions={
          <>
            <Button icon={MonitorPlay} onClick={() => navigate('/live')}>
              Start live rotations
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => navigate('/builder/new')}>
              Build schedule
            </Button>
          </>
        }
      />

      {isNew && <GettingStarted />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Total students" value={stats.students} icon={Users} href="#/students" hint="Active students" />
        <StatCard label="Active groups" value={stats.groups} icon={UsersRound} href="#/groups" hint={stats.groupsTotal !== stats.groups ? `${stats.groupsTotal - stats.groups} without students` : 'Groups with students'} tone="blue" />
        <StatCard label="Available stations" value={stats.stations} icon={Shapes} href="#/stations" hint="Active stations" tone="sage" />
        <StatCard label="Scheduled rotations" value={stats.rotationsThisWeek} icon={CalendarDays} href="#/planner" hint="Group rotations planned this week" />
        <StatCard label="Upcoming sessions" value={stats.upcoming} icon={Clock} href="#/planner" hint="Remaining this week" tone="blue" />
        <StatCard label="Completed sessions" value={stats.completed} icon={CalendarCheck2} href="#/history" hint={`${stats.completedWeek} this week`} tone="sage" />
        <StatCard label="Scheduling conflicts" value={stats.conflictTotal} icon={AlertTriangle} href="#/builder" hint={stats.conflictTotal ? 'Across all schedules' : 'No conflicts'} tone={stats.conflictTotal ? 'amber' : 'neutral'} />
        <StatCard label="Students without a group" value={stats.unassigned.length} icon={UserX} href="#/students?filter=ungrouped" hint={stats.unassigned.length ? 'Assign them to a group' : 'Everyone is grouped'} tone={stats.unassigned.length ? 'amber' : 'neutral'} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card
            title="Today's schedule"
            description={todayPlan.schedule ? `${todayPlan.schedule.name} · ${todayPlan.source === 'week' ? 'planned for this week' : todayPlan.source === 'default' ? 'from your recurring week' : 'runs on this weekday'}` : undefined}
            actions={todayPlan.schedule && <a className="text-[13px] font-medium text-blue-ink hover:underline" href={`#/builder/${todayPlan.schedule.id}`}>Open</a>}
            bodyClassName="p-0"
          >
            {todayPlan.schedule ? (
              <TodayTimeline schedule={todayPlan.schedule} now={now} />
            ) : (
              <EmptyState compact icon={CalendarDays} title="No rotations planned for today" action={<Button size="sm" onClick={() => navigate('/planner')}>Open weekly planner</Button>}>
                Assign a schedule to today in the weekly planner, or set the days a schedule runs on.
              </EmptyState>
            )}
          </Card>

          <Card title="Upcoming rotations" bodyClassName="p-0">
            <Upcoming plans={plans} schedules={schedules} now={now} />
          </Card>

          <Card title="Group overview" actions={<a className="text-[13px] font-medium text-blue-ink hover:underline" href="#/groups">All groups</a>} bodyClassName="p-0">
            {data.groups.length ? (
              <ul className="divide-y divide-line">
                {data.groups.slice(0, 8).map((g) => (
                  <li key={g.id} className="flex items-center gap-3 px-5 py-2.5">
                    <GroupChip group={g} href={`#/groups/${g.id}`} />
                    <span className="text-[13px] text-muted">{g.studentIds.length} student{g.studentIds.length === 1 ? '' : 's'}</span>
                    {g.targetSkill && <span className="ml-auto truncate text-[12.5px] text-soft">{g.targetSkill}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact icon={UsersRound} title="No groups yet" action={<Button size="sm" icon={Plus} onClick={() => navigate('/groups?new=1')}>Create group</Button>} />
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Quick actions" bodyClassName="p-3">
            <div className="grid gap-1">
              {[
                { label: 'Add student', icon: UserPlus, href: '/students?new=1' },
                { label: 'Create group', icon: UsersRound, href: '/groups?new=1' },
                { label: 'Create station', icon: Shapes, href: '/stations?new=1' },
                { label: 'Build schedule', icon: LayoutGrid, href: '/builder/new' },
                { label: 'Start live rotations', icon: MonitorPlay, href: '/live' },
              ].map((a) => (
                <button key={a.label} type="button" onClick={() => navigate(a.href)} className="flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13.5px] font-medium text-ink hover:bg-surface-2">
                  <a.icon size={16} className="text-soft" aria-hidden /> {a.label}
                </button>
              ))}
            </div>
          </Card>

          {stats.conflictTotal > 0 && (
            <Card title="Schedules with conflicts" bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {stats.conflicts
                  .filter((c) => c.a.errors)
                  .map(({ s, a }) => (
                    <li key={s.id}>
                      <a href={`#/builder/${s.id}?step=grid`} className="flex items-center justify-between gap-2 px-5 py-2.5 text-[13.5px] hover:bg-surface-2">
                        <span className="truncate font-medium text-ink">{s.name}</span>
                        <Badge tone="red">
                          {a.errors} conflict{a.errors === 1 ? '' : 's'}
                        </Badge>
                      </a>
                    </li>
                  ))}
              </ul>
            </Card>
          )}

          <Card title="Station availability" description="Today" bodyClassName="p-0">
            <StationAvailability today={today} schedule={todayPlan.schedule} stations={data.stations} />
          </Card>

          <Card title="Recent activity" bodyClassName="p-0">
            {activity?.length ? (
              <ul className="divide-y divide-line">
                {activity.map((a) => (
                  <li key={a.id} className="px-5 py-2.5 text-[13px]">
                    {a.href ? (
                      <a href={a.href} className="text-ink hover:underline">
                        {a.text}
                      </a>
                    ) : (
                      <span className="text-ink">{a.text}</span>
                    )}
                    <p className="text-[12px] text-muted">{relativeTime(a.at, now)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact icon={History} title="No activity yet">
                Changes you make appear here.
              </EmptyState>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function GettingStarted() {
  const counts = useLiveQuery(async () => ({ students: await db.students.count(), groups: await db.groups.count(), stations: await db.stations.count(), schedules: await db.schedules.count() }), []);
  const steps = [
    { done: !!counts?.students, label: 'Add students', detail: 'Type them in or import a CSV file.', href: '/students?new=1' },
    { done: !!counts?.groups, label: 'Create groups', detail: 'Group students for instruction. A student can be in several groups.', href: '/groups?new=1' },
    { done: !!counts?.stations, label: 'Create stations', detail: 'Teacher Table, Independent Reading, Technology… with capacities.', href: '/stations?new=1' },
    { done: !!counts?.schedules, label: 'Build a schedule', detail: 'Set the times, then let the scheduler assign stations.', href: '/builder/new' },
  ];
  return (
    <Card className="mb-6" title="Getting started" description="Plan your classroom rotations in four steps. You can also load fictional sample data from Settings > Data & backups.">
      <ol className="grid gap-3 md:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label}>
            <button type="button" onClick={() => navigate(s.href)} className="h-full w-full rounded-md border border-line p-3.5 text-left hover:border-line-strong hover:bg-surface-2">
              <span className="flex items-center gap-2 text-[13.5px] font-semibold text-heading">
                {s.done ? <CheckCircle2 size={17} className="text-sage" aria-label="Done" /> : <Circle size={17} className="text-muted" aria-label="Not done" />}
                {i + 1}. {s.label}
              </span>
              <span className="mt-1 block text-[12.5px] text-muted">{s.detail}</span>
            </button>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function TodayTimeline({ schedule, now }: { schedule: Schedule; now: number }) {
  const data = useEngineData();
  const { range } = useSettings();
  if (!data) return null;
  const slots = rotationSlots(schedule.blocks);
  const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const groups = schedule.groupIds.map((id) => data.groups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g);
  const stationName = (id: string | null | undefined) => (id ? data.stations.find((s) => s.id === id)?.name ?? 'Deleted station' : '—');
  if (!slots.length) return <p className="px-5 py-4 text-[13px] text-muted">This schedule has no rotation periods yet.</p>;
  return (
    <div className="overflow-x-auto scroll-thin">
      <table className="table-base">
        <thead>
          <tr>
            <th>Group</th>
            {slots.map((sl) => {
              const current = nowMin >= toMinutes(sl.start) && nowMin < toMinutes(sl.end);
              return (
                <th key={sl.id} className={cx(current && '!bg-sage-soft !text-sage-ink')}>
                  {sl.label}
                  <span className="block text-[11px] font-normal normal-case tracking-normal">{range(sl)}</span>
                  {current && <span className="block text-[11px] normal-case tracking-normal">Now</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.id}>
              <td>
                <GroupChip group={g} />
              </td>
              {slots.map((sl) => (
                <td key={sl.id} className="text-[13px]">
                  {stationName(schedule.assignments.find((a) => a.groupId === g.id && a.blockId === sl.id)?.stationId)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Upcoming({ plans, schedules, now }: { plans: NonNullable<ReturnType<typeof useWeekPlans>>; schedules: Schedule[]; now: number }) {
  const { range, fmt } = useSettings();
  const items: { date: string; schedule: Schedule; label: string; when: string }[] = [];
  const d0 = new Date(now);
  const nowMin = d0.getHours() * 60 + d0.getMinutes();
  for (let i = 0; i < 10 && items.length < 6; i++) {
    const date = addDays(toISODate(d0), i);
    const wd = weekdayOf(date);
    if (wd === 'sat' || wd === 'sun') continue;
    const sch = scheduleForDate(plans, schedules, date).schedule;
    if (!sch) continue;
    for (const sl of rotationSlots(sch.blocks)) {
      if (i === 0 && toMinutes(sl.start) <= nowMin) continue;
      if (items.length >= 6) break;
      items.push({ date, schedule: sch, label: sl.label, when: range(sl) });
    }
  }
  if (!items.length)
    return (
      <EmptyState compact icon={Clock} title="Nothing coming up">
        Planned rotations for the next school days appear here.
      </EmptyState>
    );
  return (
    <ul className="divide-y divide-line">
      {items.map((it, i) => (
        <li key={i} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
          <span className="w-28 shrink-0 text-muted">{it.date === todayISO() ? 'Today' : `${DAY_LABELS[weekdayOf(it.date)].slice(0, 3)}, ${fmt(it.date).replace(/, \d{4}$/, '')}`}</span>
          <span className="w-36 shrink-0 tabular-nums text-soft">{it.when}</span>
          <span className="truncate font-medium text-ink">{it.label}</span>
          <span className="ml-auto truncate text-muted">{it.schedule.name}</span>
        </li>
      ))}
    </ul>
  );
}

function StationAvailability({ today, schedule, stations }: { today: string; schedule: Schedule | null; stations: NonNullable<ReturnType<typeof useEngineData>>['stations'] }) {
  const day = weekdayOf(today);
  const active = stations.filter((s) => s.active);
  if (!active.length)
    return (
      <EmptyState compact icon={Shapes} title="No stations yet" action={<Button size="sm" icon={Plus} onClick={() => navigate('/stations?new=1')}>Create station</Button>} />
    );
  return (
    <ul className="divide-y divide-line">
      {active.map((s) => {
        const openToday = !s.availableDays.length || s.availableDays.includes(day);
        const used = !!schedule?.stationIds.includes(s.id);
        return (
          <li key={s.id} className="flex items-center gap-2 px-5 py-2.5 text-[13px]">
            <ColorDot color={openToday ? 'var(--c-sage)' : 'var(--c-border-strong)'} />
            <span className="truncate font-medium text-ink">{s.name}</span>
            <StationTypeBadge station={s} />
            <span className="ml-auto shrink-0 text-[12px] text-muted">{openToday ? (used ? `In today's schedule · ${s.capacity} seats` : `Open · ${s.capacity} seats`) : 'Not available today'}</span>
          </li>
        );
      })}
    </ul>
  );
}
