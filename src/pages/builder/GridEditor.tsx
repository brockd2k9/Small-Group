// Step 6 of the builder: the rotation grid. Rows are groups, columns are
// rotations. Generate, adjust by hand (drag to swap or click to edit), lock,
// undo/redo and reset to the generated result. Every change is re-checked by
// analyzeSchedule, which is the single source of conflict truth.
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eraser,
  Lightbulb,
  Lock,
  LockOpen,
  PlayCircle,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { generateSchedule, cellKey, type Analysis, type Conflict, type GenerateResult } from '../../lib/scheduler';
import { nowISO } from '../../lib/db';
import { logActivity, saveTemplate } from '../../lib/repo';
import { schedulesCsv } from '../../lib/exports';
import { downloadText } from '../../lib/download';
import { templateFromSchedule } from '../../lib/templates';
import { todayISO } from '../../lib/dates';
import { useSettings, useUi } from '../../app/context';
import { navigate } from '../../app/router';
import { Badge, Button, Card, Checkbox, Field, Input, Modal, Notice, Segmented, Select, cx, useFieldId } from '../../components/ui';
import { ColorDot, Legend } from '../../components/domain';
import type { Assignment, Group, Schedule } from '../../lib/types';
import type { Updater } from './ScheduleBuilder';
import type { EngineData } from './steps';
import { TimelineBar } from './steps';

const sameAssignments = (a: Assignment[], b: Assignment[]) => JSON.stringify(a) === JSON.stringify(b);

