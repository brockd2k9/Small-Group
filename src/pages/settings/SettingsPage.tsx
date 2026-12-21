import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { db } from '../../lib/db';
import { useSettings, useUi } from '../../app/context';
import { useStaff, useStations } from '../../app/data';
import { navigate } from '../../app/router';
import { deleteStaff, deleteTemplate, saveStaff, saveTemplate } from '../../lib/repo';
import { BUILT_IN_TEMPLATES, defaultSettings } from '../../lib/defaults';
import { Badge, Button, Card, Checkbox, Field, IconButton, Input, Modal, PageHeader, SampleBadge, Segmented, Select, Tabs, useFieldId } from '../../components/ui';
import { APP_VERSION } from '../../lib/backup';
import type { AppSettings, DateFormat, Staff } from '../../lib/types';
import { DataManagement } from './DataManagement';
import { PrivacyNotice } from './PrivacyNotice';

type Tab = 'general' | 'scheduling' | 'staff' | 'templates' | 'display' | 'data' | 'privacy';
const TABS: { value: Tab; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'scheduling', label: 'Scheduling defaults' },
  { value: 'staff', label: 'Teachers & staff' },
  { value: 'templates', label: 'Templates' },
  { value: 'display', label: 'Display & print' },
  { value: 'data', label: 'Data & backups' },
  { value: 'privacy', label: 'Privacy' },
];

export function SettingsPage({ tab }: { tab?: string }) {
  const current = (TABS.find((t) => t.value === tab)?.value ?? 'general') as Tab;
  return (
    <div>
      <PageHeader title="Settings" description="Changes save automatically." />
      <div className="mb-5">
        <Tabs label="Settings sections" value={current} onChange={(v) => navigate(`/settings?tab=${v}`, { replace: true })} tabs={TABS} />
      </div>
      {current === 'general' && <General />}
      {current === 'scheduling' && <Scheduling />}
      {current === 'staff' && <StaffSettings />}
      {current === 'templates' && <Templates />}
      {current === 'display' && <Display />}
      {current === 'data' && <DataManagement />}
      {current === 'privacy' && <PrivacyNotice />}
      <p className="mt-8 text-center text-[12px] text-muted">Small Group Rotation Manager version {APP_VERSION}. Works offline; no account or internet connection is used.</p>
    </div>
  );
}

/** Text input that saves on blur, so typing does not write on every keystroke. */
function TextSetting({ label, value, onSave, hint, placeholder }: { label: string; value: string; onSave: (v: string) => void; hint?: string; placeholder?: string }) {
  const [v, setV] = useState(value);
  const id = useFieldId();
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input id={id} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v.trim())} maxLength={80} placeholder={placeholder} />
    </Field>
  );
}

function NumberSetting({ label, value, min, max, onSave, hint }: { label: string; value: number; min: number; max: number; onSave: (v: number) => void; hint?: string }) {
  const [v, setV] = useState(String(value));
  const id = useFieldId();
  const n = Number(v);
  const bad = !Number.isFinite(n) || n < min || n > max || !Number.isInteger(n);
  return (
    <Field label={label} htmlFor={id} hint={hint} error={bad ? `Enter a whole number from ${min} to ${max}.` : null}>
      <Input id={id} type="number" min={min} max={max} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => !bad && n !== value && onSave(n)} />
    </Field>
  );
}

function General() {
  const { settings, update } = useSettings();
  return (
    <Card title="About you" description="Shown on printed reports when you choose to include them.">
      <div className="grid gap-4 md:grid-cols-3">
        <TextSetting label="Teacher name" value={settings.teacherName} onSave={(teacherName) => update({ teacherName })} placeholder="e.g. Ms. Lopez" />
        <TextSetting label="School" value={settings.schoolName} onSave={(schoolName) => update({ schoolName })} />
        <TextSetting label="School year" value={settings.academicYear} onSave={(academicYear) => update({ academicYear })} placeholder="2026–2027" />
      </div>
      <div className="mt-5 border-t border-line pt-4">
        <Button
          variant="ghost"
          onClick={async () => {
            await update({ onboardingComplete: false });
          }}
        >
          Show the welcome guide again
        </Button>
      </div>
    </Card>
  );
}

