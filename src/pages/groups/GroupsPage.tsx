import { useState } from 'react';
import { Copy, Pencil, Plus, Printer, Trash2, UsersRound } from 'lucide-react';
import { useGroups, useSchedules, useStations, useStudents } from '../../app/data';
import { useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Button, EmptyState, IconButton, PageHeader, SampleBadge, SearchInput, Spinner } from '../../components/ui';
import { ColorDot } from '../../components/domain';
import { GroupForm } from './GroupForm';
import { deleteGroup, duplicateGroup } from '../../lib/repo';
import type { Group } from '../../lib/types';

export function GroupsPage({ query }: { query: URLSearchParams }) {
  const groups = useGroups();
  const students = useStudents();
  const stations = useStations();
  const schedules = useSchedules();
  const { toast, confirm } = useUi();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Group | null>(null);
  const creating = query.get('new') === '1';
  if (!groups || !students || !stations || !schedules) return <Spinner />;
  const active = new Set(students.filter((s) => s.status === 'active').map((s) => s.id));
  const q = search.trim().toLowerCase();
  const list = groups.filter((g) => !q || `${g.name} ${g.subject ?? ''} ${g.targetSkill ?? ''}`.toLowerCase().includes(q));

  const remove = async (g: Group) => {
    const used = schedules.filter((s) => s.groupIds.includes(g.id));
    const ok = await confirm({
      title: `Delete ${g.name}?`,
      message: (
        <>
          The group is removed{used.length ? <> from {used.length} schedule{used.length === 1 ? '' : 's'} ({used.map((s) => s.name).join(', ')})</> : null}. Students are not deleted, and recorded session history keeps the group's name.
        </>
      ),
      confirmLabel: 'Delete group',
      tone: 'danger',
    });
    if (!ok) return;
    await deleteGroup(g.id);
    toast('Group deleted');
  };

  return (
    <div>
      <PageHeader
        title="Groups"
        description="Instructional groups that rotate together. A student can belong to more than one group."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => navigate('/groups?new=1')}>
            Create group
          </Button>
        }
      />
      {groups.length > 0 && <SearchInput value={search} onChange={setSearch} placeholder="Search groups" className="mb-4 w-full sm:w-72" label="Search groups" />}
      {!groups.length ? (
        <div className="card">
          <EmptyState icon={UsersRound} title="No groups yet" action={<Button variant="primary" icon={Plus} onClick={() => navigate('/groups?new=1')}>Create group</Button>}>
            Create groups such as Blue Group or Math Intervention, then add students to them.
          </EmptyState>
        </div>
      ) : !list.length ? (
        <div className="card">
          <EmptyState compact icon={UsersRound} title="No groups match" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((g) => {
            const n = g.studentIds.filter((id) => active.has(id)).length;
            const pref = stations.find((s) => s.id === g.preferredStationId);
            return (
              <div key={g.id} className="card flex flex-col overflow-hidden">
                <div className="h-1.5" style={{ background: g.color }} aria-hidden />
                <div className="flex-1 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <a href={`#/groups/${g.id}`} className="flex min-w-0 items-center gap-2 hover:underline">
                      <ColorDot color={g.color} size={12} />
                      <span className="truncate text-[15px] font-semibold text-heading">{g.name}</span>
                    </a>
                    {g.isSample && <SampleBadge />}
                  </div>
                  <p className="mt-1 text-[13px] text-muted">
                    {n} active student{n === 1 ? '' : 's'}
                    {g.subject ? ` · ${g.subject}` : ''}
                  </p>
                  {g.targetSkill && <p className="mt-2 text-[13px] text-ink">Focus: {g.targetSkill}</p>}
                  {pref && <p className="mt-1 text-[12.5px] text-soft">Preferred station: {pref.name}</p>}
                </div>
                <div className="flex items-center gap-0.5 border-t border-line px-2 py-1.5">
                  <a href={`#/groups/${g.id}`} className="mr-auto rounded px-2 py-1 text-[13px] font-medium text-blue-ink hover:bg-surface-3">
                    View roster
                  </a>
                  <IconButton icon={Printer} label={`Print ${g.name} roster`} onClick={() => navigate(`/reports?type=roster&group=${g.id}`)} />
                  <IconButton icon={Pencil} label={`Edit ${g.name}`} onClick={() => setEditing(g)} />
                  <IconButton icon={Copy} label={`Duplicate ${g.name}`} onClick={async () => { const c = await duplicateGroup(g.id); toast(`Created ${c.name}`); }} />
                  <IconButton icon={Trash2} label={`Delete ${g.name}`} onClick={() => remove(g)} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      {creating && <GroupForm onClose={(saved) => navigate(saved ? `/groups/${saved.id}` : '/groups', { replace: true })} />}
      {editing && <GroupForm group={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
