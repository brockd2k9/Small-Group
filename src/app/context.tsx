import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { db, loadSettings, normalizeSettings, saveSettings } from '../lib/db';
import { useLiveQuery } from 'dexie-react-hooks';
import type { AppSettings } from '../lib/types';
import { formatDate } from '../lib/dates';
import { formatTime, formatRange } from '../lib/time';
import { Button, Modal, cx } from '../components/ui';

// ---------- Settings ----------

interface SettingsCtx {
  settings: AppSettings;
  update: (patch: Partial<AppSettings>) => Promise<void>;
  fmt: (iso: string | undefined | null) => string;
  time: (t: string | undefined | null) => string;
  range: (r: { start: string; end: string }) => string;
}

const SettingsContext = createContext<SettingsCtx | null>(null);

export function SettingsProvider({ children, initial }: { children: ReactNode; initial: AppSettings }) {
  const live = useLiveQuery(async () => normalizeSettings((await db.meta.get('settings'))?.value as Partial<AppSettings>), []);
  const settings = live ?? initial;
  const update = useCallback(async (patch: Partial<AppSettings>) => {
    const current = await loadSettings();
    await saveSettings({ ...current, ...patch });
  }, []);
  const value = useMemo<SettingsCtx>(
    () => ({
      settings,
      update,
      fmt: (iso) => formatDate(iso, settings.dateFormat),
      time: (t) => formatTime(t, settings.timeFormat),
      range: (r) => formatRange(r, settings.timeFormat),
    }),
    [settings, update],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('SettingsProvider missing');
  return c;
}

// ---------- Toasts & confirmations ----------

type ToastTone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: { label: string; run: () => void };
}

interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  /** When set, the user must type this text to enable the confirm button. */
  typeToConfirm?: string;
}

interface UiCtx {
  toast: (message: string, tone?: ToastTone, action?: Toast['action']) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

const UiContext = createContext<UiCtx | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState('');
  const idRef = useRef(0);

  const toast = useCallback<UiCtx['toast']>((message, tone = 'success', action) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, message, tone, action }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 8000 : action ? 7000 : 3500);
  }, []);

  const confirm = useCallback<UiCtx['confirm']>((opts) => {
    setTyped('');
    return new Promise<boolean>((resolve) => setPending({ ...opts, resolve }));
  }, []);

  const close = (v: boolean) => {
    pending?.resolve(v);
    setPending(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);
  const blocked = !!pending?.typeToConfirm && typed.trim().toLowerCase() !== pending.typeToConfirm.toLowerCase();

  return (
    <UiContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2 no-print">
        {toasts.map((t) => {
          const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? AlertTriangle : Info;
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={cx(
                'pointer-events-auto flex items-start gap-2.5 rounded-md border bg-surface px-3.5 py-3 text-[13px] shadow-[0_6px_24px_rgba(15,23,32,0.12)]',
                t.tone === 'error' ? 'border-danger/40' : 'border-line',
              )}
            >
              <Icon size={17} className={cx('mt-px shrink-0', t.tone === 'success' ? 'text-sage' : t.tone === 'error' ? 'text-danger' : 'text-blue')} aria-hidden />
              <p className="flex-1 text-ink">{t.message}</p>
              {t.action && (
                <button
                  type="button"
                  className="font-semibold text-blue-ink hover:underline"
                  onClick={() => {
                    t.action!.run();
                    setToasts((x) => x.filter((y) => y.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" aria-label="Dismiss" className="text-muted hover:text-ink" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
      <Modal
        open={!!pending}
        onClose={() => close(false)}
        title={pending?.title ?? ''}
        size="sm"
        initialFocus={pending?.typeToConfirm ? 'input' : 'button[data-autofocus]'}
        footer={
          <>
            <Button onClick={() => close(false)} data-autofocus={pending?.tone === 'danger' ? true : undefined}>
              Cancel
            </Button>
            <Button variant={pending?.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)} disabled={blocked}>
              {pending?.confirmLabel ?? 'Confirm'}
            </Button>
          </>
        }
      >
        <div className="text-sm text-ink">{pending?.message}</div>
        {pending?.typeToConfirm && (
          <div className="mt-4">
            <label className="label" htmlFor="confirm-typed">
              Type <span className="font-semibold text-ink">{pending.typeToConfirm}</span> to confirm
            </label>
            <input id="confirm-typed" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        )}
      </Modal>
    </UiContext.Provider>
  );
}

export function useUi() {
  const c = useContext(UiContext);
  if (!c) throw new Error('UiProvider missing');
  return c;
}

/** Re-render on an interval, e.g. for "saved 2 min ago" labels. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
