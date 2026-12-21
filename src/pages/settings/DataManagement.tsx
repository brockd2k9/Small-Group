import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FlaskConical,
  HardDriveDownload,
  RotateCcw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { db, DATA_TABLES, getLastSavedAt, nowISO, setMeta } from '../../lib/db';
import {
  backupFileName,
  clearAllData,
  createBackup,
  countRecords,
  hasPreRestoreBackup,
  readRecoverySnapshot,
  lastRecoverySnapshotResult,
  SNAPSHOT_EVENT,
  removeSampleData,
  restoreBackup,
  tableLabel,
  undoLastRestore,
  validateBackupText,
  writeRecoverySnapshot,
  type RestoreMode,
  type ValidationResult,
} from '../../lib/backup';
import { loadSampleData } from '../../lib/sample';
import { downloadText, readFileText } from '../../lib/download';
import { schedulesCsv, sessionsCsv, studentsCsv } from '../../lib/exports';
import { useSettings, useUi } from '../../app/context';
import { Badge, Button, Card, Checkbox, Modal, Notice, Segmented } from '../../components/ui';
import { formatDateTime, relativeTime, todayISO } from '../../lib/dates';

function fmtBytes(n: number | undefined) {
  if (n === undefined) return 'unknown';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

export function DataManagement() {
  const { settings } = useSettings();
  const { toast, confirm } = useUi();
  const lastBackup = useLiveQuery(async () => (await db.meta.get('lastBackupAt'))?.value as string | undefined, []);
  const counts = useLiveQuery(async () => {
    const out: Record<string, number> = {};
    for (const t of DATA_TABLES) out[t] = await db.table(t).count();
    return out;
  }, []);
  const sampleCount = useLiveQuery(() => db.students.filter((s) => s.isSample === true).count(), []);
  const preRestore = useLiveQuery(() => hasPreRestoreBackup(), []);
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({});
  const [snapshot, setSnapshot] = useState(() => readRecoverySnapshot()?.info ?? null);
  const [snapshotResult, setSnapshotResult] = useState(lastRecoverySnapshotResult);
  useEffect(() => {
    const onSnap = () => {
      setSnapshot(readRecoverySnapshot()?.info ?? null);
      setSnapshotResult(lastRecoverySnapshotResult());
    };
    window.addEventListener(SNAPSHOT_EVENT, onSnap);
    return () => window.removeEventListener(SNAPSHOT_EVENT, onSnap);
  }, []);
  const [excludeSample, setExcludeSample] = useState(false);

  // restore flow
  const fileRef = useRef<HTMLInputElement>(null);
  const [validation, setValidation] = useState<(ValidationResult & { fileName: string }) | null>(null);
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [restoreSettings, setRestoreSettings] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const e = await navigator.storage?.estimate?.();
        const persisted = await navigator.storage?.persisted?.();
        setEstimate({ usage: e?.usage, quota: e?.quota, persisted });
      } catch {
        /* unsupported */
      }
    })();
  }, [counts]);

  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;

  const exportBackup = async () => {
    const b = await createBackup({ excludeSample });
    downloadText(JSON.stringify(b, null, 2), backupFileName(), 'application/json');
    await setMeta('lastBackupAt', nowISO());
    toast(`Backup downloaded (${countRecords(b.data)} records). Store it somewhere safe, such as a school-approved drive.`);
  };

  const exportCsv = async (kind: 'students' | 'sessions' | 'schedules') => {
    const [students, sessions, groups, stations, staff, schedules] = await Promise.all([
      db.students.toArray(),
      db.sessions.toArray(),
      db.groups.toArray(),
      db.stations.toArray(),
      db.staff.toArray(),
      db.schedules.toArray(),
    ]);
    const stamp = todayISO();
    const files = {
      students: () => [studentsCsv(students, groups), `SGRM-Students-${stamp}.csv`],
      sessions: () => [sessionsCsv(sessions, students, settings.timeFormat), `SGRM-Session-History-${stamp}.csv`],
      schedules: () => [schedulesCsv(schedules, groups, stations, staff, students, settings.timeFormat), `SGRM-Schedules-${stamp}.csv`],
    } as const;
    const [text, name] = files[kind]();
    downloadText(text, name, 'text/csv');
    toast(`${name} downloaded`);
  };

  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setValidation({ ok: false, errors: ['This file is larger than 50 MB and is not a Small Group Rotation Manager backup.'], warnings: [], fileName: file.name });
      return;
    }
    try {
      const text = await readFileText(file);
      setValidation({ ...validateBackupText(text), fileName: file.name });
      setMode(total > 0 ? 'merge' : 'replace');
      setRestoreSettings(total === 0);
    } catch (e) {
      setValidation({ ok: false, errors: [`The file could not be read: ${e instanceof Error ? e.message : String(e)}`], warnings: [], fileName: file.name });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doRestore = async () => {
    if (!validation?.backup) return;
    if (mode === 'replace' && total > 0) {
      const ok = await confirm({
        title: 'Replace all current records?',
        tone: 'danger',
        confirmLabel: 'Replace my records',
        typeToConfirm: 'REPLACE',
        message: (
          <p>
            All {total} records currently stored in this browser will be replaced with the {countRecords(validation.backup.data)} records in <strong>{validation.fileName}</strong>. A copy of your current records is kept so you can undo this once.
          </p>
        ),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const r = await restoreBackup(validation.backup, mode, { restoreSettings });
      await writeRecoverySnapshot();
      setSnapshot(readRecoverySnapshot()?.info ?? null);
      toast(r.replaced ? `Backup restored (${r.added} records)` : `Merged: ${r.added} records added, ${r.skipped} already present and left unchanged`);
      setValidation(null);
    } catch (e) {
      toast(`Restore failed and no changes were made: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card title="Storage status" description="Your records are saved automatically in this browser on this computer.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Status label="Records stored" value={counts ? total.toLocaleString() : '…'} />
          <Status label="Last saved" value={getLastSavedAt() ? relativeTime(getLastSavedAt()) : 'No changes this session'} />
          <Status label="Last backup" value={lastBackup ? formatDateTime(lastBackup, settings.dateFormat) : 'Never'} tone={!lastBackup && total > 0 ? 'warn' : undefined} />
          <Status label="Space used" value={`${fmtBytes(estimate.usage)}${estimate.quota ? ` of ${fmtBytes(estimate.quota)} available` : ''}`} />
        </div>
        <div className="mt-4 grid gap-2 text-[13px] text-soft">
          <p className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-sage" aria-hidden /> Automatic saving is on. Each change is saved as soon as you make it.
          </p>
          <p className="flex items-center gap-2">
            {snapshot ? <CheckCircle2 size={15} className="text-sage" aria-hidden /> : <AlertTriangle size={15} className="text-amber" aria-hidden />}
            {snapshot
              ? `A local recovery copy was updated ${relativeTime(snapshot.savedAt)} (${snapshot.records} records). It is used only if the main database is found empty.`
              : snapshotResult === 'too-large'
                ? 'No local recovery copy: your records are larger than the recovery copy allows (about 4 MB). Download backup files regularly.'
                : snapshotResult === 'unavailable'
                  ? 'A local recovery copy cannot be saved in this browser. Download backup files regularly.'
                  : 'A local recovery copy is created automatically a few seconds after changes.'}
          </p>
          <p className="flex items-center gap-2">
            {estimate.persisted ? <CheckCircle2 size={15} className="text-sage" aria-hidden /> : <Database size={15} className="text-muted" aria-hidden />}
            {estimate.persisted
              ? 'The browser has granted persistent storage for this application.'
              : 'The browser treats this storage as standard site data. Clearing browsing data or "cookies and site data" will erase it.'}
          </p>
        </div>
        <div className="mt-4" />
        <Notice tone="amber" icon={HardDriveDownload} title="Backups are your responsibility">
          Records live only in this browser profile. They are not synced to other computers or browsers, and they are erased if browser data is cleared. Download a backup at least weekly and keep it in a location approved by your school.
        </Notice>
      </Card>

      <Card title="Back up your records" description="A backup file contains every student, group, station, adult, schedule, week plan, session record, template and your settings.">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={Download} onClick={exportBackup} disabled={!counts}>
            Download backup file
          </Button>
          {!!sampleCount && <Checkbox checked={excludeSample} onChange={setExcludeSample} label="Leave out sample data" />}
        </div>
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-[13px] text-soft">
          <li>Click "Download backup file". A file named like {backupFileName()} is saved to your Downloads folder.</li>
          <li>Move it to a safe location approved by your school (for example an encrypted or school-managed drive).</li>
          <li>To move to a new computer, copy the application and the backup file, open the application there and use "Restore from backup".</li>
        </ol>
      </Card>

      <Card title="Restore from backup" description="The file is checked before anything changes. Nothing is overwritten without your confirmation.">
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" id="restore-file" onChange={(e) => onPickFile(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button icon={Upload} onClick={() => fileRef.current?.click()}>
            Choose backup file
          </Button>
          {preRestore && (
            <Button
              icon={RotateCcw}
              variant="ghost"
              onClick={async () => {
                const ok = await confirm({
                  title: 'Undo the last restore?',
                  message: `Your records will go back to how they were before the restore on ${formatDateTime(preRestore, settings.dateFormat)}. Changes made since then will be lost.`,
                  confirmLabel: 'Undo restore',
                  tone: 'danger',
                });
                if (!ok) return;
                await undoLastRestore();
                toast('Records returned to their state before the last restore');
              }}
            >
              Undo last restore
            </Button>
          )}
        </div>
      </Card>

      <Card title="Export spreadsheets (CSV)" description="CSV files open in Excel, Google Sheets or Numbers. They are for reporting and analysis; use a backup file to move or restore records.">
        <div className="grid gap-2 sm:grid-cols-3">
          <Button icon={FileSpreadsheet} onClick={() => exportCsv('students')}>
            Students
          </Button>
          <Button icon={FileSpreadsheet} onClick={() => exportCsv('schedules')}>
            Schedules (one row per group and rotation)
          </Button>
          <Button icon={FileSpreadsheet} onClick={() => exportCsv('sessions')}>
            Session history (one row per student)
          </Button>
        </div>
      </Card>

      <Card title="Sample data" description="20 fictional students, 4 groups, 5 stations, two schedules, a weekly plan and past sessions (including absent and missed examples), for exploring the application.">
        <div className="flex flex-wrap items-center gap-3">
          {sampleCount ? (
            <>
              <Badge tone="amber">
                <FlaskConical size={12} aria-hidden /> Loaded: {sampleCount} sample students
              </Badge>
              <Button
                icon={Trash2}
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Remove sample data?',
                    message: 'All records marked as sample will be deleted. Your own records are not affected.',
                    confirmLabel: 'Remove sample data',
                    tone: 'danger',
                  });
                  if (!ok) return;
                  const n = await removeSampleData();
                  toast(`Sample data removed (${n} records)`);
                }}
              >
                Remove sample data
              </Button>
            </>
          ) : (
            <Button
              icon={FlaskConical}
              onClick={async () => {
                const n = await loadSampleData(todayISO());
                toast(`Sample data loaded (${n} fictional records)`);
              }}
            >
              Load sample data
            </Button>
          )}
        </div>
        <p className="mt-3 text-[13px] text-muted">Sample records are marked "Sample" everywhere they appear. They are added next to your own records and never replace them.</p>
      </Card>

      <Card title="Clear all data" description="Permanently delete every record stored by this application in this browser.">
        <Button
          variant="danger"
          icon={Trash2}
          disabled={!total}
          onClick={async () => {
            const ok = await confirm({
              title: 'Delete all records?',
              tone: 'danger',
              confirmLabel: 'Delete everything',
              typeToConfirm: 'DELETE ALL',
              message: (
                <div className="space-y-2">
                  <p>This permanently deletes all {total} records, including students, groups, stations, schedules, week plans, session history and saved templates. Your settings are kept.</p>
                  <p className="font-medium">Download a backup first if you may need these records again. This cannot be undone.</p>
                </div>
              ),
            });
            if (!ok) return;
            await clearAllData({ keepSettings: true });
            setSnapshot(null);
            toast('All records were deleted');
          }}
        >
          Clear all data
        </Button>
      </Card>

      <Modal
        open={!!validation}
        onClose={() => !busy && setValidation(null)}
        title={validation?.ok ? 'Review backup before restoring' : 'This file cannot be restored'}
        description={validation?.fileName}
        size="lg"
        footer={
          validation?.ok ? (
            <>
              <Button onClick={() => setValidation(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant={mode === 'replace' && total > 0 ? 'danger' : 'primary'} onClick={doRestore} disabled={busy}>
                {mode === 'replace' ? 'Replace and restore' : 'Add missing records'}
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={() => setValidation(null)}>
              Close
            </Button>
          )
        }
      >
        {validation && !validation.ok && (
          <div className="space-y-3">
            <Notice tone="red" icon={XCircle} title="No changes were made to your records.">
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {validation.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </Notice>
            <p className="text-[13px] text-muted">Choose a .json file that was created with "Download backup file" in Small Group Rotation Manager.</p>
          </div>
        )}
        {validation?.ok && validation.backup && validation.counts && (
          <div className="space-y-4">
            <p className="text-[13.5px] text-ink">
              Created {validation.backup.exportedAt ? formatDateTime(validation.backup.exportedAt, settings.dateFormat) : 'on an unknown date'} with version {validation.backup.appVersion}. The file passed all checks.
            </p>
            <div className="overflow-hidden rounded-md border border-line">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Record type</th>
                    <th className="text-right">In backup</th>
                    <th className="text-right">Currently stored</th>
                  </tr>
                </thead>
                <tbody>
                  {DATA_TABLES.filter((t) => validation.counts![t] || counts?.[t]).map((t) => (
                    <tr key={t}>
                      <td>
                        {tableLabel(t)}
                        {!!validation.sampleCounts?.[t] && <span className="text-[12px] text-muted"> ({validation.sampleCounts[t]} sample)</span>}
                      </td>
                      <td className="text-right tabular-nums">{validation.counts![t]}</td>
                      <td className="text-right text-soft tabular-nums">{counts?.[t] ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {validation.warnings.length > 0 && (
              <Notice tone="amber" icon={AlertTriangle}>
                <ul className="list-disc space-y-0.5 pl-4">
                  {validation.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <div>
              <p className="label">How should the backup be restored?</p>
              <Segmented
                label="Restore mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'merge', label: 'Add missing records' },
                  { value: 'replace', label: 'Replace all records' },
                ]}
              />
              <p className="mt-2 text-[13px] text-muted">
                {mode === 'merge'
                  ? 'Records from the backup that are not already stored are added. Records that already exist are left exactly as they are.'
                  : total > 0
                    ? 'Every record currently stored is replaced with the backup. A copy of your current records is kept so you can undo this once.'
                    : 'The backup is restored into the empty database.'}
              </p>
            </div>
            {mode === 'merge' && validation.backup.settings && <Checkbox checked={restoreSettings} onChange={setRestoreSettings} label="Also use the settings from the backup" description="Teacher name, school, defaults and display preferences." />}
          </div>
        )}
      </Modal>
    </div>
  );
}

function Status({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="rounded-md border border-line bg-surface-2 px-3 py-2.5">
      <p className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{label}</p>
      <p className={tone === 'warn' ? 'mt-0.5 text-sm font-semibold text-amber-ink' : 'mt-0.5 text-sm font-semibold text-heading'}>{value}</p>
    </div>
  );
}
