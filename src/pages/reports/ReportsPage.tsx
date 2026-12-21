// Seven printable reports (US Letter). Every number comes from saved records.
import { useEffect, useMemo, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, CalendarDays, CalendarRange, CalendarX2, ClipboardList, History, Printer, UsersRound, type LucideIcon } from 'lucide-react';
import { db } from '../../lib/db';
import { useSettings } from '../../app/context';
import { navigate, withQuery } from '../../app/router';
import { Checkbox, Field, Input, Notice, PageHeader, Select, Spinner, Button, cx, useFieldId } from '../../components/ui';
import { addDays, dateOfWeekday, isValidISODate, shortDate, startOfWeek, todayISO, inRange } from '../../lib/dates';
import { scheduleForDate } from '../../lib/plan';
import { analyzeSchedule, rotationSlots } from '../../lib/scheduler';
import { completionRate, missedEntries, participationByStudent, stationUsage, statusLabel } from '../../lib/insights';
import { fullName } from '../../lib/repo';
import { DAY_LABELS, formatRange } from '../../lib/time';
import { SCHOOL_DAYS, type AppSettings, type Group, type Schedule, type SessionRecord, type Staff, type Station, type Student, type WeekPlan } from '../../lib/types';

type ReportType = 'daily' | 'weekly' | 'roster' | 'participation' | 'stations' | 'missed' | 'sessions';

const TYPES: { value: ReportType; label: string; icon: LucideIcon; description: string; input: 'date' | 'week' | 'group' | 'range' }[] = [
  { value: 'daily', label: 'Daily rotation schedule', icon: CalendarDays, description: 'Where every group goes in each rotation on one day.', input: 'date' },
  { value: 'weekly', label: 'Weekly rotation schedule', icon: CalendarRange, description: 'Each day of a week with its schedule.', input: 'week' },
  { value: 'roster', label: 'Group roster', icon: UsersRound, description: 'Students in one group or every group.', input: 'group' },
  { value: 'participation', label: 'Student participation', icon: ClipboardList, description: 'Completed, absent, missed and rescheduled rotations per student.', input: 'range' },
  { value: 'stations', label: 'Station usage', icon: BarChart3, description: 'How often each station was used and by how many students.', input: 'range' },
  { value: 'missed', label: 'Missed rotations', icon: CalendarX2, description: 'Absent and missed students to follow up on.', input: 'range' },
  { value: 'sessions', label: 'Session history', icon: History, description: 'Every recorded rotation in a period.', input: 'range' },
];

interface All {
  students: Student[];
  groups: Group[];
  stations: Station[];
  staff: Staff[];
  schedules: Schedule[];
  plans: WeekPlan[];
  sessions: SessionRecord[];
}

