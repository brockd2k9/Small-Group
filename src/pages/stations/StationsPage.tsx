import { useState } from 'react';
import { Copy, MapPin, Pencil, Plus, Shapes, Trash2, Users } from 'lucide-react';
import { useSchedules, useStaff, useStations } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Badge, Button, Checkbox, EmptyState, Field, IconButton, Input, Modal, Notice, PageHeader, SampleBadge, SearchInput, Segmented, Select, Spinner, Textarea } from '../../components/ui';
import { DayPicker, StationTypeBadge } from '../../components/domain';
import type { Station, StationType, TimeRange } from '../../lib/types';
import { SCHOOL_DAYS, WEEKDAYS } from '../../lib/types';
import { deleteStation, saveStation, validateStation, type StationInput } from '../../lib/repo';
import { STATION_TYPES, SUBJECTS } from '../../lib/defaults';
import { DAY_SHORT, formatDays } from '../../lib/time';

export function StationsPage({ query }: { query: URLSearchParams }) {
  const stations = useStations();
  const schedules = useSchedules();
  const staff = useStaff();
  const { range } = useSettings();
  const { toast, confirm } = useUi();
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'active' | 'inactive' | 'all'>('active');
  const [editing, setEditing] = useState<Station | 'new' | null>(query.get('new') === '1' ? 'new' : null);
  const [copyFrom, setCopyFrom] = useState<Station | null>(null);
  if (!stations || !schedules || !staff) return <Spinner />;
  const q = search.trim().toLowerCase();
  const list = stations.filter((s) => (show === 'all' || (show === 'active') === s.active) && (!q || `${s.name} ${s.subject ?? ''} ${s.location ?? ''}`.toLowerCase().includes(q)));

  const remove = async (s: Station) => {
    const used = schedules.filter((x) => x.stationIds.includes(s.id));
    const ok = await confirm({
      title: `Delete ${s.name}?`,
      message: used.length ? (
        <>
          {s.name} is used in {used.map((x) => x.name).join(', ')}. Its assignments become empty and are shown as conflicts so you can choose replacements. To keep it for later, mark it inactive instead.
        </>
      ) : (
        'This station is not used in any schedule.'
      ),
      confirmLabel: 'Delete station',
      tone: 'danger',
    });
    if (!ok) return;
    await deleteStation(s.id);
    toast('Station deleted');
  };
  const close = () => {
    setEditing(null);
    setCopyFrom(null);
    if (query.get('new')) navigate('/stations', { replace: true });
  };

  return (
    <div>
      <PageHeader
        title="Stations"
        description="Places and activities groups rotate through. The scheduler never places more students at a station than its capacity."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
            Create station
          </Button>
        }
      />
      {stations.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search stations" className="w-full sm:w-72" label="Search stations" />
          <Segmented label="Show" size="sm" value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }]} />
        </div>
      )}
      {!stations.length ? (
        <div className="card">
          <EmptyState icon={Shapes} title="No stations yet" action={<Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>Create station</Button>}>
            Examples: Teacher Table, Independent Reading, Technology, Writing Center, Listening Center.
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-x-auto scroll-thin">
          <table className="table-base">
            <thead>
              <tr>
                <th>Station</th>
                <th>Type</th>
                <th>Capacity</th>
                <th>Availability</th>
                <th>Status</th>
                <th className="w-px">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button type="button" onClick={() => setEditing(s)} className="text-left">
                      <span className="flex items-center gap-2 font-medium text-heading hover:underline">
                        {s.name} {s.isSample && <SampleBadge />}
                      </span>
                      <span className="block text-[12px] text-muted">
                        {[s.subject, s.location && `${s.location}`].filter(Boolean).join(' · ')}
                        {s.teacherLed && s.staffId ? ` · Led by ${staff.find((p) => p.id === s.staffId)?.name ?? 'a deleted staff member'}` : ''}
                      </span>
                    </button>
                  </td>
                  <td>
                    <StationTypeBadge station={s} />
                  </td>
                  <td className="whitespace-nowrap text-soft">
                    <span className="inline-flex items-center gap-1">
                      <Users size={13} aria-hidden /> {s.capacity}
                    </span>
                    {s.allowSharing && <span className="block text-[11.5px] text-muted">Groups can share</span>}
                  </td>
                  <td className="text-[13px] text-soft">
                    {s.availableDays.length ? formatDays(s.availableDays) : 'Every day'}
                    <span className="block text-[12px] text-muted">{s.availableTimes.length ? s.availableTimes.map((t) => range(t)).join(', ') : 'All day'}</span>
                  </td>
                  <td>{s.active ? <Badge tone="sage">Active</Badge> : <Badge>Inactive</Badge>}</td>
                  <td>
                    <div className="flex justify-end gap-0.5">
                      <IconButton icon={Pencil} label={`Edit ${s.name}`} onClick={() => setEditing(s)} />
                      <IconButton icon={Copy} label={`Duplicate ${s.name}`} onClick={() => { setCopyFrom(s); setEditing('new'); }} />
                      <IconButton icon={Trash2} label={`Delete ${s.name}`} onClick={() => remove(s)} />
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[13px] text-muted">
                    No stations match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {editing && <StationForm station={editing === 'new' ? undefined : editing} copyFrom={copyFrom ?? undefined} onClose={close} />}
    </div>
  );
}

