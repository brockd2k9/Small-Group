// Record participation for one date and schedule. Nothing is saved until the
// teacher selects statuses and confirms with Save.
import { useMemo, useState } from 'react';
import { CheckCheck, ClipboardCheck, Save } from 'lucide-react';
import { useEngineData, useSchedules, useSessions, useWeekPlans } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { addSessionRecords, fullName } from '../../lib/repo';
import { scheduleForDate } from '../../lib/plan';
import { rotationSlots } from '../../lib/scheduler';
import { durationMinutes } from '../../lib/time';
import { isValidISODate, todayISO } from '../../lib/dates';
import { statusLabel } from '../../lib/insights';
import { PARTICIPATION_STATUSES, type ParticipationStatus, type SessionRecord } from '../../lib/types';
import { Button, Card, EmptyState, Field, Input, Notice, PageHeader, Select, Spinner, cx, useFieldId } from '../../components/ui';
import { ColorDot, StatusBadge } from '../../components/domain';

type Draft = Record<string, { statuses: Record<string, ParticipationStatus | null>; notes: string }>;

const STATUS_STYLE: Record<ParticipationStatus, string> = {
  completed: 'border-sage bg-sage-soft text-sage-ink',
  absent: 'border-danger/50 bg-danger-soft text-danger-ink',
  missed: 'border-amber bg-amber-soft text-amber-ink',
  rescheduled: 'border-blue bg-blue-soft text-blue-ink',
};

