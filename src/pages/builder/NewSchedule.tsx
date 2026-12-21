import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, FilePlus2, LayoutTemplate, Sparkles } from 'lucide-react';
import { db, newId, nowISO } from '../../lib/db';
import { useGroups, useStations } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Badge, Button, Card, Checkbox, Field, Input, Notice, PageHeader, Spinner } from '../../components/ui';
import { ColorDot, DayPicker } from '../../components/domain';
import { BUILT_IN_TEMPLATES, stationTypeLabel } from '../../lib/defaults';
import { ensureDefaultStaff, logActivity, saveSchedule } from '../../lib/repo';
import { scheduleFromTemplate } from '../../lib/templates';
import { buildTimeline } from '../../lib/scheduler';
import { DAY_SHORT, fromMinutes, toMinutes } from '../../lib/time';
import { SCHOOL_DAYS, type ScheduleTemplate, type Station, type Weekday } from '../../lib/types';

export function NewSchedule({ query }: { query: URLSearchParams }) {
  const groups = useGroups();
  const stations = useStations();
  const userTemplates = useLiveQuery(() => db.templates.toArray(), []);
  const templateId = query.get('template');
  if (!groups || !stations || !userTemplates) return <Spinner />;
  const all = [...BUILT_IN_TEMPLATES, ...userTemplates];
  const chosen = templateId === 'blank' ? 'blank' : all.find((t) => t.id === templateId);

  if (!chosen) {
    return (
      <div>
        <PageHeader crumbs={[{ label: 'Schedule Builder', href: '#/builder' }, { label: 'New schedule' }]} title="New schedule" description="Start blank or from a template. Everything can be changed afterwards." />
        <button type="button" onClick={() => navigate('/builder/new?template=blank')} className="card mb-6 flex w-full items-center gap-4 p-5 text-left hover:border-line-strong hover:bg-surface-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-fg">
            <FilePlus2 size={20} aria-hidden />
          </span>
          <span>
            <span className="block font-semibold text-heading">Blank schedule</span>
            <span className="text-[13px] text-muted">Choose your own times, groups, stations and rules.</span>
          </span>
        </button>
        {userTemplates.length > 0 && (
          <>
            <h2 className="mb-3 text-[15px] font-semibold text-heading">Your templates</h2>
            <TemplateGrid templates={userTemplates} />
          </>
        )}
        <h2 className="mt-6 mb-1 text-[15px] font-semibold text-heading">Sample configurations</h2>
        <p className="mb-3 text-[13px] text-muted">Example starting points, not required or recommended instructional models. Adjust times, stations and rules to fit your classroom.</p>
        <TemplateGrid templates={BUILT_IN_TEMPLATES} />
      </div>
    );
  }
  return <CreateForm template={chosen === 'blank' ? null : chosen} groups={groups} stations={stations} />;
}

function TemplateGrid({ templates }: { templates: ScheduleTemplate[] }) {
  const { range } = useSettings();
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {templates.map((t) => {
        const rot = t.config.blocks.filter((b) => b.kind === 'rotation');
        const start = t.config.blocks[0]?.start ?? t.config.startTime;
        const end = t.config.blocks.slice(-1)[0]?.end ?? start;
        return (
          <button key={t.id} type="button" onClick={() => navigate(`/builder/new?template=${t.id}`)} className="card flex flex-col p-4 text-left hover:border-line-strong hover:bg-surface-2">
            <span className="flex items-center gap-2">
              <LayoutTemplate size={16} className="text-soft" aria-hidden />
              <span className="font-semibold text-heading">{t.name}</span>
            </span>
            {t.builtIn && (
              <Badge tone="amber" className="mt-2 self-start">
                Sample configuration
              </Badge>
            )}
            <span className="mt-2 text-[13px] text-muted">{t.description}</span>
            <span className="mt-3 text-[12.5px] text-soft">
              {t.config.groupCount} groups · {rot.length} rotations · {range({ start, end })}
            </span>
            <span className="mt-1 text-[12.5px] text-soft">{t.config.stations.map((s) => s.name).join(', ')}</span>
          </button>
        );
      })}
    </div>
  );
}

