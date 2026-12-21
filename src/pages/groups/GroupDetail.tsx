import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Printer, UserMinus, UserPlus, Users } from 'lucide-react';
import { db } from '../../lib/db';
import { useGroups, useSchedules, useSessions, useStations, useStudents } from '../../app/data';
import { useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Avatar, Badge, Button, Card, Checkbox, EmptyState, IconButton, KeyValue, Modal, PageHeader, SampleBadge, SearchInput, Spinner } from '../../components/ui';
import { ColorDot } from '../../components/domain';
import { GroupForm } from './GroupForm';
import { addStudentsToGroup, fullName, removeStudentFromGroup } from '../../lib/repo';
import { completionRate, participationByStudent } from '../../lib/insights';
import { NotFound } from '../NotFound';
import { formatDays } from '../../lib/time';

export function GroupDetail({ id }: { id: string }) {
  const group = useLiveQuery(async () => (await db.groups.get(id)) ?? null, [id]);
  const students = useStudents();
  const stations = useStations();
  const schedules = useSchedules();
  const sessions = useSessions();
  const groups = useGroups();
  const { toast } = useUi();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  if (group === null) return <NotFound />;
  if (!group || !students || !stations || !schedules || !sessions || !groups) return <Spinner />;
  const members = group.studentIds.map((sid) => students.find((s) => s.id === sid)).filter((s): s is NonNullable<typeof s> => !!s);
  const part = participationByStudent(sessions.filter((r) => r.groupId === id));
  const usedIn = schedules.filter((s) => s.groupIds.includes(id));

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Groups', href: '#/groups' }, { label: group.name }]}
        title={
          <span className="flex items-center gap-2">
            <ColorDot color={group.color} size={14} /> {group.name} {group.isSample && <SampleBadge />}
          </span>
        }
        description={[group.subject, group.targetSkill && `Focus: ${group.targetSkill}`].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Button icon={Printer} onClick={() => navigate(`/reports?type=roster&group=${id}`)}>
              Print roster
            </Button>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              Edit group
            </Button>
            <Button variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>
              Add students
            </Button>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title={`Roster (${members.length})`} className="lg:col-span-2" bodyClassName="p-0">
          {members.length ? (
            <table className="table-base">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Grade</th>
                  <th>Other groups</th>
                  <th>Completed here</th>
                  <th className="w-px">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((s) => {
                  const p = part.get(s.id);
                  const other = groups.filter((g) => g.id !== id && g.studentIds.includes(s.id));
                  const rate = completionRate(p);
                  return (
                    <tr key={s.id}>
                      <td>
                        <a href={`#/students/${s.id}`} className="flex items-center gap-2.5 hover:underline">
                          <Avatar text={(s.firstName[0] ?? '') + (s.lastName[0] ?? '')} sample={s.isSample} />
                          <span className="font-medium text-heading">{fullName(s)}</span>
                          {s.status === 'archived' && <Badge>Archived</Badge>}
                        </a>
                      </td>
                      <td className="text-soft">{s.grade}</td>
                      <td className="text-[13px] text-soft">{other.map((g) => g.name).join(', ') || '—'}</td>
                      <td className="text-[13px] tabular-nums text-soft">{p ? `${p.completed} of ${p.scheduled}${rate !== null ? ` (${rate}%)` : ''}` : '—'}</td>
                      <td>
                        <IconButton icon={UserMinus} label={`Remove ${fullName(s)} from ${group.name}`} onClick={async () => { await removeStudentFromGroup(id, s.id); toast(`${s.firstName} removed from ${group.name}`, 'success', { label: 'Undo', run: () => addStudentsToGroup(id, [s.id]) }); }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <EmptyState icon={Users} title="No students in this group" action={<Button icon={UserPlus} onClick={() => setAdding(true)}>Add students</Button>} />
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Details">
            <KeyValue
              cols={1}
              items={[
                { label: 'Preferred station', value: stations.find((s) => s.id === group.preferredStationId)?.name },
                { label: 'Preferred session length', value: group.preferredMinutes ? `${group.preferredMinutes} minutes` : '' },
                { label: 'Notes', value: group.notes },
              ]}
            />
          </Card>
          <Card title="Used in schedules" bodyClassName="p-0">
            {usedIn.length ? (
              <ul className="divide-y divide-line">
                {usedIn.map((s) => (
                  <li key={s.id}>
                    <a className="block px-5 py-2.5 text-[13.5px] hover:bg-surface-2" href={`#/builder/${s.id}?step=grid`}>
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="block text-[12px] text-muted">{formatDays(s.days)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-muted">Not used in any schedule yet.</p>
            )}
          </Card>
        </div>
      </div>
      {editing && <GroupForm group={group} onClose={() => setEditing(false)} />}
      {adding && <AddStudents groupId={id} existing={group.studentIds} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddStudents({ groupId, existing, onClose }: { groupId: string; existing: string[]; onClose: () => void }) {
  const students = useStudents() ?? [];
  const { toast } = useUi();
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const available = students.filter((s) => s.status === 'active' && !existing.includes(s.id) && `${s.firstName} ${s.lastName}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Modal
      open
      onClose={onClose}
      title="Add students to group"
      description="Students already in this group are not listed, so nobody is added twice."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!picked.length} onClick={async () => { const n = await addStudentsToGroup(groupId, picked); toast(`${n} student${n === 1 ? '' : 's'} added`); onClose(); }}>
            Add {picked.length || ''}
          </Button>
        </>
      }
    >
      <SearchInput value={search} onChange={setSearch} placeholder="Find a student" className="mb-3" label="Find a student" />
      {available.length ? (
        <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2 scroll-thin">
          {available.map((s) => (
            <Checkbox key={s.id} checked={picked.includes(s.id)} onChange={(on) => setPicked((p) => (on ? [...p, s.id] : p.filter((x) => x !== s.id)))} label={fullName(s)} description={`Grade ${s.grade}`} />
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-muted">Every active student is already in this group, or no students match.</p>
      )}
    </Modal>
  );
}