export function StationForm({ station, copyFrom, onClose }: { station?: Station; copyFrom?: Station; onClose: (saved?: Station) => void }) {
  const { settings } = useSettings();
  const staff = useStaff() ?? [];
  const { toast } = useUi();
  const src = station ?? copyFrom;
  const [f, setF] = useState<StationInput>(() => ({
    name: copyFrom ? `${copyFrom.name} (copy)` : station?.name ?? '',
    description: src?.description ?? '',
    subject: src?.subject ?? '',
    capacity: src?.capacity ?? settings.defaultStationCapacity,
    location: src?.location ?? '',
    type: src?.type ?? 'independent',
    materials: src?.materials ?? '',
    availableDays: src?.availableDays ?? [],
    availableTimes: src?.availableTimes ?? [],
    teacherLed: src?.teacherLed ?? false,
    staffId: src?.staffId,
    allowSharing: src?.allowSharing ?? false,
    active: src?.active ?? true,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof StationInput>(k: K, v: StationInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const everyDay = f.availableDays.length === 0;
  const allDay = f.availableTimes.length === 0;

  const submit = async () => {
    const e = validateStation(f);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const saved = await saveStation(f, station?.id);
      toast(station ? 'Station updated' : `${saved.name} created`);
      onClose(saved);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const setTime = (i: number, patch: Partial<TimeRange>) => set('availableTimes', f.availableTimes.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  return (
    <Modal
      open
      size="lg"
      onClose={() => onClose()}
      title={station ? 'Edit station' : 'Create station'}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {station ? 'Save station' : 'Create station'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Station name" required htmlFor="st-name" error={errors.name}>
          <Input id="st-name" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="For example, Teacher Table" maxLength={50} aria-invalid={!!errors.name} />
        </Field>
        <Field label="Station type" htmlFor="st-type">
          <Select
            id="st-type"
            value={f.type}
            onChange={(e) => {
              const type = e.target.value as StationType;
              setF((x) => ({ ...x, type, teacherLed: type === 'teacher-led' ? true : x.teacherLed }));
            }}
          >
            {STATION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Capacity (students at one time)" required htmlFor="st-cap" error={errors.capacity}>
          <Input id="st-cap" type="number" min={1} max={99} value={Number.isFinite(f.capacity) ? f.capacity : ''} onChange={(e) => set('capacity', e.target.value === '' ? NaN : Number(e.target.value))} aria-invalid={!!errors.capacity} />
        </Field>
        <Field label="Subject" htmlFor="st-subject">
          <Input id="st-subject" list="st-subjects" value={f.subject} onChange={(e) => set('subject', e.target.value)} maxLength={40} />
          <datalist id="st-subjects">
            {SUBJECTS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label="Location" htmlFor="st-loc">
          <div className="relative">
            <MapPin size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
            <Input id="st-loc" className="pl-9" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="Back table, carpet…" maxLength={60} />
          </div>
        </Field>
        <Field label="Required materials" htmlFor="st-mat">
          <Input id="st-mat" value={f.materials} onChange={(e) => set('materials', e.target.value)} maxLength={120} />
        </Field>
        <Field label="Description" className="sm:col-span-2" htmlFor="st-desc">
          <Textarea id="st-desc" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} />
        </Field>

        <div className="space-y-2.5 rounded-md border border-line p-3.5 sm:col-span-2">
          <Checkbox checked={f.teacherLed} onChange={(v) => set('teacherLed', v)} label="Needs teacher supervision (teacher-led)" description="An adult must lead this station for the whole rotation. One adult cannot lead two teacher-led stations at the same time." />
          {f.teacherLed && (
            <Field label="Led by" htmlFor="st-staff" hint="Choose a specific adult, or let the scheduler use any available adult." className="pl-6">
              <Select id="st-staff" value={f.staffId ?? ''} onChange={(e) => set('staffId', e.target.value || undefined)}>
                <option value="">Any available adult</option>
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Checkbox checked={f.allowSharing} onChange={(v) => set('allowSharing', v)} label="Allow more than one group at a time" description="Two smaller groups may share this station if their combined size fits the capacity." />
          <Checkbox checked={f.active} onChange={(v) => set('active', v)} label="Active" description="Inactive stations are kept but not used for scheduling." />
        </div>

        <div className="sm:col-span-2">
          <p className="label">Available days</p>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented label="Available days" size="sm" value={everyDay ? 'all' : 'some'} onChange={(v) => set('availableDays', v === 'all' ? [] : [...SCHOOL_DAYS])} options={[{ value: 'all', label: 'Every day' }, { value: 'some', label: 'Selected days' }]} />
            {!everyDay && <DayPicker label="Days available" value={f.availableDays} onChange={(v) => set('availableDays', v)} days={WEEKDAYS} labels={DAY_SHORT} />}
          </div>
        </div>
        <div className="sm:col-span-2">
          <p className="label">Available times</p>
          <Segmented label="Available times" size="sm" value={allDay ? 'all' : 'some'} onChange={(v) => set('availableTimes', v === 'all' ? [] : [{ start: '08:00', end: '15:00' }])} options={[{ value: 'all', label: 'All day' }, { value: 'some', label: 'Specific times' }]} />
          {!allDay && (
            <div className="mt-2 space-y-2">
              {f.availableTimes.map((t, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input type="time" value={t.start} onChange={(e) => setTime(i, { start: e.target.value })} className="w-36" aria-label={`Window ${i + 1} start`} />
                  <span className="text-muted">to</span>
                  <Input type="time" value={t.end} onChange={(e) => setTime(i, { end: e.target.value })} className="w-36" aria-label={`Window ${i + 1} end`} />
                  <IconButton icon={Trash2} label="Remove time window" onClick={() => set('availableTimes', f.availableTimes.filter((_, j) => j !== i))} />
                </div>
              ))}
              <Button size="sm" variant="ghost" icon={Plus} onClick={() => set('availableTimes', [...f.availableTimes, { start: '12:00', end: '15:00' }])}>
                Add time window
              </Button>
              {errors.availableTimes && <Notice tone="red">{errors.availableTimes}</Notice>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
