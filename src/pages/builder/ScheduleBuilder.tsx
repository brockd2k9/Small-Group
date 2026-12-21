import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { db } from '../../lib/db';
import { saveSchedule } from '../../lib/repo';
import type { Schedule } from '../../lib/types';
import { analyzeSchedule } from '../../lib/scheduler';
import { useEngineData } from '../../app/data';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { PageHeader, SampleBadge, Spinner, Tabs } from '../../components/ui';
import { NotFound } from '../NotFound';
import { GroupsStationsStep, RulesStep, SetupStep, TeachersStep, TimelineStep } from './steps';
import { GridEditor } from './GridEditor';
import { formatDays } from '../../lib/time';

export type Step = 'setup' | 'timeline' | 'groups' | 'teachers' | 'rules' | 'grid';
const STEPS: { value: Step; label: string }[] = [
  { value: 'setup', label: '1. Setup' },
  { value: 'timeline', label: '2. Timeline' },
  { value: 'groups', label: '3. Groups & stations' },
  { value: 'teachers', label: '4. Teachers' },
  { value: 'rules', label: '5. Rules & priorities' },
  { value: 'grid', label: '6. Schedule' },
];

export type Updater = (patch: Partial<Schedule> | ((s: Schedule) => Partial<Schedule>)) => void;

export function ScheduleBuilder({ id, step }: { id: string; step?: string }) {
  const [draft, setDraft] = useState<Schedule | null | undefined>(undefined);
  const data = useEngineData();
  const { settings, range } = useSettings();
  const { toast } = useUi();
  const pending = useRef<Schedule | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    db.schedules.get(id).then((s) => setDraft(s ?? null));
  }, [id]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const s = pending.current;
    pending.current = null;
    if (s) saveSchedule(s).catch((e) => toast(`Could not save: ${e instanceof Error ? e.message : e}`, 'error'));
  }, [toast]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const update: Updater = useCallback(
    (patch) => {
      setDraft((d) => {
        if (!d) return d;
        const next = { ...d, ...(typeof patch === 'function' ? patch(d) : patch) };
        pending.current = next;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 350);
        return next;
      });
    },
    [flush],
  );

  const analysis = useMemo(() => (draft && data ? analyzeSchedule({ schedule: draft, ...data, timeFormat: settings.timeFormat }) : null), [draft, data, settings.timeFormat]);

  if (draft === null) return <NotFound />;
  if (!draft || !data || !analysis) return <Spinner />;
  const current = (STEPS.find((s) => s.value === step)?.value ?? 'setup') as Step;
  const go = (s: Step) => {
    flush();
    navigate(`/builder/${id}?step=${s}`, { replace: true });
  };

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'Schedule Builder', href: '#/builder' }, { label: draft.name || 'Untitled schedule' }]}
        title={
          <span className="flex items-center gap-2">
            {draft.name || 'Untitled schedule'} {draft.isSample && <SampleBadge />}
          </span>
        }
        description={`${formatDays(draft.days)} · ${range({ start: draft.startTime, end: draft.endTime })}`}
        actions={
          analysis.valid ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-sage-ink">
              <CheckCircle2 size={16} aria-hidden /> Valid schedule
            </span>
          ) : (
            <button type="button" onClick={() => go('grid')} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-danger-ink hover:underline">
              <AlertTriangle size={16} aria-hidden /> {analysis.errors ? `${analysis.errors} conflict${analysis.errors === 1 ? '' : 's'}` : 'Not fully scheduled'}
            </button>
          )
        }
      />
      <div className="mb-5">
        <Tabs label="Schedule steps" value={current} onChange={go} tabs={STEPS.map((s) => ({ ...s, count: s.value === 'grid' && analysis.errors ? analysis.errors : undefined }))} />
      </div>
      {current === 'setup' && <SetupStep schedule={draft} update={update} next={() => go('timeline')} />}
      {current === 'timeline' && <TimelineStep schedule={draft} update={update} analysis={analysis} next={() => go('groups')} />}
      {current === 'groups' && <GroupsStationsStep schedule={draft} update={update} data={data} next={() => go('teachers')} />}
      {current === 'teachers' && <TeachersStep schedule={draft} update={update} data={data} next={() => go('rules')} />}
      {current === 'rules' && <RulesStep schedule={draft} update={update} data={data} next={() => go('grid')} />}
      {current === 'grid' && <GridEditor schedule={draft} update={update} data={data} analysis={analysis} flush={flush} />}
    </div>
  );
}
