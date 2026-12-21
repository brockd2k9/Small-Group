import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, ArchiveRestore, CalendarCheck2, FileText, Pencil, UserRound } from 'lucide-react';
import { db } from '../../lib/db';
import { useGroups, useSessions } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Badge, Button, Card, EmptyState, Input, KeyValue, PageHeader, ProgressBar, SampleBadge, Spinner, StatCard } from '../../components/ui';
import { GroupChip, StatusBadge } from '../../components/domain';
import { StudentForm } from './StudentForm';
import { completionRate, participationByStudent } from '../../lib/insights';
import { fullName, setStudentStatus } from '../../lib/repo';
import { NotFound } from '../NotFound';

export function StudentProfile({ id }: { id: string }) {
  const student = useLiveQuery(async () => (await db.students.get(id)) ?? null, [id]);
  const groups = useGroups();
  const sessions = useSessions();
  const { fmt, range } = useSettings();
  const { toast } = useUi();
  const [editing, setEditing] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  if (student === null) return <NotFound />;
  if (student === undefined || !groups || !sessions) return <Spinner />;
  const myGroups = groups.filter((g) => g.studentIds.includes(id));
  const p = participationByStudent(sessions, from || undefined, to || undefined).get(id);
  const mine = sessions.filter((r) => r.students.some((x) => x.studentId === id) && (!from || r.date >= from) && (!to || r.date <= to));
  const rate = completionRate(p);
  const stations = p ? [...p.stations.entries()].sort((a, b) => b[1] - a[1]) : [];
  const maxStation = Math.max(1, ...stations.map((s) => s[1]));

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Students', href: '#/students' }, { label: fullName(student) }]}
        title={
          <span className="flex items-center gap-2">
            {fullName(student)} {student.isSample && <SampleBadge />} {student.status === 'archived' && <Badge>Archived</Badge>}
          </span>
        }
        description={`Grade ${student.grade}${student.studentCode ? ` · ID ${student.studentCode}` : ''}`}
        actions={
          <>
            <Button icon={FileText} onClick={() => navigate(`/reports?type=participation&student=${id}`)}>
              Participation report
            </Button>
            {student.status === 'active' ? (
              <Button icon={Archive} onClick={async () => { await setStudentStatus(id, 'archived'); toast('Student archived'); }}>
                Archive
              </Button>
            ) : (
              <Button icon={ArchiveRestore} onClick={async () => { await setStudentStatus(id, 'active'); toast('Student restored'); }}>
                Restore
              </Button>
            )}
            <Button variant="primary" icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Details">
          <KeyValue
            cols={1}
            items={[
              { label: 'Groups', value: myGroups.length ? <span className="flex flex-wrap gap-1">{myGroups.map((g) => <GroupChip key={g.id} group={g} href={`#/groups/${g.id}`} />)}</span> : <span className="text-amber-ink">Not in a group</span> },
              { label: 'Notes', value: student.notes },
              { label: 'Last session', value: p?.lastDate ? fmt(p.lastDate) : '' },
            ]}
          />
        </Card>
        <div className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-[13px] text-soft">
              From
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-auto" />
            </label>
            <label className="text-[13px] text-soft">
              To
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 w-auto" />
            </label>
            {(from || to) && (
              <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo(''); }}>
                Clear dates
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Scheduled" value={p?.scheduled ?? 0} icon={CalendarCheck2} hint="Recorded rotations" />
            <StatCard label="Completed" value={p?.completed ?? 0} icon={CalendarCheck2} tone="sage" hint={rate === null ? 'No attendance yet' : `${rate}% of attended or missed`} />
            <StatCard label="Missed or absent" value={(p?.missed ?? 0) + (p?.absent ?? 0)} icon={UserRound} tone={(p?.missed ?? 0) + (p?.absent ?? 0) ? 'amber' : 'neutral'} hint={`${p?.absent ?? 0} absent · ${p?.missed ?? 0} missed`} />
            <StatCard label="Rescheduled" value={p?.rescheduled ?? 0} icon={CalendarCheck2} tone="blue" />
          </div>
          <Card title="Assigned stations" description="Completed rotations by station">
            {stations.length ? (
              <ul className="space-y-2.5">
                {stations.map(([name, n]) => (
                  <li key={name} className="grid grid-cols-[160px_1fr_40px] items-center gap-3 text-[13px]">
                    <span className="truncate text-ink">{name}</span>
                    <ProgressBar value={(n / maxStation) * 100} label={`${name}: ${n}`} tone="blue" />
                    <span className="text-right tabular-nums text-soft">{n}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">No completed rotations recorded yet.</p>
            )}
          </Card>
        </div>
      </div>

      <Card className="mt-6" title="Session history" bodyClassName="p-0">
        {mine.length ? (
          <div className="overflow-x-auto scroll-thin">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Rotation</th>
                  <th>Group</th>
                  <th>Station</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {mine.slice(0, 200).map((r) => {
                  const me = r.students.find((x) => x.studentId === id)!;
                  return (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap">{fmt(r.date)}</td>
                      <td className="whitespace-nowrap text-soft">
                        {r.rotationLabel} · {range({ start: r.startTime, end: r.endTime })}
                      </td>
                      <td>{r.groupName}</td>
                      <td>{r.stationName}</td>
                      <td>
                        <StatusBadge status={me.status} />
                        {me.note && <span className="ml-2 text-[12px] text-muted">{me.note}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState compact icon={CalendarCheck2} title="No recorded sessions">
            Sessions appear here after you record participation at the end of live rotations or in Session History.
          </EmptyState>
        )}
      </Card>
      {editing && <StudentForm open student={student} onClose={() => setEditing(false)} />}
    </div>
  );
}
