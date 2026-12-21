import { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Copy, LayoutGrid, Plus, Trash2 } from 'lucide-react';
import { useEngineData, useSchedules } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Badge, Button, EmptyState, IconButton, PageHeader, SampleBadge, Spinner } from '../../components/ui';
import { analyzeSchedule, rotationSlots } from '../../lib/scheduler';
import { deleteSchedule, duplicateSchedule } from '../../lib/repo';
import { formatDays } from '../../lib/time';

export function SchedulesPage() {
  const schedules = useSchedules();
  const data = useEngineData();
  const { settings, range } = useSettings();
  const { toast, confirm } = useUi();
  const analyses = useMemo(() => (schedules && data ? new Map(schedules.map((s) => [s.id, analyzeSchedule({ schedule: s, ...data, timeFormat: settings.timeFormat })])) : null), [schedules, data, settings.timeFormat]);
  if (!schedules || !data || !analyses) return <Spinner />;

  return (
    <div>
      <PageHeader
        title="Schedule Builder"
        description="Each schedule is one block of rotations (for example, morning literacy). Assign schedules to days in the Weekly Planner."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => navigate('/builder/new')}>
            New schedule
          </Button>
        }
      />
      {!schedules.length ? (
        <div className="card">
          <EmptyState icon={LayoutGrid} title="No schedules yet" action={<Button variant="primary" icon={Plus} onClick={() => navigate('/builder/new')}>New schedule</Button>}>
            Start from a blank schedule or a sample configuration. The scheduler assigns stations for you and explains anything it cannot fit.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {schedules.map((s) => {
            const a = analyses.get(s.id)!;
            const slots = rotationSlots(s.blocks);
            return (
              <div key={s.id} className="card flex flex-col">
                <a href={`#/builder/${s.id}?step=grid`} className="flex-1 p-4 hover:bg-surface-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[15px] font-semibold text-heading">{s.name}</span>
                    {s.isSample && <SampleBadge />}
                  </div>
                  <p className="mt-1 text-[13px] text-muted">
                    {formatDays(s.days)} · {range({ start: s.startTime, end: s.endTime })}
                  </p>
                  <p className="mt-2 text-[13px] text-soft">
                    {slots.length} rotation{slots.length === 1 ? '' : 's'} · {s.groupIds.length} group{s.groupIds.length === 1 ? '' : 's'} · {s.stationIds.length} station{s.stationIds.length === 1 ? '' : 's'}
                  </p>
                  <div className="mt-3">
                    {a.valid ? (
                      <Badge tone="sage">
                        <CheckCircle2 size={12} aria-hidden /> No conflicts{a.warnings ? ` · ${a.warnings} note${a.warnings === 1 ? '' : 's'}` : ''}
                      </Badge>
                    ) : (
                      <Badge tone={a.errors ? 'red' : 'amber'}>
                        <AlertTriangle size={12} aria-hidden /> {a.errors ? `${a.errors} conflict${a.errors === 1 ? '' : 's'}` : 'Not scheduled yet'}
                      </Badge>
                    )}
                  </div>
                </a>
                <div className="flex items-center gap-0.5 border-t border-line px-2 py-1.5">
                  <a href={`#/builder/${s.id}?step=grid`} className="mr-auto rounded px-2 py-1 text-[13px] font-medium text-blue-ink hover:bg-surface-3">
                    Open
                  </a>
                  <IconButton icon={Copy} label={`Duplicate ${s.name}`} onClick={async () => { const c = await duplicateSchedule(s.id); toast(`Created ${c.name}`); }} />
                  <IconButton
                    icon={Trash2}
                    label={`Delete ${s.name}`}
                    onClick={async () => {
                      if (!(await confirm({ title: `Delete ${s.name}?`, message: 'The schedule is removed from the weekly planner. Recorded session history is kept.', confirmLabel: 'Delete schedule', tone: 'danger' }))) return;
                      await deleteSchedule(s.id);
                      toast('Schedule deleted');
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