export function RecordParticipation({ query }: { query: URLSearchParams }) {
  const schedules = useSchedules();
  const plans = useWeekPlans();
  const sessions = useSessions();
  const data = useEngineData();
  const { range, fmt } = useSettings();
  const { toast, confirm } = useUi();
  const qd = query.get('date');
  const date = qd && isValidISODate(qd) ? qd : todayISO();
  const planned = schedules && plans ? scheduleForDate(plans, schedules, date).schedule : null;
  const scheduleId = query.get('schedule') ?? planned?.id ?? '';
  const schedule = schedules?.find((s) => s.id === scheduleId);
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const ids = { date: useFieldId(), sched: useFieldId() };

  const rows = useMemo(() => {
    if (!schedule || !data) return [];
    return rotationSlots(schedule.blocks).flatMap((sl) =>
      schedule.groupIds
        .map((gid) => data.groups.find((g) => g.id === gid))
        .filter((g) => !!g)
        .map((g) => {
          const a = schedule.assignments.find((x) => x.groupId === g.id && x.blockId === sl.id);
          const station = a?.stationId ? data.stations.find((s) => s.id === a.stationId) : undefined;
          const students = data.students.filter((s) => s.status === 'active' && g.studentIds.includes(s.id));
          const existing = sessions?.find((r) => r.date === date && r.scheduleId === schedule.id && r.blockId === sl.id && r.groupId === g.id);
          return { key: `${sl.id}|${g.id}`, slot: sl, group: g, station, students, existing };
        }),
    );
  }, [schedule, data, sessions, date]);

  if (!schedules || !plans || !sessions || !data) return <Spinner />;

  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(query);
    q.set(k, v);
    if (k === 'date') q.delete('schedule');
    navigate(`/history/record?${q.toString()}`, { replace: true });
  };

  const setStatus = (rowKey: string, studentId: string, status: ParticipationStatus | null) =>
    setDraft((d) => ({ ...d, [rowKey]: { notes: d[rowKey]?.notes ?? '', statuses: { ...(d[rowKey]?.statuses ?? {}), [studentId]: status } } }));
  const setRowAll = (rowKey: string, studentIds: string[], status: ParticipationStatus) =>
    setDraft((d) => ({ ...d, [rowKey]: { notes: d[rowKey]?.notes ?? '', statuses: { ...(d[rowKey]?.statuses ?? {}), ...Object.fromEntries(studentIds.map((id) => [id, status])) } } }));

  const open = rows.filter((r) => !r.existing);
  const touched = open.filter((r) => Object.values(draft[r.key]?.statuses ?? {}).some((s) => s !== null) || draft[r.key]?.notes.trim());

  const markRemainingCompleted = async () => {
    const unset = open.reduce((n, r) => n + r.students.filter((s) => !draft[r.key]?.statuses[s.id]).length, 0);
    if (!unset) return;
    if (!(await confirm({ title: 'Mark the rest as completed?', message: `${unset} student entr${unset === 1 ? 'y' : 'ies'} with no status will be marked Completed. Check absences first. Nothing is saved until you select Save.`, confirmLabel: 'Mark completed' }))) return;
    setDraft((d) => {
      const next = { ...d };
      for (const r of open) {
        const cur = next[r.key] ?? { notes: '', statuses: {} };
        next[r.key] = { ...cur, statuses: { ...Object.fromEntries(r.students.map((s) => [s.id, 'completed' as ParticipationStatus])), ...Object.fromEntries(Object.entries(cur.statuses).filter(([, v]) => v)) } };
      }
      return next;
    });
  };

  const save = async () => {
    if (!schedule || !touched.length) return;
    setSaving(true);
    try {
      const recs: Omit<SessionRecord, 'id' | 'createdAt' | 'updatedAt'>[] = touched.map((r) => ({
        date,
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        groupId: r.group.id,
        groupName: r.group.name,
        stationId: r.station?.id ?? null,
        stationName: r.station?.name ?? 'No station',
        blockId: r.slot.id,
        rotationLabel: r.slot.label,
        startTime: r.slot.start,
        endTime: r.slot.end,
        durationMinutes: durationMinutes(r.slot),
        students: r.students.map((s) => ({ studentId: s.id, status: draft[r.key]?.statuses[s.id] ?? null })),
        notes: draft[r.key]?.notes.trim() || undefined,
        source: 'live',
      }));
      await addSessionRecords(recs);
      setDraft({});
      toast(`${recs.length} rotation record${recs.length === 1 ? '' : 's'} saved.`);
    } catch (e) {
      toast(`Could not save: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Session History', href: '#/history' }, { label: 'Record participation' }]}
        title="Record participation"
        description="Choose a status for each student. Only rotations you mark are saved; nothing is recorded automatically."
      />
      <Card className="mb-5">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Date" htmlFor={ids.date}>
            <Input id={ids.date} type="date" value={date} onChange={(e) => isValidISODate(e.target.value) && setParam('date', e.target.value)} />
          </Field>
          <Field label="Schedule" htmlFor={ids.sched} hint={planned ? `Planned for ${fmt(date)}: ${planned.name}` : undefined}>
            <Select id={ids.sched} value={scheduleId} onChange={(e) => setParam('schedule', e.target.value)}>
              <option value="">Choose a schedule…</option>
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {!schedule ? (
        <EmptyState icon={ClipboardCheck} title="Choose a schedule">
          Pick the schedule that ran on this date.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Nothing to record">
          This schedule has no rotations or groups.
        </EmptyState>
      ) : (
        <>
          {rows.length > open.length && (
            <div className="mb-4">
              <Notice tone="blue">
                {rows.length - open.length} rotation{rows.length - open.length === 1 ? ' is' : 's are'} already recorded for this date and shown read-only. Edit them in{' '}
                <a className="font-medium underline" href={`#/history?from=${date}&to=${date}`}>
                  Session History
                </a>
                .
              </Notice>
            </div>
          )}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button icon={CheckCheck} onClick={markRemainingCompleted} disabled={!open.length}>
              Mark everyone not yet set as completed
            </Button>
            <span className="ml-auto text-[13px] text-muted">{touched.length} of {open.length} rotations ready to save</span>
            <Button variant="primary" icon={Save} onClick={save} disabled={!touched.length || saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
          <div className="space-y-4">
            {rotationSlots(schedule.blocks).map((sl) => (
              <Card key={sl.id} title={sl.label} description={range(sl)} bodyClassName="p-0">
                <ul className="divide-y divide-line">
                  {rows
                    .filter((r) => r.slot.id === sl.id)
                    .map((r) => (
                      <li key={r.key} className="px-5 py-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 font-semibold text-heading">
                            <ColorDot color={r.group.color} /> {r.group.name} <span className="font-normal text-muted">at {r.station?.name ?? 'no station'}</span>
                          </p>
                          {!r.existing && r.students.length > 0 && (
                            <Button size="sm" variant="ghost" onClick={() => setRowAll(r.key, r.students.map((s) => s.id), 'completed')}>
                              All completed
                            </Button>
                          )}
                        </div>
                        {r.existing ? (
                          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                            {r.existing.students.map((p) => (
                              <li key={p.studentId} className="flex items-center gap-1.5">
                                {data.students.find((s) => s.id === p.studentId)?.firstName ?? 'Deleted student'} <StatusBadge status={p.status} />
                              </li>
                            ))}
                          </ul>
                        ) : r.students.length === 0 ? (
                          <p className="text-[13px] text-muted">No active students in this group.</p>
                        ) : (
                          <>
                            <ul className="space-y-1.5">
                              {r.students.map((s) => {
                                const cur = draft[r.key]?.statuses[s.id] ?? null;
                                return (
                                  <li key={s.id} className="flex flex-wrap items-center gap-2">
                                    <span className="w-44 truncate text-sm text-ink">{fullName(s)}</span>
                                    <div role="radiogroup" aria-label={`Status for ${fullName(s)}`} className="flex flex-wrap gap-1">
                                      {PARTICIPATION_STATUSES.map((st) => (
                                        <button
                                          key={st}
                                          type="button"
                                          role="radio"
                                          aria-checked={cur === st}
                                          onClick={() => setStatus(r.key, s.id, cur === st ? null : st)}
                                          className={cx('rounded-md border px-2.5 py-1 text-[12.5px] font-medium', cur === st ? STATUS_STYLE[st] : 'border-line-strong bg-surface text-soft hover:bg-surface-3')}
                                        >
                                          {statusLabel(st)}
                                        </button>
                                      ))}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                            <Input
                              aria-label={`Notes for ${r.group.name}, ${sl.label}`}
                              className="mt-2"
                              placeholder="Notes (optional)"
                              value={draft[r.key]?.notes ?? ''}
                              maxLength={500}
                              onChange={(e) => setDraft((d) => ({ ...d, [r.key]: { statuses: d[r.key]?.statuses ?? {}, notes: e.target.value } }))}
                            />
                          </>
                        )}
                      </li>
                    ))}
                </ul>
              </Card>
            ))}
          </div>
          <div className="mt-5 flex justify-end">
            <Button variant="primary" icon={Save} onClick={save} disabled={!touched.length || saving}>
              {saving ? 'Saving…' : `Save ${touched.length || ''} record${touched.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
