// Session history: every recorded rotation, with search, filters, editing,
// CSV export and a review list of absent and missed students.
import { useMemo, useState } from 'react';
import { CalendarClock, ClipboardCheck, Download, History, Pencil, RotateCw, Trash2 } from 'lucide-react';
import { useEngineData, useSchedules, useSessions } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { deleteSessionRecord, fullName, updateSessionRecord } from '../../lib/repo';
import { missedEntries, statusLabel } from '../../lib/insights';
import { sessionsCsv } from '../../lib/exports';
import { downloadText } from '../../lib/download';
import { inRange, isValidISODate, todayISO } from '../../lib/dates';
import { PARTICIPATION_STATUSES, type ParticipationStatus, type SessionRecord, type Student } from '../../lib/types';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, Modal, PageHeader, SearchInput, Select, Spinner, Tabs, Textarea, cx, useFieldId } from '../../components/ui';
import { StatusBadge } from '../../components/domain';

const PAGE = 50;

export function HistoryPage({ query }: { query: URLSearchParams }) {
  const sessions = useSessions();
  const schedules = useSchedules();
  const data = useEngineData();
  const { settings, fmt, range } = useSettings();
  const { toast, confirm } = useUi();
  const tab = query.get('tab') === 'missed' ? 'missed' : 'sessions';
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState(query.get('from') ?? '');
  const [to, setTo] = useState(query.get('to') ?? '');
  const [groupName, setGroupName] = useState(query.get('group') ?? '');
  const [stationName, setStationName] = useState('');
  const [status, setStatus] = useState<ParticipationStatus | 'not-recorded' | ''>('');
  const [studentId, setStudentId] = useState(query.get('student') ?? '');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<SessionRecord | null>(null);
  const ids = { from: useFieldId(), to: useFieldId(), group: useFieldId(), station: useFieldId(), status: useFieldId(), student: useFieldId() };

  const studentName = useMemo(() => new Map((data?.students ?? []).map((s) => [s.id, fullName(s)])), [data?.students]);

  const filtered = useMemo(() => {
    if (!sessions) return [];
    const q = search.trim().toLowerCase();
    return sessions.filter((r) => {
      if (!inRange(r.date, from || undefined, to || undefined)) return false;
      if (groupName && r.groupName !== groupName) return false;
      if (stationName && r.stationName !== stationName) return false;
      if (studentId && !r.students.some((p) => p.studentId === studentId)) return false;
      if (status) {
        const want = status === 'not-recorded' ? null : status;
        if (!r.students.some((p) => p.status === want && (!studentId || p.studentId === studentId))) return false;
      }
      if (q) {
        const hay = [r.groupName, r.stationName, r.scheduleName, r.rotationLabel, r.notes ?? '', r.date, ...r.students.map((p) => studentName.get(p.studentId) ?? '')].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, search, from, to, groupName, stationName, status, studentId, studentName]);

  if (!sessions || !schedules || !data) return <Spinner />;

  const groupNames = [...new Set(sessions.map((r) => r.groupName))].sort();
  const stationNames = [...new Set(sessions.map((r) => r.stationName))].sort();
  const anyFilter = !!(search || from || to || groupName || stationName || status || studentId);
  const clear = () => {
    setSearch('');
    setFrom('');
    setTo('');
    setGroupName('');
    setStationName('');
    setStatus('');
    setStudentId('');
  };

  const exportCsv = () => {
    downloadText(sessionsCsv(filtered, data.students, settings.timeFormat), `Session-History-${todayISO()}.csv`, 'text/csv');
  };

  const remove = async (r: SessionRecord) => {
    if (!(await confirm({ title: 'Delete this record?', message: `${r.groupName} at ${r.stationName}, ${r.rotationLabel} on ${fmt(r.date)}. This cannot be undone.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    await deleteSessionRecord(r.id);
    toast('Record deleted.');
  };

  return (
    <div>
      <PageHeader
        title="Session History"
        description="Every rotation you have recorded. Records are saved only when you confirm participation."
        actions={
          <>
            <Button icon={Download} onClick={exportCsv} disabled={!filtered.length}>
              Export CSV
            </Button>
            <Button variant="primary" icon={ClipboardCheck} onClick={() => navigate('/history/record')}>
              Record participation
            </Button>
          </>
        }
      />
      <div className="mb-5">
        <Tabs
          label="History views"
          value={tab}
          onChange={(v) => navigate(v === 'missed' ? '/history?tab=missed' : '/history', { replace: true })}
          tabs={[
            { value: 'sessions', label: 'Sessions', count: sessions.length },
            { value: 'missed', label: 'Missed rotations', count: missedEntries(sessions).length },
          ]}
        />
      </div>

      {sessions.length === 0 ? (
        <EmptyState icon={History} title="No sessions recorded yet" action={<Button variant="primary" onClick={() => navigate('/history/record')}>Record participation</Button>}>
          After running rotations, record who completed each one. Records appear here.
        </EmptyState>
      ) : tab === 'missed' ? (
        <MissedReview sessions={sessions} students={data.students} />
      ) : (
        <>
          <Card className="mb-5">
            <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-7">
              <SearchInput value={search} onChange={setSearch} placeholder="Search group, station, student, notes" label="Search sessions" className="md:col-span-3 xl:col-span-2 xl:self-end" />
              <Field label="From" htmlFor={ids.from}>
                <Input id={ids.from} type="date" value={from} onChange={(e) => setFrom(isValidISODate(e.target.value) ? e.target.value : '')} />
              </Field>
              <Field label="To" htmlFor={ids.to}>
                <Input id={ids.to} type="date" value={to} onChange={(e) => setTo(isValidISODate(e.target.value) ? e.target.value : '')} />
              </Field>
              <Field label="Group" htmlFor={ids.group}>
                <Select id={ids.group} value={groupName} onChange={(e) => setGroupName(e.target.value)}>
                  <option value="">All groups</option>
                  {groupNames.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Station" htmlFor={ids.station}>
                <Select id={ids.station} value={stationName} onChange={(e) => setStationName(e.target.value)}>
                  <option value="">All stations</option>
                  {stationNames.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Status" htmlFor={ids.status}>
                <Select id={ids.status} value={status} onChange={(e) => setStatus(e.target.value as ParticipationStatus)}>
                  <option value="">Any status</option>
                  {PARTICIPATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {statusLabel(s)}
                    </option>
                  ))}
                  <option value="not-recorded">Not recorded</option>
                </Select>
              </Field>
              <Field label="Student" htmlFor={ids.student} className="md:col-span-2 xl:col-span-2">
                <Select id={ids.student} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                  <option value="">All students</option>
                  {data.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {fullName(s)}
                      {s.status === 'archived' ? ' (archived)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="mt-3 flex items-center justify-between text-[13px] text-muted">
              <span aria-live="polite">
                {filtered.length} of {sessions.length} records
              </span>
              {anyFilter && (
                <Button size="sm" variant="ghost" onClick={clear}>
                  Clear filters
                </Button>
              )}
            </div>
          </Card>

          {filtered.length === 0 ? (
            <EmptyState icon={History} title="No records match" compact>
              Try a wider date range or clear the filters.
            </EmptyState>
          ) : (
            <Card bodyClassName="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-left text-[12px] font-semibold text-muted uppercase">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Rotation</th>
                      <th className="px-3 py-2.5">Group</th>
                      <th className="px-3 py-2.5">Station</th>
                      <th className="px-3 py-2.5">Participation</th>
                      <th className="px-3 py-2.5">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, limit).map((r) => {
                      const counts = countStatuses(r);
                      return (
                        <tr key={r.id} className="border-t border-line align-top">
                          <td className="px-4 py-2.5 whitespace-nowrap">{fmt(r.date)}</td>
                          <td className="px-3 py-2.5">
                            <span className="block">{r.rotationLabel}</span>
                            <span className="text-[12px] text-muted">
                              {range({ start: r.startTime, end: r.endTime })} · {r.scheduleName}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">{r.groupName}</td>
                          <td className="px-3 py-2.5">{r.stationName}</td>
                          <td className="px-3 py-2.5">
                            <span className="flex flex-wrap gap-1">
                              {counts.map(([s, n]) => (
                                <Badge key={String(s)} tone={s === 'completed' ? 'sage' : s === 'absent' ? 'red' : s === 'missed' ? 'amber' : s === 'rescheduled' ? 'blue' : 'neutral'}>
                                  {n} {statusLabel(s).toLowerCase()}
                                </Badge>
                              ))}
                            </span>
                            {r.notes && <span className="mt-1 block text-[12px] text-muted">{r.notes}</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <IconButton icon={Pencil} label={`Edit ${r.groupName} record on ${r.date}`} onClick={() => setEditing(r)} />
                            <IconButton icon={Trash2} label={`Delete ${r.groupName} record on ${r.date}`} onClick={() => remove(r)} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filtered.length > limit && (
                <div className="border-t border-line px-4 py-3 text-center">
                  <Button size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                    Show more ({filtered.length - limit} remaining)
                  </Button>
                </div>
              )}
            </Card>
          )}
        </>
      )}
      {editing && <EditRecord record={editing} students={data.students} onClose={() => setEditing(null)} />}
    </div>
  );
}

function countStatuses(r: SessionRecord): [ParticipationStatus | null, number][] {
  const m = new Map<ParticipationStatus | null, number>();
  for (const p of r.students) m.set(p.status, (m.get(p.status) ?? 0) + 1);
  const order: (ParticipationStatus | null)[] = [...PARTICIPATION_STATUSES, null];
  return order.filter((s) => m.has(s)).map((s) => [s, m.get(s)!]);
}

function EditRecord({ record, students, onClose }: { record: SessionRecord; students: Student[]; onClose: () => void }) {
  const { toast } = useUi();
  const [date, setDate] = useState(record.date);
  const [stationName, setStationName] = useState(record.stationName);
  const [notes, setNotes] = useState(record.notes ?? '');
  const [rows, setRows] = useState(record.students.map((p) => ({ ...p })));
  const ids = { date: useFieldId(), station: useFieldId(), notes: useFieldId() };
  const name = (id: string) => {
    const s = students.find((x) => x.id === id);
    return s ? fullName(s) : 'Deleted student';
  };
  const save = async () => {
    if (!isValidISODate(date)) return;
    await updateSessionRecord(record.id, { date, stationName: stationName.trim() || record.stationName, notes: notes.trim() || undefined, students: rows });
    toast('Record updated.');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${record.groupName} · ${record.rotationLabel}`}
      description={record.scheduleName}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!isValidISODate(date)}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Date" htmlFor={ids.date}>
          <Input id={ids.date} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Station" htmlFor={ids.station}>
          <Input id={ids.station} value={stationName} onChange={(e) => setStationName(e.target.value)} maxLength={80} />
        </Field>
      </div>
      <p className="label mt-4">Students</p>
      {rows.length === 0 && <p className="text-[13px] text-muted">No students in this record.</p>}
      <ul className="space-y-2">
        {rows.map((p, i) => (
          <li key={p.studentId} className="flex flex-wrap items-center gap-2">
            <span className="w-44 truncate text-sm">{name(p.studentId)}</span>
            <Select aria-label={`Status for ${name(p.studentId)}`} className="w-40" value={p.status ?? ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, status: (e.target.value || null) as ParticipationStatus | null } : x)))}>
              <option value="">Not recorded</option>
              {PARTICIPATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </Select>
            <Input aria-label={`Note for ${name(p.studentId)}`} className="min-w-40 flex-1" placeholder="Note" value={p.note ?? ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)))} />
          </li>
        ))}
      </ul>
      <Field label="Session notes" htmlFor={ids.notes} className="mt-4">
        <Textarea id={ids.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
      </Field>
    </Modal>
  );
}