function Scheduling() {
  const { settings, update } = useSettings();
  return (
    <div className="space-y-5">
      <Card title="Defaults for new schedules and stations">
        <div className="grid gap-4 md:grid-cols-3">
          <NumberSetting label="Rotation length (minutes)" value={settings.defaultRotationMinutes} min={1} max={240} onSave={(defaultRotationMinutes) => update({ defaultRotationMinutes })} />
          <NumberSetting label="Transition length (minutes)" value={settings.defaultTransitionMinutes} min={0} max={60} onSave={(defaultTransitionMinutes) => update({ defaultTransitionMinutes })} />
          <NumberSetting label="Station capacity (students)" value={settings.defaultStationCapacity} min={1} max={60} onSave={(defaultStationCapacity) => update({ defaultStationCapacity })} />
        </div>
      </Card>
      <Card title="Group colors" description="New groups take the next color in this list. Existing groups keep their color.">
        <ul className="flex flex-wrap gap-3">
          {settings.groupColors.map((c, i) => (
            <li key={i} className="flex items-center gap-1">
              <input
                type="color"
                aria-label={`Group color ${i + 1}`}
                value={c}
                onChange={(e) => update({ groupColors: settings.groupColors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)) })}
                className="h-9 w-12 cursor-pointer rounded border border-line-strong bg-surface"
              />
              {settings.groupColors.length > 2 && <IconButton icon={Trash2} label={`Remove color ${i + 1}`} onClick={() => update({ groupColors: settings.groupColors.filter((_, j) => j !== i) })} />}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Button size="sm" icon={Plus} disabled={settings.groupColors.length >= 16} onClick={() => update({ groupColors: [...settings.groupColors, '#5B6B7F'] })}>
            Add color
          </Button>
          <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => update({ groupColors: defaultSettings().groupColors })}>
            Restore default colors
          </Button>
        </div>
      </Card>
      <Card title="Live rotation timer">
        <div className="grid gap-4 md:grid-cols-3">
          <Checkbox checked={settings.timer.sound} onChange={(sound) => update({ timer: { ...settings.timer, sound } })} label="Play a sound" description="A short tone at the warning time and when a rotation ends." />
          <Checkbox checked={settings.timer.autoAdvance} onChange={(autoAdvance) => update({ timer: { ...settings.timer, autoAdvance } })} label="Advance automatically" description="Default for new sessions." />
          <NumberSetting label="Warning before the end (seconds)" value={settings.timer.warningSeconds} min={0} max={600} onSave={(warningSeconds) => update({ timer: { ...settings.timer, warningSeconds } })} hint="0 turns the warning off." />
        </div>
      </Card>
    </div>
  );
}

