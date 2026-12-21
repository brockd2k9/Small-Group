import { useMemo, useState } from 'react';
import type { Group } from '../../lib/types';
import { saveGroup } from '../../lib/repo';
import { Button, Checkbox, Field, Input, Modal, SearchInput, Select, Textarea } from '../../components/ui';
import { ColorPicker } from '../../components/domain';
import { useGroups, useStations, useStudents } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { SUBJECTS } from '../../lib/defaults';

export function GroupForm({ group, onClose }: { group?: Group; onClose: (saved?: Group) => void }) {
  const { settings } = useSettings();
  const { toast } = useUi();
  const students = useStudents() ?? [];
  const stations = useStations() ?? [];
  const groups = useGroups() ?? [];
  const [form, setForm] = useState(() => ({
    name: group?.name ?? '',
    color: group?.color ?? settings.groupColors[groups.length % settings.groupColors.length],
    subject: group?.subject ?? '',
    targetSkill: group?.targetSkill ?? '',
    notes: group?.notes ?? '',
    preferredStationId: group?.preferredStationId ?? '',
    preferredMinutes: group?.preferredMinutes ? String(group.preferredMinutes) : '',
  }));
  const [members, setMembers] = useState<string[]>(group?.studentIds ?? []);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useMemo(() => students.filter((s) => s.status === 'active' || members.includes(s.id)), [students, members]);
  const shown = active.filter((s) => `${s.firstName} ${s.lastName}`.toLowerCase().includes(search.trim().toLowerCase()));
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.name.trim()) return setError('Group name is required.');
    setBusy(true);
    try {
      const saved = await saveGroup({ ...form, preferredMinutes: Number(form.preferredMinutes) || undefined, preferredStationId: form.preferredStationId || undefined, studentIds: members }, group?.id);
      toast(group ? 'Group updated' : `${saved.name} created`);
      onClose(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={() => onClose()}
      title={group ? 'Edit group' : 'Create group'}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {group ? 'Save group' : 'Create group'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Group name" required htmlFor="gf-name" error={error}>
          <Input id="gf-name" value={form.name} onChange={set('name')} placeholder="For example, Blue Group" maxLength={50} aria-invalid={!!error} />
        </Field>
        <Field label="Subject" htmlFor="gf-subject">
          <Input id="gf-subject" list="gf-subjects" value={form.subject} onChange={set('subject')} maxLength={40} />
          <datalist id="gf-subjects">
            {SUBJECTS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <div className="sm:col-span-2">
          <p className="label">Color</p>
          <ColorPicker value={form.color} onChange={(c) => setForm((f) => ({ ...f, color: c }))} colors={settings.groupColors} />
        </div>
        <Field label="Target skill" htmlFor="gf-skill" hint="Optional focus, for example Short vowels">
          <Input id="gf-skill" value={form.targetSkill} onChange={set('targetSkill')} maxLength={80} />
        </Field>
        <Field label="Preferred station" htmlFor="gf-station" hint="Automatic scheduling tries to include it">
          <Select id="gf-station" value={form.preferredStationId} onChange={set('preferredStationId')}>
            <option value="">No preference</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Preferred session length (minutes)" htmlFor="gf-min" hint="Used as the suggested rotation length for new schedules">
          <Input id="gf-min" type="number" min={1} max={240} value={form.preferredMinutes} onChange={set('preferredMinutes')} />
        </Field>
        <Field label="Notes" htmlFor="gf-notes">
          <Textarea id="gf-notes" rows={2} value={form.notes} onChange={set('notes')} />
        </Field>
        <div className="sm:col-span-2">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="label mb-0">
              Students <span className="font-normal text-muted">({members.length} selected)</span>
            </p>
            <SearchInput value={search} onChange={setSearch} placeholder="Find a student" className="w-56" label="Find a student" />
          </div>
          {active.length ? (
            <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border border-line p-3 sm:grid-cols-3 scroll-thin">
              {shown.map((s) => (
                <Checkbox key={s.id} checked={members.includes(s.id)} onChange={(on) => setMembers((m) => (on ? [...new Set([...m, s.id])] : m.filter((x) => x !== s.id)))} label={`${s.firstName} ${s.lastName}`} description={`Grade ${s.grade}`} />
              ))}
              {!shown.length && <p className="text-[13px] text-muted">No students match.</p>}
            </div>
          ) : (
            <p className="text-[13px] text-muted">Add students first, then assign them here or from the group page.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