function CreateForm({ template, groups, stations }: { template: ScheduleTemplate | null; groups: NonNullable<ReturnType<typeof useGroups>>; stations: Station[] }) {
  const { settings } = useSettings();
  const { toast } = useUi();
  const [name, setName] = useState(template ? template.name.replace(/ \(.*\)$/, '') : '');
  const [days, setDays] = useState<Weekday[]>([...SCHOOL_DAYS]);
  const [groupIds, setGroupIds] = useState<string[]>(() => groups.slice(0, template?.config.groupCount ?? groups.length).map((g) => g.id));
  const [createMissing, setCreateMissing] = useState(true);
  const [startTime, setStartTime] = useState(template?.config.blocks[0]?.start ?? '09:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byName = new Set(stations.map((s) => s.name.trim().toLowerCase()));
  const missing = template ? template.config.stations.filter((s) => !byName.has(s.name.trim().toLowerCase())) : [];

  const create = async () => {
    if (!name.trim()) return setError('Give the schedule a name.');
    setBusy(true);
    try {
      const teacher = await ensureDefaultStaff(settings.teacherName);
      const staffIds = (await db.staff.toArray()).map((s) => s.id);
      if (!staffIds.includes(teacher.id)) staffIds.unshift(teacher.id);
      const now = nowISO();
      let schedule;
      if (template) {
        const res = scheduleFromTemplate(template, { name: name.trim(), days, groupIds, stations, staffIds, makeId: newId, now });
        schedule = res.schedule;
        // Shift the template timeline to the chosen start time.
        const shift = toMinutes(startTime) - toMinutes(schedule.startTime);
        if (shift) {
          schedule.blocks = schedule.blocks.map((b) => ({ ...b, start: fromMinutes(toMinutes(b.start) + shift), end: fromMinutes(toMinutes(b.end) + shift) }));
          schedule.startTime = fromMinutes(toMinutes(schedule.startTime) + shift);
          schedule.endTime = fromMinutes(toMinutes(schedule.endTime) + shift);
        }
        if (createMissing) {
          await db.transaction('rw', db.stations, async () => {
            for (const m of res.missingStations) {
              await db.stations.add({ id: m.id, name: m.name, type: m.type, capacity: m.capacity, teacherLed: m.teacherLed, allowSharing: m.allowSharing, description: m.description, availableDays: [], availableTimes: [], active: true, createdAt: now, updatedAt: now });
            }
          });
        } else {
          const missingIds = new Set(res.missingStations.map((m) => m.id));
          schedule.stationIds = schedule.stationIds.filter((id) => !missingIds.has(id));
          schedule.rules = schedule.rules.filter((r) => !r.stationId || !missingIds.has(r.stationId));
        }
      } else {
        const count = Math.max(1, Math.min(8, groupIds.length || 4));
        const { blocks, endTime } = buildTimeline({ startTime, rotationCount: count, rotationMinutes: settings.defaultRotationMinutes, transitionMinutes: settings.defaultTransitionMinutes }, newId);
        schedule = {
          id: newId(),
          name: name.trim(),
          days,
          startTime,
          endTime,
          blocks,
          groupIds,
          stationIds: stations.filter((s) => s.active).map((s) => s.id),
          staff: staffIds.map((staffId) => ({ staffId, unavailable: [] })),
          rules: stations.some((s) => s.active && s.teacherLed) ? [{ id: newId(), type: 'require-teacher-led' as const, strength: 'preferred' as const, groupId: 'all' }] : [],
          repeatPolicy: 'avoid' as const,
          usePreferredStations: true,
          assignments: [],
          generated: null,
          createdAt: now,
          updatedAt: now,
        };
      }
      await saveSchedule(schedule);
      if (template) await logActivity(`Applied template ${template.name}`, `#/builder/${schedule.id}`);
      toast('Schedule created');
      navigate(`/builder/${schedule.id}?step=timeline`, { replace: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader crumbs={[{ label: 'Schedule Builder', href: '#/builder' }, { label: 'New schedule' }]} title={template ? `New schedule from "${template.name}"` : 'New blank schedule'} />
      <Card className="max-w-3xl">
        <div className="grid gap-5">
          {template?.builtIn && (
            <Notice tone="amber" icon={Sparkles}>
              This is a sample configuration. It is a starting point only; adjust it to your classroom.
            </Notice>
          )}
          <Field label="Schedule name" required htmlFor="ns-name" error={error}>
            <Input id="ns-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="For example, Morning Literacy" maxLength={60} />
          </Field>
          <Field label="Days this schedule is used" hint="You can also assign schedules to individual days in the Weekly Planner.">
            <DayPicker label="Days" value={days} onChange={setDays} days={['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']} labels={DAY_SHORT} />
          </Field>
          <Field label="Start time" htmlFor="ns-start" hint={template ? 'The sample timeline is moved to start at this time.' : `Rotations of ${settings.defaultRotationMinutes} minutes with ${settings.defaultTransitionMinutes}-minute transitions are created. Change them on the next step.`}>
            <Input id="ns-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-40" />
          </Field>
          <div>
            <p className="label">Groups that rotate {template && <span className="font-normal text-muted">(the template expects {template.config.groupCount})</span>}</p>
            {groups.length ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {groups.map((g) => (
                  <Checkbox key={g.id} checked={groupIds.includes(g.id)} onChange={(on) => setGroupIds((x) => (on ? [...x, g.id] : x.filter((y) => y !== g.id)))} label={<span className="inline-flex items-center gap-1.5"><ColorDot color={g.color} />{g.name}</span>} description={`${g.studentIds.length} students`} />
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-muted">No groups yet. You can create the schedule now and add groups later.</p>
            )}
          </div>
          {template && (
            <div>
              <p className="label">Stations</p>
              <ul className="space-y-1 text-[13px]">
                {template.config.stations.map((s) => {
                  const exists = byName.has(s.name.trim().toLowerCase());
                  return (
                    <li key={s.key} className="flex items-center gap-2">
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="text-muted">
                        {s.teacherLed ? 'Teacher-led' : stationTypeLabel(s.type)} · capacity {s.capacity}
                      </span>
                      {exists ? <Badge tone="sage">Uses your station</Badge> : <Badge tone="blue">New</Badge>}
                    </li>
                  );
                })}
              </ul>
              {missing.length > 0 && (
                <div className="mt-3">
                  <Checkbox checked={createMissing} onChange={setCreateMissing} label={`Create the ${missing.length} station${missing.length === 1 ? '' : 's'} I do not have yet`} description="Otherwise they are left out of this schedule." />
                </div>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <Button icon={ArrowLeft} onClick={() => navigate('/builder/new')}>
              Back
            </Button>
            <Button variant="primary" onClick={create} disabled={busy}>
              Create schedule
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