function MissedReview({ sessions, students }: { sessions: SessionRecord[]; students: Student[] }) {
  const { fmt, range } = useSettings();
  const { toast } = useUi();
  const [from, setFrom] = useState('');
  const entries = missedEntries(sessions, from || undefined);
  const name = (id: string) => {
    const s = students.find((x) => x.id === id);
    return s ? fullName(s) : 'Deleted student';
  };
  const byStudent = new Map<string, number>();
  for (const e of entries) byStudent.set(e.studentId, (byStudent.get(e.studentId) ?? 0) + 1);
  const top = [...byStudent.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  const setStatus = async (r: SessionRecord, studentId: string, status: ParticipationStatus) => {
    await updateSessionRecord(r.id, { students: r.students.map((p) => (p.studentId === studentId ? { ...p, status } : p)) });
    toast(status === 'rescheduled' ? `${name(studentId)} marked rescheduled.` : 'Updated.');
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
      <Card
        title="Absent and missed rotations"
        description="Students who did not get a rotation. Mark one rescheduled once they make it up."
        bodyClassName="p-0"
        actions={
          <label className="flex items-center gap-2 text-[13px] text-muted">
            Since
            <Input type="date" className="h-8 w-40" value={from} onChange={(e) => setFrom(isValidISODate(e.target.value) ? e.target.value : '')} aria-label="Show missed rotations since" />
          </label>
        }
      >
        {entries.length === 0 ? (
          <EmptyState icon={CalendarClock} title="Nothing to make up" compact>
            No absent or missed rotations{from ? ' in this period' : ''}.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {entries.slice(0, 200).map((e) => (
              <li key={`${e.record.id}-${e.studentId}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-medium text-ink">
                    {name(e.studentId)} <StatusBadge status={e.status} />
                  </p>
                  <p className="text-[12.5px] text-muted">
                    {fmt(e.record.date)} · {e.record.rotationLabel} ({range({ start: e.record.startTime, end: e.record.endTime })}) · {e.record.groupName} at {e.record.stationName}
                  </p>
                  {e.note && <p className="text-[12.5px] text-soft">{e.note}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" icon={RotateCw} onClick={() => setStatus(e.record, e.studentId, 'rescheduled')}>
                    Mark rescheduled
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setStatus(e.record, e.studentId, 'completed')}>
                    Completed after all
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Most missed">
        {top.length === 0 ? (
          <p className="text-[13px] text-muted">No missed rotations.</p>
        ) : (
          <ul className="space-y-2">
            {top.map(([id, n]) => (
              <li key={id} className="flex items-center justify-between text-sm">
                <a className={cx('hover:underline', students.some((s) => s.id === id) ? 'text-ink' : 'text-muted')} href={`#/students/${id}`}>
                  {name(id)}
                </a>
                <Badge tone="amber">{n}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