export function GridEditor({ schedule, update, data, analysis, flush }: { schedule: Schedule; update: Updater; data: EngineData; analysis: Analysis; flush: () => void }) {
  const { settings, time, range } = useSettings();
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState<null | 'all' | 'fill'>(null);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [editing, setEditing] = useState<{ groupId: string; blockId: string } | null>(null);
  const [view, setView] = useState<'groups' | 'stations'>('groups');
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [saveTpl, setSaveTpl] = useState(false);
  const past = useRef<Assignment[][]>([]);
  const future = useRef<Assignment[][]>([]);
  const [, bump] = useState(0);

  const slots = analysis.slots;
  const groups = useMemo(() => schedule.groupIds.map((id) => data.groups.find((g) => g.id === id)).filter((g): g is Group => !!g), [schedule.groupIds, data.groups]);
  const stationById = useMemo(() => new Map(data.stations.map((s) => [s.id, s])), [data.stations]);
  const staffName = (id: string | null | undefined) => (id ? data.staff.find((s) => s.id === id)?.name ?? 'Deleted adult' : null);
  const cell = useMemo(() => new Map(schedule.assignments.map((a) => [cellKey(a.groupId, a.blockId), a])), [schedule.assignments]);
  const activeStudents = useMemo(() => new Set(data.students.filter((s) => s.status === 'active').map((s) => s.id)), [data.students]);

  /** Apply a new assignment list, recording the previous one for undo. */
  const commit = useCallback(
    (next: Assignment[], extra: Partial<Schedule> = {}) => {
      if (sameAssignments(next, schedule.assignments) && !Object.keys(extra).length) return;
      past.current = [...past.current.slice(-49), schedule.assignments];
      future.current = [];
      bump((n) => n + 1);
      update({ assignments: next, ...extra });
    },
    [schedule.assignments, update],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(schedule.assignments);
    bump((n) => n + 1);
    update({ assignments: prev });
  }, [schedule.assignments, update]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(schedule.assignments);
    bump((n) => n + 1);
    update({ assignments: next });
  }, [schedule.assignments, update]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || editing) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, editing]);

  const setCell = (groupId: string, blockId: string, patch: Partial<Assignment> | null) => {
    const key = cellKey(groupId, blockId);
    const rest = schedule.assignments.filter((a) => cellKey(a.groupId, a.blockId) !== key);
    const current = cell.get(key) ?? { groupId, blockId, stationId: null };
    const merged = patch ? { ...current, ...patch } : null;
    commit(merged && (merged.stationId || merged.activity || merged.locked) ? [...rest, merged] : rest);
  };

  const swap = (a: string, b: string): string | null => {
    if (a === b) return null;
    const A = cell.get(a);
    const B = cell.get(b);
    if (A?.locked || B?.locked) return 'Locked cells cannot be swapped. Unlock them first.';
    const [ga, ba] = a.split('|');
    const [gb, bb] = b.split('|');
    const rest = schedule.assignments.filter((x) => {
      const k = cellKey(x.groupId, x.blockId);
      return k !== a && k !== b;
    });
    const next = [...rest];
    if (B?.stationId || B?.activity) next.push({ groupId: ga, blockId: ba, stationId: B?.stationId ?? null, activity: B?.activity });
    if (A?.stationId || A?.activity) next.push({ groupId: gb, blockId: bb, stationId: A?.stationId ?? null, activity: A?.activity });
    commit(next);
    return null;
  };

  const run = (mode: 'all' | 'fill') => {
    flush();
    setBusy(mode);
    // Let the spinner paint before the (synchronous, bounded) search runs.
    window.setTimeout(() => {
      try {
        const r = generateSchedule({ schedule, ...data, timeFormat: settings.timeFormat }, { mode });
        setResult(r);
        commit(r.assignments, r.status === 'valid' ? { generated: r.assignments, generatedAt: nowISO() } : {});
        if (r.status === 'valid') {
          toast('Schedule generated. Every required rule is met.');
          logActivity(`Generated schedule "${schedule.name}"`, `#/builder/${schedule.id}?step=grid`);
        } else toast('No schedule meets every required rule. See the explanation below.', 'error');
      } catch (e) {
        toast(`The scheduler stopped unexpectedly: ${e instanceof Error ? e.message : String(e)}`, 'error');
      } finally {
        setBusy(null);
      }
    }, 30);
  };

  const unlockedCount = schedule.assignments.filter((a) => !a.locked && a.stationId).length;
  const lockedCount = schedule.assignments.filter((a) => a.locked).length;
  const canReset = !!schedule.generated && !sameAssignments(schedule.generated, schedule.assignments);

  const exportCsv = () => {
    const csv = schedulesCsv([schedule], data.groups, data.stations, data.staff, data.students, settings.timeFormat);
    downloadText(csv, `${schedule.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'Schedule'}-${todayISO()}.csv`, 'text/csv');
  };

  const onDragStart = (e: DragEvent, key: string) => {
    e.dataTransfer.setData('text/plain', key);
    e.dataTransfer.effectAllowed = 'move';
    setDragFrom(key);
  };
  const onDrop = (e: DragEvent, key: string) => {
    e.preventDefault();
    const from = e.dataTransfer.getData('text/plain') || dragFrom;
    setDragFrom(null);
    setDropOn(null);
    if (!from) return;
    const err = swap(from, key);
    if (err) toast(err, 'error');
  };

  const errors = analysis.conflicts.filter((c) => c.severity === 'error');
  const warnings = analysis.conflicts.filter((c) => c.severity === 'warning');
  const highlighted = focusKey ? analysis.conflicts.find((c) => c.key === focusKey) : null;
  const isHighlighted = (groupId: string, blockId: string) =>
    !!highlighted && (highlighted.groupIds.length === 0 || highlighted.groupIds.includes(groupId)) && (highlighted.blockIds.length === 0 || highlighted.blockIds.includes(blockId));

  if (!slots.length || !groups.length) {
    return (
      <Card>
        <Notice tone="amber" icon={AlertTriangle} title="Not ready to schedule">
          {!slots.length ? 'Add rotation periods on the Timeline step. ' : ''}
          {!groups.length ? 'Choose groups on the Groups & stations step.' : ''}
        </Notice>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 no-print">
        <Button variant="primary" icon={Wand2} onClick={() => run('all')} disabled={!!busy}>
          {busy === 'all' ? 'Generating…' : schedule.generatedAt ? 'Regenerate' : 'Generate schedule'}
        </Button>
        <Button icon={Sparkles} onClick={() => run('fill')} disabled={!!busy || analysis.assignedCells === analysis.totalCells} title="Keep current assignments and fill only empty cells">
          {busy === 'fill' ? 'Filling…' : 'Fill empty cells'}
        </Button>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <Button icon={Undo2} onClick={undo} disabled={!past.current.length} title="Undo (Ctrl+Z)">
          Undo
        </Button>
        <Button icon={Redo2} onClick={redo} disabled={!future.current.length} title="Redo (Ctrl+Y)">
          Redo
        </Button>
        <Button
          icon={RotateCcw}
          disabled={!canReset}
          onClick={async () => {
            if (await confirm({ title: 'Reset to generated?', message: 'Your manual changes since the last generation will be replaced. You can undo this.', confirmLabel: 'Reset' })) commit(schedule.generated ?? []);
          }}
        >
          Reset to generated
        </Button>
        <Button
          icon={Eraser}
          disabled={!unlockedCount}
          onClick={async () => {
            if (await confirm({ title: 'Clear unlocked cells?', message: `${unlockedCount} unlocked assignment${unlockedCount === 1 ? '' : 's'} will be cleared. Locked cells stay. You can undo this.`, confirmLabel: 'Clear', tone: 'danger' }))
              commit(schedule.assignments.filter((a) => a.locked));
          }}
        >
          Clear unlocked
        </Button>
        <span className="ml-auto flex flex-wrap gap-2">
          <Button icon={Printer} onClick={() => window.print()}>
            Print
          </Button>
          <Button icon={Download} onClick={exportCsv}>
            CSV
          </Button>
          <Button icon={Save} onClick={() => setSaveTpl(true)}>
            Save as template
          </Button>
          <Button icon={PlayCircle} onClick={() => navigate(`/live?schedule=${schedule.id}`)} disabled={!analysis.assignedCells}>
            Run live
          </Button>
        </span>
      </div>

      {busy && (
        <div role="status" className="flex items-center gap-2 text-[13px] text-muted">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-primary" aria-hidden /> Searching for a schedule that meets every rule…
        </div>
      )}

      <StatusBanner analysis={analysis} result={result} schedule={schedule} onClear={() => setResult(null)} />

      <Card
        bodyClassName="p-0"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {schedule.name}
            <span className="text-[13px] font-normal text-muted">
              {analysis.assignedCells} of {analysis.totalCells} cells filled{lockedCount ? ` · ${lockedCount} locked` : ''}
            </span>
          </span>
        }
        actions={
          <Segmented
            size="sm"
            label="Grid view"
            value={view}
            onChange={setView}
            options={[
              { value: 'groups', label: 'By group' },
              { value: 'stations', label: 'By station' },
            ]}
          />
        }
      >
        <div className="overflow-x-auto scroll-thin">
          {view === 'groups' ? (
            <table className="w-full min-w-[640px] border-collapse text-sm schedule-print-table">
              <caption className="sr-only">
                Rotation grid for {schedule.name}. Rows are groups, columns are rotations. Activate a cell to change its station, lock it or swap it.
              </caption>
              <thead>
                <tr className="bg-surface-2">
                  <th scope="col" className="w-44 border-b border-line px-4 py-2.5 text-left text-[12px] font-semibold text-muted uppercase">
                    Group
                  </th>
                  {slots.map((sl) => (
                    <th key={sl.id} scope="col" className="border-b border-l border-line px-3 py-2.5 text-left">
                      <span className="block text-[13px] font-semibold text-heading">{sl.label}</span>
                      <span className="block text-[12px] font-normal text-muted">{range(sl)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const size = g.studentIds.filter((id) => activeStudents.has(id)).length;
                  return (
                    <tr key={g.id}>
                      <th scope="row" className="border-b border-line px-4 py-2 text-left align-top font-normal">
                        <span className="flex items-center gap-2 font-semibold text-heading">
                          <ColorDot color={g.color} /> {g.name}
                        </span>
                        <span className="text-[12px] text-muted">
                          {size} student{size === 1 ? '' : 's'}
                        </span>
                      </th>
                      {slots.map((sl) => {
                        const key = cellKey(g.id, sl.id);
                        const a = cell.get(key);
                        const st = a?.stationId ? stationById.get(a.stationId) : undefined;
                        const err = analysis.errorCells.has(key);
                        const warn = !err && analysis.warningCells.has(key);
                        const lead = a?.stationId && st?.teacherLed ? staffName(analysis.staffing[sl.id]?.[a.stationId]) : null;
                        const label = `${g.name}, ${sl.label}: ${st ? st.name : a?.stationId ? 'deleted station' : 'no station'}${a?.locked ? ', locked' : ''}${err ? ', has a conflict' : warn ? ', has a warning' : ''}`;
                        return (
                          <td
                            key={sl.id}
                            className={cx('border-b border-l border-line p-1 align-top', dropOn === key && 'drop-target')}
                            onDragOver={(e) => {
                              if (!dragFrom || cell.get(key)?.locked) return;
                              e.preventDefault();
                              setDropOn(key);
                            }}
                            onDragLeave={() => setDropOn((d) => (d === key ? null : d))}
                            onDrop={(e) => onDrop(e, key)}
                          >
                            <button
                              type="button"
                              draggable={!a?.locked && !!(a?.stationId || a?.activity)}
                              onDragStart={(e) => onDragStart(e, key)}
                              onDragEnd={() => {
                                setDragFrom(null);
                                setDropOn(null);
                              }}
                              onClick={() => setEditing({ groupId: g.id, blockId: sl.id })}
                              aria-label={label}
                              data-cell={key}
                              className={cx(
                                'group relative flex min-h-[58px] w-full flex-col items-start rounded-[5px] px-2.5 py-1.5 text-left transition-colors',
                                st ? 'bg-surface hover:bg-surface-2' : 'border border-dashed border-line-strong bg-surface-2 hover:bg-surface-3',
                                err && 'grid-cell-error',
                                warn && 'grid-cell-warning',
                                isHighlighted(g.id, sl.id) && 'ring-2 ring-blue ring-offset-1',
                                !a?.locked && (a?.stationId || a?.activity) && 'cursor-grab',
                              )}
                              style={st ? { borderLeft: `3px solid ${g.color}` } : undefined}
                            >
                              <span className={cx('pr-5 text-[13px] font-medium', st ? 'text-ink' : 'text-muted')}>{st ? st.name : a?.stationId ? 'Deleted station' : 'Empty'}</span>
                              {a?.activity && <span className="text-[12px] text-soft">{a.activity}</span>}
                              {lead && <span className="text-[11.5px] text-muted">Led by {lead}</span>}
                              {st?.teacherLed && !lead && a?.stationId && <span className="text-[11.5px] text-danger-ink">No adult available</span>}
                              <span className="absolute top-1.5 right-1.5 flex items-center gap-0.5">
                                {err && <AlertTriangle size={13} className="text-danger" aria-hidden />}
                                {warn && <AlertTriangle size={13} className="text-amber-ink" aria-hidden />}
                                {a?.locked && <Lock size={13} className="text-heading" aria-hidden />}
                              </span>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <StationView schedule={schedule} data={data} analysis={analysis} />
          )}
        </div>
        <div className="border-t border-line px-4 py-3 no-print">
          <Legend
            items={[
              { swatch: <span className="block h-3.5 w-5 rounded-sm bg-surface grid-cell-error" />, label: 'Conflict (red outline, warning icon)' },
              { swatch: <span className="block h-3.5 w-5 rounded-sm bg-surface grid-cell-warning" />, label: 'Warning (amber outline)' },
              { swatch: <Lock size={13} className="text-heading" />, label: 'Locked: kept when regenerating' },
              { swatch: <span className="block h-3.5 w-5 rounded-sm border border-dashed border-line-strong bg-surface-2" />, label: 'Empty cell' },
            ]}
          />
          <p className="mt-2 text-[12px] text-muted">Drag a cell onto another to swap them, or select a cell to change its station, lock it or swap with another group using the keyboard. Undo with Ctrl+Z.</p>
        </div>
      </Card>

      <div className="no-print">
        <TimelineBar schedule={schedule} />
      </div>

      <ConflictList errors={errors} warnings={warnings} focusKey={focusKey} setFocusKey={setFocusKey} />

      {editing && (
        <CellEditor
          key={cellKey(editing.groupId, editing.blockId)}
          schedule={schedule}
          data={data}
          analysis={analysis}
          groupId={editing.groupId}
          blockId={editing.blockId}
          current={cell.get(cellKey(editing.groupId, editing.blockId))}
          onClose={() => setEditing(null)}
          onSave={(patch) => {
            setCell(editing.groupId, editing.blockId, patch);
            setEditing(null);
          }}
          onSwap={(otherGroupId) => {
            const err = swap(cellKey(editing.groupId, editing.blockId), cellKey(otherGroupId, editing.blockId));
            if (err) toast(err, 'error');
            else setEditing(null);
          }}
          time={time}
        />
      )}
      {saveTpl && <SaveTemplateModal schedule={schedule} data={data} onClose={() => setSaveTpl(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ Status

function StatusBanner({ analysis, result, schedule, onClear }: { analysis: Analysis; result: GenerateResult | null; schedule: Schedule; onClear: () => void }) {
  const { fmt } = useSettings();
  if (result && result.status !== 'valid') {
    return (
      <Notice
        tone="red"
        icon={AlertTriangle}
        title={result.limitReached ? 'No valid schedule found within the search limit' : 'No schedule can meet every required rule'}
        action={
          <Button size="sm" variant="ghost" onClick={onClear}>
            Dismiss
          </Button>
        }
      >
        <p>The grid shows the closest arrangement found; it keeps your locked cells and leaves cells empty rather than break a rule. It is not a valid schedule.</p>
        {result.findings.length > 0 && (
          <>
            <p className="mt-2 font-semibold">Why</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {result.findings.map((f) => (
                <li key={f.key}>
                  <strong>{f.title}.</strong> {f.message}
                  {f.suggestion && <span className="block opacity-90">Fix: {f.suggestion}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {result.suggestions.length > 0 && (
          <>
            <p className="mt-2 flex items-center gap-1.5 font-semibold">
              <Lightbulb size={15} aria-hidden /> Changes that were tested and would allow a valid schedule
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {result.suggestions.map((s) => (
                <li key={s.key}>{s.message}</li>
              ))}
            </ul>
          </>
        )}
      </Notice>
    );
  }
  if (analysis.valid) {
    return (
      <Notice tone="sage" icon={CheckCircle2} title="Valid schedule">
        Every group has a station in every rotation and no rule, capacity or staffing limit is broken.
        {schedule.generatedAt && <span className="block text-[12.5px] opacity-80">Last generated {fmt(schedule.generatedAt)}.</span>}
      </Notice>
    );
  }
  if (analysis.assignedCells === 0) {
    return (
      <Notice tone="blue" icon={Wand2} title="Ready to generate">
        Select <strong>Generate schedule</strong> to build a schedule that meets your rules, or fill cells by hand. You can lock cells first to keep them.
      </Notice>
    );
  }
  return (
    <Notice tone="amber" icon={AlertTriangle} title="This schedule is not valid yet">
      {analysis.errors > 0 ? `${analysis.errors} conflict${analysis.errors === 1 ? '' : 's'} listed below. ` : ''}
      {analysis.assignedCells < analysis.totalCells ? `${analysis.totalCells - analysis.assignedCells} empty cell${analysis.totalCells - analysis.assignedCells === 1 ? '' : 's'}. ` : ''}
      Fix them by hand or use Fill empty cells / Regenerate.
    </Notice>
  );
}

function ConflictList({ errors, warnings, focusKey, setFocusKey }: { errors: Conflict[]; warnings: Conflict[]; focusKey: string | null; setFocusKey: (k: string | null) => void }) {
  if (!errors.length && !warnings.length) return null;
  const item = (c: Conflict) => (
    <li key={c.key}>
      <button
        type="button"
        aria-pressed={focusKey === c.key}
        onClick={() => setFocusKey(focusKey === c.key ? null : c.key)}
        className={cx('flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left hover:bg-surface-2', focusKey === c.key && 'bg-blue-soft')}
      >
        <AlertTriangle size={15} className={cx('mt-0.5 shrink-0', c.severity === 'error' ? 'text-danger' : 'text-amber-ink')} aria-hidden />
        <span className="text-[13px]">
          <span className="font-semibold text-ink">{c.title}</span>
          <span className="ml-1.5">
            <Badge tone={c.severity === 'error' ? 'red' : 'amber'}>{c.severity === 'error' ? 'Conflict' : 'Warning'}</Badge>
          </span>
          <span className="block text-soft">{c.message}</span>
          {c.suggestion && <span className="block text-muted">Suggestion: {c.suggestion}</span>}
        </span>
      </button>
    </li>
  );
  return (
    <Card title="Conflicts and warnings" description="Select one to highlight the affected cells." bodyClassName="p-2">
      <ul className="space-y-0.5">
        {errors.map(item)}
        {warnings.map(item)}
      </ul>
    </Card>
  );
}

// ------------------------------------------------------------------ Station view

function StationView({ schedule, data, analysis }: { schedule: Schedule; data: EngineData; analysis: Analysis }) {
  const { range } = useSettings();
  const stations = schedule.stationIds.map((id) => data.stations.find((s) => s.id === id)).filter((s) => !!s);
  const groupById = new Map(data.groups.map((g) => [g.id, g]));
  return (
    <table className="w-full min-w-[640px] border-collapse text-sm schedule-print-table">
      <caption className="sr-only">Station view: rows are stations, columns are rotations, cells list the groups at each station.</caption>
      <thead>
        <tr className="bg-surface-2">
          <th scope="col" className="w-44 border-b border-line px-4 py-2.5 text-left text-[12px] font-semibold text-muted uppercase">
            Station
          </th>
          {analysis.slots.map((sl) => (
            <th key={sl.id} scope="col" className="border-b border-l border-line px-3 py-2.5 text-left">
              <span className="block text-[13px] font-semibold text-heading">{sl.label}</span>
              <span className="block text-[12px] font-normal text-muted">{range(sl)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {stations.map((st) => (
          <tr key={st.id}>
            <th scope="row" className="border-b border-line px-4 py-2 text-left align-top font-normal">
              <span className="block font-semibold text-heading">{st.name}</span>
              <span className="text-[12px] text-muted">
                {st.teacherLed ? 'Teacher-led · ' : ''}up to {st.capacity}
              </span>
            </th>
            {analysis.slots.map((sl) => {
              const here = schedule.assignments.filter((a) => a.blockId === sl.id && a.stationId === st.id && schedule.groupIds.includes(a.groupId));
              const lead = analysis.staffing[sl.id]?.[st.id];
              return (
                <td key={sl.id} className="border-b border-l border-line px-3 py-2 align-top">
                  {here.length === 0 ? (
                    <span className="text-[12px] text-muted">Open</span>
                  ) : (
                    <ul className="space-y-1">
                      {here.map((a) => {
                        const g = groupById.get(a.groupId);
                        return (
                          <li key={a.groupId} className="flex items-center gap-1.5 text-[13px]">
                            <ColorDot color={g?.color ?? '#999'} /> {g?.name ?? 'Deleted group'}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {st.teacherLed && here.length > 0 && <span className="mt-1 block text-[11.5px] text-muted">{lead ? `Led by ${data.staff.find((x) => x.id === lead)?.name ?? 'adult'}` : 'No adult available'}</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ Cell editor

function CellEditor({
  schedule,
  data,
  analysis,
  groupId,
  blockId,
  current,
  onClose,
  onSave,
  onSwap,
  time,
}: {
  schedule: Schedule;
  data: EngineData;
  analysis: Analysis;
  groupId: string;
  blockId: string;
  current: Assignment | undefined;
  onClose: () => void;
  onSave: (patch: Partial<Assignment> | null) => void;
  onSwap: (otherGroupId: string) => void;
  time: (t: string) => string;
}) {
  const [stationId, setStationId] = useState(current?.stationId ?? '');
  const [activity, setActivity] = useState(current?.activity ?? '');
  const [locked, setLocked] = useState(!!current?.locked);
  const [swapWith, setSwapWith] = useState('');
  const ids = { station: useFieldId(), activity: useFieldId(), swap: useFieldId() };
  const group = data.groups.find((g) => g.id === groupId);
  const slot = analysis.slots.find((s) => s.id === blockId);
  const stations = schedule.stationIds.map((id) => data.stations.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s && s.active);
  const active = new Set(data.students.filter((s) => s.status === 'active').map((s) => s.id));
  const sizeOf = (gid: string) => data.groups.find((g) => g.id === gid)?.studentIds.filter((id) => active.has(id)).length ?? 0;
  const others = schedule.groupIds.filter((id) => id !== groupId);
  const usedBy = (sid: string) => schedule.assignments.filter((a) => a.blockId === blockId && a.stationId === sid && a.groupId !== groupId && schedule.groupIds.includes(a.groupId));
  const cellConflicts = analysis.conflicts.filter((c) => c.groupIds.includes(groupId) && (c.blockIds.length === 0 || c.blockIds.includes(blockId)));

  return (
    <Modal
      open
      onClose={onClose}
      title={`${group?.name ?? 'Group'} · ${slot?.label ?? 'Rotation'}`}
      description={slot ? `${time(slot.start)}–${time(slot.end)}` : undefined}
      footer={
        <>
          {current && (
            <Button variant="ghost" className="mr-auto" disabled={!!current.locked} onClick={() => onSave(null)}>
              Clear cell
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave({ stationId: stationId || null, activity: activity.trim() || undefined, locked })}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Station" htmlFor={ids.station}>
          <Select id={ids.station} value={stationId} onChange={(e) => setStationId(e.target.value)}>
            <option value="">No station</option>
            {stations.map((s) => {
              const others = usedBy(s.id);
              const seats = others.reduce((n, a) => n + sizeOf(a.groupId), 0) + sizeOf(groupId);
              const note = others.length ? (s.allowSharing ? ` · shared with ${others.length} group${others.length === 1 ? '' : 's'}` : ' · in use') : '';
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({seats}/{s.capacity} seats{note})
                </option>
              );
            })}
          </Select>
        </Field>
        <Field label="Activity (optional)" htmlFor={ids.activity} hint="Shown on the grid, classroom display and printouts.">
          <Input id={ids.activity} value={activity} onChange={(e) => setActivity(e.target.value)} maxLength={80} placeholder="e.g. Short vowel sort" />
        </Field>
        <Checkbox checked={locked} onChange={setLocked} label={<span className="inline-flex items-center gap-1.5">{locked ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />} Lock this cell</span>} description="Locked cells are kept exactly when you regenerate." />
        {others.length > 0 && (
          <div className="rounded-md border border-line bg-surface-2 p-3">
            <Field label="Swap with another group in this rotation" htmlFor={ids.swap}>
              <div className="flex gap-2">
                <Select id={ids.swap} value={swapWith} onChange={(e) => setSwapWith(e.target.value)}>
                  <option value="">Choose a group…</option>
                  {others.map((id) => {
                    const g = data.groups.find((x) => x.id === id);
                    const a = schedule.assignments.find((x) => x.groupId === id && x.blockId === blockId);
                    const st = a?.stationId ? data.stations.find((s) => s.id === a.stationId) : undefined;
                    return (
                      <option key={id} value={id}>
                        {g?.name ?? 'Group'} ({st?.name ?? 'empty'}){a?.locked ? ' – locked' : ''}
                      </option>
                    );
                  })}
                </Select>
                <Button disabled={!swapWith} onClick={() => onSwap(swapWith)}>
                  Swap
                </Button>
              </div>
            </Field>
          </div>
        )}
        {cellConflicts.length > 0 && (
          <div>
            <p className="label">Current issues for this cell</p>
            <ul className="space-y-1 text-[13px]">
              {cellConflicts.map((c) => (
                <li key={c.key} className="flex items-start gap-2">
                  <AlertTriangle size={14} className={cx('mt-0.5 shrink-0', c.severity === 'error' ? 'text-danger' : 'text-amber-ink')} aria-hidden />
                  <span>{c.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Save as template

function SaveTemplateModal({ schedule, data, onClose }: { schedule: Schedule; data: EngineData; onClose: () => void }) {
  const { toast } = useUi();
  const [name, setName] = useState(`${schedule.name} template`);
  const [description, setDescription] = useState('');
  const nameId = useFieldId();
  const descId = useFieldId();
  const save = async () => {
    if (!name.trim()) return;
    await saveTemplate({ name: name.trim(), description: description.trim() || undefined, config: templateFromSchedule(schedule, data.stations) });
    toast('Template saved. Find it under New schedule.');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Save as template"
      description="Saves the timeline, stations and whole-class rules. Groups and assignments are not included."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!name.trim()}>
            Save template
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Template name" htmlFor={nameId} required>
          <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Description (optional)" htmlFor={descId}>
          <Input id={descId} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
      </div>
    </Modal>
  );
}
