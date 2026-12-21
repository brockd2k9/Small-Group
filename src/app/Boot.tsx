import { Component, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Download, HardDriveDownload, RotateCcw } from 'lucide-react';
import { AppMark } from '../components/brand';
import { db, installChangeTracking, loadSettings, onSaved } from '../lib/db';
import {
  databaseRecordCount,
  readRecoverySnapshot,
  restoreBackup,
  validateBackupText,
  writeRecoverySnapshot,
  type SnapshotInfo,
} from '../lib/backup';
import type { AppSettings } from '../lib/types';
import { App } from './App';
import { SettingsProvider, UiProvider } from './context';
import { Button, Spinner } from '../components/ui';
import { downloadText } from '../lib/download';
import { formatDateTime } from '../lib/dates';

type BootState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string; snapshot: ReturnType<typeof readRecoverySnapshot> }
  | { phase: 'recover'; info: SnapshotInfo; text: string; settings: AppSettings }
  | { phase: 'ready'; settings: AppSettings };

export function applyTheme(theme: AppSettings['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

let snapshotTimer: number | undefined;
function scheduleSnapshot() {
  window.clearTimeout(snapshotTimer);
  snapshotTimer = window.setTimeout(() => {
    writeRecoverySnapshot().catch(() => undefined);
  }, 2500);
}

export function Boot() {
  const [state, setState] = useState<BootState>({ phase: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('This browser does not provide IndexedDB storage.');
        await db.open();
        installChangeTracking();
        // Ask the browser to keep this data even under storage pressure (best effort).
        try {
          await navigator.storage?.persist?.();
        } catch {
          /* not supported */
        }
        const settings = await loadSettings();
        applyTheme(settings.theme);
        const count = await databaseRecordCount();
        const snap = readRecoverySnapshot();
        if (count === 0 && snap && snap.info.records > 0) {
          if (!cancelled) setState({ phase: 'recover', info: snap.info, text: snap.text, settings });
          return;
        }
        if (!cancelled) setState({ phase: 'ready', settings });
      } catch (e) {
        if (!cancelled)
          setState({
            phase: 'error',
            message: e instanceof Error ? e.message : String(e),
            snapshot: readRecoverySnapshot(),
          });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (state.phase !== 'ready') return;
    const off = onSaved(scheduleSnapshot);
    scheduleSnapshot();
    const flush = () => {
      if (snapshotTimer) writeRecoverySnapshot().catch(() => undefined);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      off();
      window.removeEventListener('pagehide', flush);
    };
  }, [state.phase]);

  if (state.phase === 'loading') return <Spinner label="Opening your classroom records" />;
  if (state.phase === 'error') return <StorageError message={state.message} snapshot={state.snapshot} />;
  if (state.phase === 'recover') {
    return (
      <RecoveryPrompt
        info={state.info}
        onRestore={async () => {
          const v = validateBackupText(state.text);
          if (v.ok && v.backup) await restoreBackup(v.backup, 'replace');
          setState({ phase: 'ready', settings: await loadSettings() });
        }}
        onSkip={() => setState({ phase: 'ready', settings: state.settings })}
        onDownload={() => downloadText(state.text, 'SGRM-Recovery-Copy.json', 'application/json')}
      />
    );
  }
  return (
    <ErrorBoundary>
      <UiProvider>
        <SettingsProvider initial={state.settings}>
          <App />
        </SettingsProvider>
      </UiProvider>
    </ErrorBoundary>
  );
}

function CenterCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-6">
      <div className="card w-full max-w-lg p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <AppMark />
          <p className="font-semibold text-heading">Small Group Rotation Manager</p>
        </div>
        {children}
      </div>
    </div>
  );
}

function StorageError({ message, snapshot }: { message: string; snapshot: ReturnType<typeof readRecoverySnapshot> }) {
  return (
    <CenterCard>
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 shrink-0 text-danger" size={20} aria-hidden />
        <div>
          <h1 className="text-lg font-semibold text-heading">Local storage is not available</h1>
          <p className="mt-2 text-sm text-ink">
            The application could not open its storage in this browser window, so it cannot safely save records. Nothing has been changed or deleted.
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink">
            <li>Open the file in a regular (not private or incognito) Google Chrome or Microsoft Edge window.</li>
            <li>Check that the browser is not set to block site data or clear it on exit.</li>
            <li>Close other copies of the application, then reload this page.</li>
          </ul>
          <p className="mt-3 text-xs text-muted">Technical detail: {message}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="primary" icon={RotateCcw} onClick={() => location.reload()}>
              Try again
            </Button>
            {snapshot && (
              <Button icon={Download} onClick={() => downloadText(snapshot.text, 'SGRM-Recovery-Copy.json', 'application/json')}>
                Download recovery copy ({snapshot.info.students} students)
              </Button>
            )}
          </div>
        </div>
      </div>
    </CenterCard>
  );
}

function RecoveryPrompt({ info, onRestore, onSkip, onDownload }: { info: SnapshotInfo; onRestore: () => Promise<void>; onSkip: () => void; onDownload: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <CenterCard>
      <div className="flex items-start gap-3">
        <HardDriveDownload className="mt-0.5 shrink-0 text-amber" size={20} aria-hidden />
        <div>
          <h1 className="text-lg font-semibold text-heading">Recovery copy found</h1>
          <p className="mt-2 text-sm text-ink">
            The main database is empty, but a recovery copy from <strong>{formatDateTime(info.savedAt)}</strong> was found on this computer. It contains{' '}
            <strong>{info.students} students</strong> and {info.records} records in total.
          </p>
          <p className="mt-2 text-sm text-muted">This can happen if browser data was partly cleared. Restoring will bring those records back.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onRestore();
              }}
            >
              Restore recovery copy
            </Button>
            <Button icon={Download} onClick={onDownload}>
              Download it first
            </Button>
            <Button variant="ghost" onClick={onSkip}>
              Start empty
            </Button>
          </div>
        </div>
      </div>
    </CenterCard>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <CenterCard>
        <h1 className="text-lg font-semibold text-heading">Something went wrong</h1>
        <p className="mt-2 text-sm text-ink">
          The screen could not be displayed. Your saved records are not affected. Reload the application to continue.
        </p>
        <p className="mt-2 text-xs break-words text-muted">Detail: {this.state.error.message}</p>
        <div className="mt-5 flex gap-2">
          <Button
            variant="primary"
            onClick={() => {
              location.hash = '#/dashboard';
              location.reload();
            }}
          >
            Reload application
          </Button>
        </div>
      </CenterCard>
    );
  }
}