function StaffSettings() {
  const staff = useStaff();
  const stations = useStations();
  const { toast, confirm } = useUi();
  const [editing, setEditing] = useState<Staff | 'new' | null>(null);
  if (!staff || !stations) return null;
  return (
    <Card
      title="Teachers and staff"
      description="Adults who can lead teacher-led stations. Choose who is available in each schedule on its Teachers step."
      actions={
        <Button size="sm" icon={Plus} onClick={() => setEditing('new')}>
          Add adult
        </Button>
      }
      bodyClassName="p-0"
    >
      {staff.length === 0 ? (
        <p className="px-5 py-6 text-[13px] text-muted">No adults yet. Add yourself and any co-teachers, interventionists or aides.</p>
      ) : (
        <ul className="divide-y divide-line">
          {staff.map((s) => {
            const fixed = stations.filter((st) => st.staffId === s.id);
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-medium text-heading">
                    {s.name} {s.isSample && <SampleBadge />}
                  </p>
                  <p className="text-[12.5px] text-muted">
                    {s.role || 'No role set'}
                    {fixed.length ? ` · Always leads ${fixed.map((x) => x.name).join(', ')}` : ''}
                  </p>
                </div>
                <span>
                  <IconButton icon={Pencil} label={`Edit ${s.name}`} onClick={() => setEditing(s)} />
                  <IconButton
                    icon={Trash2}
                    label={`Delete ${s.name}`}
                    onClick={async () => {
                      if (!(await confirm({ title: `Delete ${s.name}?`, message: 'They are removed from every schedule. Stations that only they could lead become open to any adult.', confirmLabel: 'Delete', tone: 'danger' }))) return;
                      await deleteStaff(s.id);
                      toast(`${s.name} deleted.`);
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <StaffModal staff={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function StaffModal({ staff, onClose }: { staff: Staff | null; onClose: () => void }) {
  const { toast } = useUi();
  const [name, setName] = useState(staff?.name ?? '');
  const [role, setRole] = useState(staff?.role ?? '');
  const ids = { n: useFieldId(), r: useFieldId() };
  const save = async () => {
    if (!name.trim()) return;
    await saveStaff(name, role, staff?.id);
    toast(staff ? 'Saved.' : `${name.trim()} added.`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={staff ? 'Edit adult' : 'Add adult'}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name" htmlFor={ids.n} required>
          <Input id={ids.n} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field label="Role (optional)" htmlFor={ids.r}>
          <Input id={ids.r} value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} placeholder="e.g. Classroom teacher, Aide" />
        </Field>
      </form>
    </Modal>
  );
}

function Templates() {
  const templates = useLiveQuery(() => db.templates.toArray(), []);
  const { toast, confirm } = useUi();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  if (!templates) return null;
  return (
    <div className="space-y-5">
      <Card title="Your templates" description="Save any schedule as a template from its Schedule step. Templates keep the timeline, stations and whole-class rules." bodyClassName="p-0">
        {templates.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted">No saved templates yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {templates.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-medium text-heading">{t.name}</p>
                  <p className="text-[12.5px] text-muted">
                    {t.config.blocks.filter((b) => b.kind === 'rotation').length} rotations · {t.config.stations.length} stations{t.description ? ` · ${t.description}` : ''}
                  </p>
                </div>
                <span className="flex items-center gap-1">
                  <Button size="sm" onClick={() => navigate(`/builder/new?template=${t.id}`)}>
                    Use
                  </Button>
                  <IconButton icon={Pencil} label={`Rename ${t.name}`} onClick={() => setRenaming({ id: t.id, name: t.name })} />
                  <IconButton
                    icon={Trash2}
                    label={`Delete ${t.name}`}
                    onClick={async () => {
                      if (!(await confirm({ title: `Delete template "${t.name}"?`, message: 'Schedules made from it are not affected.', confirmLabel: 'Delete', tone: 'danger' }))) return;
                      await deleteTemplate(t.id);
                      toast('Template deleted.');
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Sample configurations" description="Built-in starting points. They are examples, not recommended instructional models; everything is editable after you start a schedule from one." bodyClassName="p-0">
        <ul className="divide-y divide-line">
          {BUILT_IN_TEMPLATES.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="flex items-center gap-2 font-medium text-heading">
                  {t.name} <Badge tone="blue">Sample configuration</Badge>
                </p>
                <p className="text-[12.5px] text-muted">{t.description}</p>
              </div>
              <Button size="sm" onClick={() => navigate(`/builder/new?template=${t.id}`)}>
                Use
              </Button>
            </li>
          ))}
        </ul>
      </Card>
      {renaming && (
        <Modal
          open
          onClose={() => setRenaming(null)}
          title="Rename template"
          size="sm"
          footer={
            <>
              <Button onClick={() => setRenaming(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!renaming.name.trim()}
                onClick={async () => {
                  const t = templates.find((x) => x.id === renaming.id);
                  if (t) await saveTemplate({ name: renaming.name.trim(), description: t.description, config: t.config }, t.id);
                  setRenaming(null);
                }}
              >
                Save
              </Button>
            </>
          }
        >
          <Input aria-label="Template name" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} maxLength={80} />
        </Modal>
      )}
    </div>
  );
}

function Display() {
  const { settings, update } = useSettings();
  const ids = { date: useFieldId() };
  const setPrint = (patch: Partial<AppSettings['print']>) => update({ print: { ...settings.print, ...patch } });
  return (
    <div className="space-y-5">
      <Card title="Appearance">
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <p className="label">Theme</p>
            <Segmented
              label="Theme"
              value={settings.theme}
              onChange={(theme) => update({ theme })}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'Match computer' },
              ]}
            />
          </div>
          <div>
            <p className="label">Time format</p>
            <Segmented
              label="Time format"
              value={settings.timeFormat}
              onChange={(timeFormat) => update({ timeFormat })}
              options={[
                { value: '12h', label: '12-hour (1:30 PM)' },
                { value: '24h', label: '24-hour (13:30)' },
              ]}
            />
          </div>
          <Field label="Date format" htmlFor={ids.date}>
            <Select id={ids.date} value={settings.dateFormat} onChange={(e) => update({ dateFormat: e.target.value as DateFormat })}>
              <option value="MMM D, YYYY">Sep 4, 2026</option>
              <option value="MM/DD/YYYY">09/04/2026</option>
              <option value="DD/MM/YYYY">04/09/2026</option>
              <option value="YYYY-MM-DD">2026-09-04</option>
            </Select>
          </Field>
          <div>
            <p className="label">Week starts on</p>
            <Segmented
              label="Week starts on"
              value={settings.weekStart}
              onChange={(weekStart) => update({ weekStart })}
              options={[
                { value: 'monday', label: 'Monday' },
                { value: 'sunday', label: 'Sunday' },
              ]}
            />
            <p className="mt-1 text-[12.5px] text-muted">Used for weekly counts on the dashboard. Week plans always run Monday to Friday.</p>
          </div>
        </div>
      </Card>
      <Card title="Printing" description="Defaults for printed schedules and reports. You can also change these on the Reports page.">
        <div className="grid gap-3 md:grid-cols-2">
          <Checkbox checked={settings.print.showStudentNames} onChange={(showStudentNames) => setPrint({ showStudentNames })} label="Show student names" description="Off prints 'Student 1, Student 2' instead, for posting in the classroom." />
          <Checkbox checked={settings.print.includeNotes} onChange={(includeNotes) => setPrint({ includeNotes })} label="Include notes" />
          <Checkbox checked={settings.print.showTeacherName} onChange={(showTeacherName) => setPrint({ showTeacherName })} label="Show teacher name" />
          <Checkbox checked={settings.print.showSchoolName} onChange={(showSchoolName) => setPrint({ showSchoolName })} label="Show school name" />
        </div>
      </Card>
      <Card title="Backup reminder">
        <NumberSetting label="Remind me to download a backup after this many days" value={settings.backupReminderDays} min={1} max={90} onSave={(backupReminderDays) => update({ backupReminderDays })} />
      </Card>
    </div>
  );
}