export function ReportsPage({ query }: { query: URLSearchParams }) {
  const { settings, update } = useSettings();
  const all = useLiveQuery(async (): Promise<All> => {
    const [students, groups, stations, staff, schedules, plans, sessions] = await Promise.all([
      db.students.toArray(),
      db.groups.toArray(),
      db.stations.toArray(),
      db.staff.toArray(),
      db.schedules.toArray(),
      db.weekPlans.toArray(),
      db.sessions.toArray(),
    ]);
    groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    students.sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    return { students, groups, stations, staff, schedules, plans, sessions };
  }, []);
  const type = (TYPES.some((t) => t.value === query.get('report')) ? query.get('report') : 'daily') as ReportType;
  const def = TYPES.find((t) => t.value === type)!;
  const date = isValidISODate(query.get('date')) ? query.get('date')! : todayISO();
  const weekParam = query.get('week');
  const week = weekParam === 'default' ? 'default' : isValidISODate(weekParam) ? startOfWeek(weekParam) : startOfWeek(todayISO());
  const groupId = query.get('group') ?? '';
  const from = query.get('from') ?? '';
  const to = query.get('to') ?? '';
  const scheduleOverride = query.get('schedule') ?? '';
  const ids = { a: useFieldId(), b: useFieldId(), c: useFieldId() };
  const setQ = (patch: Record<string, string | undefined>) => navigate(withQuery('/reports', { report: type, date: query.get('date') ?? undefined, week: weekParam ?? undefined, group: groupId, from, to, schedule: scheduleOverride, ...patch }), { replace: true });

  const docTitle = `${def.label} - ${todayISO()}`;
  useEffect(() => {
    const original = document.title;
    const before = () => (document.title = docTitle);
    const after = () => (document.title = original);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      document.title = original;
    };
  }, [docTitle]);

  if (!all) return <Spinner />;
  const range = { from: from || undefined, to: to || undefined };

  let doc: ReactNode;
  switch (type) {
    case 'daily':
      doc = <DailyReport all={all} date={date} scheduleId={scheduleOverride || undefined} settings={settings} />;
      break;
    case 'weekly':
      doc = <WeeklyReport all={all} week={week} settings={settings} />;
      break;
    case 'roster':
      doc = <RosterReport all={all} groupId={groupId || undefined} settings={settings} />;
      break;
    case 'participation':
      doc = <ParticipationReport all={all} range={range} groupId={groupId || undefined} settings={settings} />;
      break;
    case 'stations':
      doc = <StationReport all={all} range={range} settings={settings} />;
      break;
    case 'missed':
      doc = <MissedReport all={all} range={range} settings={settings} />;
      break;
    case 'sessions':
      doc = <SessionReport all={all} range={range} groupId={groupId || undefined} settings={settings} />;
      break;
  }

  return (
    <>
      <div className="no-print">
        <PageHeader
          title="Reports"
          description="Choose a report, check the preview, then print it or save it as a PDF from the print dialog."
          actions={
            <Button variant="primary" icon={Printer} onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          }
        />
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <nav aria-label="Report types" className="card overflow-hidden">
            <ul>
              {TYPES.map((t) => (
                <li key={t.value}>
                  <button
                    type="button"
                    aria-current={type === t.value ? 'true' : undefined}
                    onClick={() => navigate(withQuery('/reports', { report: t.value, from, to, group: groupId }), { replace: true })}
                    className={cx('flex w-full items-start gap-3 border-b border-line px-4 py-3 text-left transition-colors last:border-b-0', type === t.value ? 'bg-blue-soft' : 'hover:bg-surface-2')}
                  >
                    <t.icon size={16} className={cx('mt-0.5 shrink-0', type === t.value ? 'text-blue-ink' : 'text-muted')} aria-hidden />
                    <span>
                      <span className={cx('block text-[13.5px] font-medium', type === t.value ? 'text-blue-ink' : 'text-heading')}>{t.label}</span>
                      <span className="block text-[12px] text-muted">{t.description}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="card self-start p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              {def.input === 'date' && (
                <>
                  <Field label="Date" htmlFor={ids.a}>
                    <Input id={ids.a} type="date" value={date} onChange={(e) => isValidISODate(e.target.value) && setQ({ date: e.target.value })} />
                  </Field>
                  <Field label="Schedule" htmlFor={ids.b} hint="Defaults to the one planned for the date.">
                    <Select id={ids.b} value={scheduleOverride} onChange={(e) => setQ({ schedule: e.target.value || undefined })}>
                      <option value="">Planned schedule</option>
                      {all.schedules.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </>
              )}
              {def.input === 'week' && (
                <>
                  <Field label="Week" htmlFor={ids.a}>
                    <Select id={ids.a} value={week === 'default' ? 'default' : 'week'} onChange={(e) => setQ({ week: e.target.value === 'default' ? 'default' : startOfWeek(todayISO()) })}>
                      <option value="week">A specific week</option>
                      <option value="default">Recurring week</option>
                    </Select>
                  </Field>
                  {week !== 'default' && (
                    <Field label="Any date in the week" htmlFor={ids.b}>
                      <Input id={ids.b} type="date" value={week} onChange={(e) => isValidISODate(e.target.value) && setQ({ week: startOfWeek(e.target.value) })} />
                    </Field>
                  )}
                </>
              )}
              {(def.input === 'group' || type === 'participation' || type === 'sessions') && (
                <Field label="Group" htmlFor={ids.c}>
                  <Select id={ids.c} value={groupId} onChange={(e) => setQ({ group: e.target.value || undefined })}>
                    <option value="">All groups</option>
                    {all.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {def.input === 'range' && (
                <>
                  <Field label="From" htmlFor={ids.a} hint="Blank for all dates">
                    <Input id={ids.a} type="date" value={from} max={to || undefined} onChange={(e) => setQ({ from: e.target.value || undefined })} />
                  </Field>
                  <Field label="To" htmlFor={ids.b}>
                    <Input id={ids.b} type="date" value={to} min={from || undefined} onChange={(e) => setQ({ to: e.target.value || undefined })} />
                  </Field>
                </>
              )}
            </div>
            <fieldset className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-4">
              <legend className="sr-only">Print options</legend>
              <Checkbox checked={settings.print.showStudentNames} onChange={(v) => update({ print: { ...settings.print, showStudentNames: v } })} label="Student names" />
              <Checkbox checked={settings.print.includeNotes} onChange={(v) => update({ print: { ...settings.print, includeNotes: v } })} label="Notes" />
              <Checkbox checked={settings.print.showTeacherName && !!settings.teacherName} disabled={!settings.teacherName} onChange={(v) => update({ print: { ...settings.print, showTeacherName: v } })} label="Teacher name" />
              <Checkbox checked={settings.print.showSchoolName && !!settings.schoolName} disabled={!settings.schoolName} onChange={(v) => update({ print: { ...settings.print, showSchoolName: v } })} label="School name" />
            </fieldset>
            <div className="mt-4">
              <Notice tone="blue">
                Choose <strong>Save as PDF</strong> in the print dialog to create a PDF. Use Letter paper; page numbers are added at the bottom of each printed page. Turn off the browser's own "Headers and footers" for the cleanest result.
              </Notice>
            </div>
          </div>
        </div>
        <p className="mt-6 mb-3 text-[12px] font-semibold tracking-wide text-muted uppercase">Print preview</p>
      </div>
      <div className="overflow-x-auto pb-6 print:overflow-visible print:pb-0">
        <article className="report-page mx-auto w-[8.5in] max-w-none bg-white px-[0.6in] py-[0.6in] text-[#263238] shadow-[0_2px_16px_rgba(15,23,32,0.10)] ring-1 ring-[#E4E8E5]" aria-label="Report preview" data-testid="report">
          {doc}
        </article>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Layout

function Header({ title, subject, meta, settings }: { title: string; subject: ReactNode; meta: { label: string; value: ReactNode }[]; settings: AppSettings }) {
  const { fmt } = useSettings();
  const by = [settings.print.showTeacherName && settings.teacherName, settings.print.showSchoolName && settings.schoolName, settings.academicYear].filter(Boolean).join(' · ');
  return (
    <header className="mb-6 border-b-2 border-[#24364B] pb-4">
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.08em] text-[#526477] uppercase">{title}</p>
          <h1 className="mt-1 text-[22px] leading-tight font-semibold text-[#24364B]">{subject}</h1>
        </div>
        <div className="shrink-0 text-right text-[11.5px] leading-5 text-[#526477]">
          <p>Printed {fmt(todayISO())}</p>
          {by && <p>{by}</p>}
        </div>
      </div>
      {meta.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-[12px] sm:grid-cols-4">
          {meta.map((m) => (
            <div key={m.label}>
              <dt className="text-[#7B858D]">{m.label}</dt>
              <dd className="font-medium text-[#263238]">{m.value === '' || m.value === undefined ? '—' : m.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </header>
  );
}

function Section({ title, children, breakBefore }: { title: ReactNode; children: ReactNode; breakBefore?: boolean }) {
  return (
    <section className={cx('mb-7', breakBefore && 'break-before')}>
      <h2 className="mb-3 border-b border-[#E4E8E5] pb-1.5 text-[14px] font-semibold tracking-tight text-[#24364B]">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded border border-dashed border-[#D3D9D5] px-4 py-5 text-center text-[12.5px] text-[#7B858D]">{children}</p>;
}

function Table({ head, rows, align }: { head: ReactNode[]; rows: ReactNode[][]; align?: ('left' | 'right')[] }) {
  return (
    <table className="w-full border-collapse text-[12px]">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} className={cx('border-b-2 border-[#D3D9D5] px-2 py-1.5 font-semibold text-[#526477]', align?.[i] === 'right' ? 'text-right' : 'text-left')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={cx('border-b border-[#E4E8E5] px-2 py-1.5 align-top', align?.[j] === 'right' ? 'text-right tabular-nums' : '')}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Footer() {
  return (
    <footer className="mt-6 break-inside-avoid border-t border-[#E4E8E5] pt-3 text-[10.5px] leading-relaxed text-[#7B858D]">
      Generated by Small Group Rotation Manager from records entered by the teacher. Participation reflects what was recorded; rotations with no status are shown as not recorded.
    </footer>
  );
}

function periodLabel(fmt: (d: string) => string, r: { from?: string; to?: string }) {
  return r.from || r.to ? `${r.from ? fmt(r.from) : 'Earliest'} to ${r.to ? fmt(r.to) : fmt(todayISO())}` : 'All records';
}

// ------------------------------------------------------------------ Schedule grid

function ScheduleGrid({ schedule, all, settings, showStudents }: { schedule: Schedule; all: All; settings: AppSettings; showStudents: boolean }) {
  const slots = rotationSlots(schedule.blocks);
  const groups = schedule.groupIds.map((id) => all.groups.find((g) => g.id === id)).filter((g): g is Group => !!g);
  const analysis = analyzeSchedule({ schedule, groups: all.groups, stations: all.stations, staff: all.staff, students: all.students, timeFormat: settings.timeFormat });
  const station = (id: string | null | undefined) => (id ? all.stations.find((s) => s.id === id) : undefined);
  const staffName = (id: string | null | undefined) => (id ? all.staff.find((s) => s.id === id)?.name : undefined);
  const active = new Set(all.students.filter((s) => s.status === 'active').map((s) => s.id));
  if (!slots.length || !groups.length) return <Empty>This schedule has no rotations or groups.</Empty>;
  return (
    <>
      <table className="schedule-print-table w-full border-collapse text-[11.5px]">
        <thead>
          <tr>
            <th className="border border-[#D3D9D5] bg-[#F5F6F4] px-2 py-1.5 text-left">Group</th>
            {slots.map((sl) => (
              <th key={sl.id} className="border border-[#D3D9D5] bg-[#F5F6F4] px-2 py-1.5 text-left">
                {sl.label}
                <span className="block font-normal text-[#526477]">{formatRange(sl, settings.timeFormat)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.id}>
              <th className="border border-[#D3D9D5] px-2 py-1.5 text-left align-top" style={{ borderLeft: `4px solid ${g.color}` }}>
                {g.name}
                {showStudents && (
                  <span className="block text-[10.5px] font-normal text-[#526477]">
                    {all.students
                      .filter((s) => active.has(s.id) && g.studentIds.includes(s.id))
                      .map((s) => s.firstName)
                      .join(', ')}
                  </span>
                )}
              </th>
              {slots.map((sl) => {
                const a = schedule.assignments.find((x) => x.groupId === g.id && x.blockId === sl.id);
                const st = station(a?.stationId);
                const lead = st?.teacherLed ? staffName(analysis.staffing[sl.id]?.[st.id]) : undefined;
                return (
                  <td key={sl.id} className="border border-[#D3D9D5] px-2 py-1.5 align-top">
                    <span className={st ? 'font-medium' : 'text-[#B4534A]'}>{st?.name ?? 'Unassigned'}</span>
                    {a?.activity && <span className="block text-[10.5px] text-[#526477]">{a.activity}</span>}
                    {lead && <span className="block text-[10.5px] text-[#526477]">{lead}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!analysis.valid && (
        <p className="mt-2 text-[11px] text-[#B4534A]">
          This schedule has {analysis.errors ? `${analysis.errors} unresolved conflict${analysis.errors === 1 ? '' : 's'}` : 'empty cells'}. Review it in the Schedule Builder.
        </p>
      )}
      {schedule.blocks.some((b) => b.kind === 'break' || b.kind === 'lunch' || b.kind === 'unavailable') && (
        <p className="mt-2 text-[11px] text-[#526477]">
          Also in this block:{' '}
          {schedule.blocks
            .filter((b) => b.kind === 'break' || b.kind === 'lunch' || b.kind === 'unavailable')
            .map((b) => `${b.label || b.kind} ${formatRange(b, settings.timeFormat)}`)
            .join('; ')}
        </p>
      )}
    </>
  );
}

// ------------------------------------------------------------------ 1 Daily

function DailyReport({ all, date, scheduleId, settings }: { all: All; date: string; scheduleId?: string; settings: AppSettings }) {
  const { fmt } = useSettings();
  const resolved = scheduleForDate(all.plans, all.schedules, date).schedule;
  const schedule = scheduleId ? all.schedules.find((s) => s.id === scheduleId) ?? null : resolved;
  const slots = schedule ? rotationSlots(schedule.blocks) : [];
  return (
    <>
      <Header
        title="Daily rotation schedule"
        subject={`${DAY_LABELS[weekday(date)]}, ${fmt(date)}`}
        meta={[
          { label: 'Schedule', value: schedule?.name ?? 'None' },
          { label: 'Rotations', value: slots.length || '' },
          { label: 'Time', value: schedule ? formatRange({ start: schedule.startTime, end: schedule.endTime }, settings.timeFormat) : '' },
          { label: 'Groups', value: schedule?.groupIds.length ?? '' },
        ]}
        settings={settings}
      />
      {schedule ? (
        <Section title={schedule.name}>
          <ScheduleGrid schedule={schedule} all={all} settings={settings} showStudents={settings.print.showStudentNames} />
          {settings.print.includeNotes && schedule.description && <p className="mt-3 text-[12px] text-[#526477]">{schedule.description}</p>}
        </Section>
      ) : (
        <Empty>No rotation schedule is planned for this date. Choose a schedule above or plan the day in the Weekly Planner.</Empty>
      )}
      <Footer />
    </>
  );
}

function weekday(date: string) {
  return (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[new Date(`${date}T12:00:00`).getDay()];
}

// ------------------------------------------------------------------ 2 Weekly

function WeeklyReport({ all, week, settings }: { all: All; week: string; settings: AppSettings }) {
  const { fmt } = useSettings();
  const isDefault = week === 'default';
  const def = all.plans.find((p) => p.weekStart === 'default');
  const days = SCHOOL_DAYS.map((d) => {
    let schedule: Schedule | null;
    if (isDefault) {
      if (def && d in def.days) schedule = def.days[d] ? all.schedules.find((s) => s.id === def.days[d]) ?? null : null;
      else schedule = all.schedules.filter((s) => s.days.includes(d)).sort((a, b) => a.name.localeCompare(b.name))[0] ?? null;
    } else schedule = scheduleForDate(all.plans, all.schedules, dateOfWeekday(week, d)).schedule;
    return { day: d, date: isDefault ? null : dateOfWeekday(week, d), schedule };
  });
  const plan = all.plans.find((p) => p.weekStart === week);
  return (
    <>
      <Header
        title="Weekly rotation schedule"
        subject={isDefault ? 'Recurring week' : `Week of ${fmt(week)}`}
        meta={[
          { label: 'Days with rotations', value: days.filter((d) => d.schedule).length },
          { label: 'Schedules used', value: new Set(days.map((d) => d.schedule?.id).filter(Boolean)).size },
          ...(isDefault ? [] : [{ label: 'Ends', value: fmt(addDays(week, 4)) }]),
        ]}
        settings={settings}
      />
      <Section title="At a glance">
        <Table
          head={['Day', 'Schedule', 'Time', 'Rotations']}
          rows={days.map((d) => [
            `${DAY_LABELS[d.day]}${d.date ? `, ${shortDate(d.date)}` : ''}`,
            d.schedule?.name ?? 'No rotations',
            d.schedule ? formatRange({ start: d.schedule.startTime, end: d.schedule.endTime }, settings.timeFormat) : '',
            d.schedule ? rotationSlots(d.schedule.blocks).length : '',
          ])}
        />
        {settings.print.includeNotes && plan?.notes && <p className="mt-3 text-[12px] whitespace-pre-wrap text-[#526477]">{plan.notes}</p>}
      </Section>
      {days
        .filter((d) => d.schedule)
        .map((d, i) => (
          <Section key={d.day} title={`${DAY_LABELS[d.day]}${d.date ? `, ${fmt(d.date)}` : ''}: ${d.schedule!.name}`} breakBefore={i > 0 && rotationSlots(d.schedule!.blocks).length * d.schedule!.groupIds.length > 24}>
            <div className="avoid-break">
              <ScheduleGrid schedule={d.schedule!} all={all} settings={settings} showStudents={false} />
            </div>
          </Section>
        ))}
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ 3 Roster

function RosterReport({ all, groupId, settings }: { all: All; groupId?: string; settings: AppSettings }) {
  const groups = groupId ? all.groups.filter((g) => g.id === groupId) : all.groups;
  const station = (id?: string) => (id ? all.stations.find((s) => s.id === id)?.name : undefined);
  return (
    <>
      <Header
        title="Group roster"
        subject={groupId ? groups[0]?.name ?? 'Group' : 'All groups'}
        meta={[
          { label: 'Groups', value: groups.length },
          { label: 'Students', value: new Set(groups.flatMap((g) => g.studentIds)).size },
        ]}
        settings={settings}
      />
      {groups.length === 0 && <Empty>No groups yet.</Empty>}
      {groups.map((g) => {
        const members = all.students.filter((s) => g.studentIds.includes(s.id));
        return (
          <Section key={g.id} title={<span style={{ borderLeft: `4px solid ${g.color}`, paddingLeft: 8 }}>{g.name}</span>}>
            <p className="mb-2 text-[12px] text-[#526477]">
              {[g.subject, g.targetSkill && `Focus: ${g.targetSkill}`, station(g.preferredStationId) && `Preferred station: ${station(g.preferredStationId)}`, g.preferredMinutes && `${g.preferredMinutes} min`].filter(Boolean).join(' · ') || 'No details recorded.'}
            </p>
            {members.length === 0 ? (
              <Empty>No students in this group.</Empty>
            ) : (
              <Table
                head={['#', 'Student', 'Grade', 'Student ID', 'Status', ...(settings.print.includeNotes ? ['Notes'] : [])]}
                rows={members.map((s, i) => [i + 1, settings.print.showStudentNames ? fullName(s) : `Student ${i + 1}`, s.grade, s.studentCode ?? '', s.status === 'active' ? 'Active' : 'Archived', ...(settings.print.includeNotes ? [s.notes ?? ''] : [])])}
              />
            )}
            {settings.print.includeNotes && g.notes && <p className="mt-2 text-[12px] text-[#526477]">Notes: {g.notes}</p>}
          </Section>
        );
      })}
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ 4 Participation

function ParticipationReport({ all, range, groupId, settings }: { all: All; range: { from?: string; to?: string }; groupId?: string; settings: AppSettings }) {
  const { fmt } = useSettings();
  const parts = participationByStudent(all.sessions, range.from, range.to);
  const group = groupId ? all.groups.find((g) => g.id === groupId) : undefined;
  const students = all.students.filter((s) => (group ? group.studentIds.includes(s.id) : parts.has(s.id) || s.status === 'active'));
  const totals = { completed: 0, absent: 0, missed: 0, rescheduled: 0, notRecorded: 0 };
  for (const s of students) {
    const p = parts.get(s.id);
    if (!p) continue;
    totals.completed += p.completed;
    totals.absent += p.absent;
    totals.missed += p.missed;
    totals.rescheduled += p.rescheduled;
    totals.notRecorded += p.notRecorded;
  }
  return (
    <>
      <Header
        title="Student participation"
        subject={group ? group.name : 'All students'}
        meta={[
          { label: 'Period', value: periodLabel(fmt, range) },
          { label: 'Completed', value: totals.completed },
          { label: 'Absent / missed', value: `${totals.absent} / ${totals.missed}` },
          { label: 'Rescheduled', value: totals.rescheduled },
        ]}
        settings={settings}
      />
      <Section title="By student">
        {students.length === 0 ? (
          <Empty>No students.</Empty>
        ) : (
          <Table
            head={['Student', 'Grade', 'Rotations', 'Completed', 'Absent', 'Missed', 'Resched.', 'Not rec.', 'Rate', 'Minutes']}
            align={['left', 'left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'right']}
            rows={students.map((s, i) => {
              const p = parts.get(s.id);
              const rate = completionRate(p);
              return [settings.print.showStudentNames ? fullName(s) : `Student ${i + 1}`, s.grade, p?.scheduled ?? 0, p?.completed ?? 0, p?.absent ?? 0, p?.missed ?? 0, p?.rescheduled ?? 0, p?.notRecorded ?? 0, rate === null ? '—' : `${rate}%`, p?.minutes ?? 0];
            })}
          />
        )}
        <p className="mt-2 text-[11px] text-[#7B858D]">Rate = completed ÷ (completed + absent + missed). Rescheduled and not-recorded rotations are not counted in the rate.</p>
      </Section>
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ 5 Station usage

function StationReport({ all, range, settings }: { all: All; range: { from?: string; to?: string }; settings: AppSettings }) {
  const { fmt } = useSettings();
  const usage = stationUsage(all.sessions, range.from, range.to);
  const max = Math.max(1, ...usage.map((u) => u.sessions));
  const planned = all.stations.map((st) => {
    let perWeek = 0;
    for (const s of all.schedules) perWeek += s.assignments.filter((a) => a.stationId === st.id && s.groupIds.includes(a.groupId)).length * s.days.length;
    return { st, perWeek };
  });
  return (
    <>
      <Header
        title="Station usage"
        subject="Stations"
        meta={[
          { label: 'Period', value: periodLabel(fmt, range) },
          { label: 'Stations used', value: usage.length },
          { label: 'Recorded rotations', value: usage.reduce((n, u) => n + u.sessions, 0) },
        ]}
        settings={settings}
      />
      <Section title="Recorded use">
        {usage.length === 0 ? (
          <Empty>No rotations recorded in this period.</Empty>
        ) : (
          <Table
            head={['Station', 'Rotations', '', 'Groups', 'Student visits (completed)', 'Minutes']}
            align={['left', 'right', 'left', 'right', 'right', 'right']}
            rows={usage.map((u) => [
              u.name,
              u.sessions,
              <span key="bar" className="block h-2.5 rounded-sm bg-[#6C8FB3]" style={{ width: `${Math.max(4, (u.sessions / max) * 120)}px` }} aria-hidden />,
              u.groups.size,
              u.studentVisits,
              u.minutes,
            ])}
          />
        )}
      </Section>
      <Section title="Planned use per week (from saved schedules)">
        {planned.length === 0 ? (
          <Empty>No stations yet.</Empty>
        ) : (
          <Table
            head={['Station', 'Type', 'Capacity', 'Group visits per week', 'Status']}
            align={['left', 'left', 'right', 'right', 'left']}
            rows={planned.map(({ st, perWeek }) => [st.name, st.teacherLed ? 'Teacher-led' : st.type.replace('-', ' '), st.capacity, perWeek, st.active ? 'Active' : 'Inactive'])}
          />
        )}
        <p className="mt-2 text-[11px] text-[#7B858D]">Group visits per week = group-rotation assignments in each schedule × the number of days that schedule is set to run.</p>
      </Section>
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ 6 Missed

function MissedReport({ all, range, settings }: { all: All; range: { from?: string; to?: string }; settings: AppSettings }) {
  const { fmt } = useSettings();
  const entries = missedEntries(all.sessions, range.from, range.to);
  const name = (id: string, i: number) => {
    const s = all.students.find((x) => x.id === id);
    return settings.print.showStudentNames ? (s ? fullName(s) : 'Deleted student') : `Student ${i + 1}`;
  };
  return (
    <>
      <Header
        title="Missed rotations"
        subject="Follow-up list"
        meta={[
          { label: 'Period', value: periodLabel(fmt, range) },
          { label: 'Absent', value: entries.filter((e) => e.status === 'absent').length },
          { label: 'Missed', value: entries.filter((e) => e.status === 'missed').length },
          { label: 'Students', value: new Set(entries.map((e) => e.studentId)).size },
        ]}
        settings={settings}
      />
      <Section title="Absent and missed (not yet rescheduled)">
        {entries.length === 0 ? (
          <Empty>No absent or missed rotations in this period.</Empty>
        ) : (
          <Table
            head={['Date', 'Student', 'Status', 'Rotation', 'Group', 'Station', ...(settings.print.includeNotes ? ['Note'] : []), 'Made up']}
            rows={entries.map((e, i) => [fmt(e.record.date), name(e.studentId, i), statusLabel(e.status), `${e.record.rotationLabel} (${formatRange({ start: e.record.startTime, end: e.record.endTime }, settings.timeFormat)})`, e.record.groupName, e.record.stationName, ...(settings.print.includeNotes ? [e.note ?? ''] : []), '☐'])}
          />
        )}
      </Section>
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ 7 Sessions

function SessionReport({ all, range, groupId, settings }: { all: All; range: { from?: string; to?: string }; groupId?: string; settings: AppSettings }) {
  const { fmt } = useSettings();
  const group = groupId ? all.groups.find((g) => g.id === groupId) : undefined;
  const rows = useMemo(
    () =>
      all.sessions
        .filter((r) => inRange(r.date, range.from, range.to) && (!group || r.groupId === group.id || r.groupName === group.name))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.groupName.localeCompare(b.groupName)),
    [all.sessions, range.from, range.to, group],
  );
  const count = (r: SessionRecord, s: string | null) => r.students.filter((p) => p.status === s).length;
  return (
    <>
      <Header
        title="Session history"
        subject={group ? group.name : 'All groups'}
        meta={[
          { label: 'Period', value: periodLabel(fmt, range) },
          { label: 'Rotations', value: rows.length },
          { label: 'Minutes', value: rows.reduce((n, r) => n + r.durationMinutes, 0) },
          { label: 'Days', value: new Set(rows.map((r) => r.date)).size },
        ]}
        settings={settings}
      />
      <Section title="Recorded rotations">
        {rows.length === 0 ? (
          <Empty>No rotations recorded in this period.</Empty>
        ) : (
          <Table
            head={['Date', 'Rotation', 'Group', 'Station', 'Done', 'Abs.', 'Miss.', 'Resch.', ...(settings.print.includeNotes ? ['Notes'] : [])]}
            align={['left', 'left', 'left', 'left', 'right', 'right', 'right', 'right', 'left']}
            rows={rows.map((r) => [
              fmt(r.date),
              `${r.rotationLabel} (${formatRange({ start: r.startTime, end: r.endTime }, settings.timeFormat)})`,
              r.groupName,
              r.stationName,
              count(r, 'completed'),
              count(r, 'absent'),
              count(r, 'missed'),
              count(r, 'rescheduled'),
              ...(settings.print.includeNotes ? [r.notes ?? ''] : []),
            ])}
          />
        )}
      </Section>
      <Footer />
    </>
  );
}

