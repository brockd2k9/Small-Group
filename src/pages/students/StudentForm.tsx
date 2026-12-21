import { useState } from 'react';
import type { Student } from '../../lib/types';
import { saveStudent, validateStudent } from '../../lib/repo';
import { Button, Checkbox, Field, Input, Modal, Select, Textarea } from '../../components/ui';
import { GRADES } from '../../lib/defaults';
import { useGroups } from '../../app/data';
import { ColorDot } from '../../components/domain';
import { useUi } from '../../app/context';

export function StudentForm({ open, onClose, student }: { open: boolean; onClose: (saved?: Student) => void; student?: Student }) {
  const groups = useGroups() ?? [];
  const { toast } = useUi();
  const [form, setForm] = useState(() => ({
    firstName: student?.firstName ?? '',
    lastName: student?.lastName ?? '',
    grade: student?.grade ?? '',
    studentCode: student?.studentCode ?? '',
    notes: student?.notes ?? '',
  }));
  const [groupIds, setGroupIds] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const current = groupIds ?? (student ? groups.filter((g) => g.studentIds.includes(student.id)).map((g) => g.id) : []);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    const e = validateStudent(form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const saved = await saveStudent(form, student?.id, groupIds ?? undefined);
      toast(student ? 'Student updated' : `${saved.firstName} added`);
      onClose(saved);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => onClose()}
      title={student ? 'Edit student' : 'Add student'}
      description="Only a first name and grade are required. Do not enter sensitive personal information."
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {student ? 'Save changes' : 'Add student'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        <Field label="First name" required htmlFor="sf-first" error={errors.firstName}>
          <Input id="sf-first" value={form.firstName} onChange={set('firstName')} aria-invalid={!!errors.firstName} maxLength={60} />
        </Field>
        <Field label="Last name" htmlFor="sf-last" error={errors.lastName}>
          <Input id="sf-last" value={form.lastName} onChange={set('lastName')} maxLength={60} />
        </Field>
        <Field label="Grade" required htmlFor="sf-grade" error={errors.grade}>
          <Select id="sf-grade" value={form.grade} onChange={set('grade')} aria-invalid={!!errors.grade}>
            <option value="">Choose a grade</option>
            {[...new Set([...GRADES, form.grade].filter(Boolean))].map((g) => (
              <option key={g} value={g}>
                {g === 'K' ? 'Kindergarten' : g === 'Pre-K' || g === 'Other' ? g : `Grade ${g}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Student ID" hint="Optional, for matching school records" htmlFor="sf-code">
          <Input id="sf-code" value={form.studentCode} onChange={set('studentCode')} maxLength={40} />
        </Field>
        <Field label="Notes" className="sm:col-span-2" htmlFor="sf-notes" hint="Optional. Keep notes brief and instructional.">
          <Textarea id="sf-notes" value={form.notes} onChange={set('notes')} rows={2} />
        </Field>
        <div className="sm:col-span-2">
          <p className="label">Groups</p>
          {groups.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {groups.map((g) => (
                <Checkbox
                  key={g.id}
                  checked={current.includes(g.id)}
                  onChange={(on) => setGroupIds(on ? [...current, g.id] : current.filter((x) => x !== g.id))}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <ColorDot color={g.color} /> {g.name}
                    </span>
                  }
                />
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted">No groups yet. You can assign groups later.</p>
          )}
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
