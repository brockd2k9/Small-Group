import { useEffect, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  CircleHelp,
  FileText,
  History,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
  X,
  CloudOff,
  Check,
  HardDriveDownload,
  FlaskConical,
  MonitorPlay,
  Shapes,
  Timer,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSettings, useNow } from './context';
import { getLastSavedAt, onSaved, db } from '../lib/db';
import { relativeTime, daysBetween, todayISO } from '../lib/dates';
import { cx } from '../components/ui';
import { AppMark } from '../components/brand';

export const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '#/dashboard' },
  { key: 'students', label: 'Students', icon: Users, href: '#/students' },
  { key: 'groups', label: 'Groups', icon: UsersRound, href: '#/groups' },
  { key: 'stations', label: 'Stations', icon: Shapes, href: '#/stations' },
  { key: 'builder', label: 'Schedule Builder', icon: LayoutGrid, href: '#/builder' },
  { key: 'planner', label: 'Weekly Planner', icon: CalendarDays, href: '#/planner' },
  { key: 'live', label: 'Live Rotations', icon: MonitorPlay, href: '#/live' },
  { key: 'history', label: 'Session History', icon: History, href: '#/history' },
  { key: 'reports', label: 'Reports', icon: FileText, href: '#/reports' },
  { key: 'settings', label: 'Settings', icon: Settings, href: '#/settings' },
] as const;

function useIsNarrow(query = '(max-width: 1023px)') {
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return narrow;
}

export function Shell({ active, children }: { active: string; children: ReactNode }) {
  const { settings, update } = useSettings();
  const narrow = useIsNarrow();
  const [mobileOpen, setMobileOpen] = useState(false);
  const collapsed = !narrow && settings.sidebarCollapsed;

  useEffect(() => setMobileOpen(false), [active]);

  const sidebar = (
    <aside
      className={cx(
        'flex h-full flex-col bg-sidebar text-sidebar-fg no-print',
        collapsed ? 'w-[68px]' : 'w-[248px]',
        'transition-[width] duration-150',
      )}
      aria-label="Main navigation"
    >
      <div className={cx('flex items-center gap-2.5 px-4 pt-5 pb-4', collapsed && 'justify-center px-0')}>
        <AppMark />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="text-[14px] font-semibold text-white">Small Group</p>
            <p className="text-[12px] text-sidebar-fg/80">Rotation Manager</p>
          </div>
        )}
        {narrow && (
          <button type="button" aria-label="Close menu" className="ml-auto rounded p-1 text-sidebar-fg hover:bg-white/10" onClick={() => setMobileOpen(false)}>
            <X size={18} />
          </button>
        )}
      </div>

      <div className={cx('mb-3 px-3', collapsed && 'px-2')}>
        <a
          href="#/builder/new"
          title={collapsed ? 'New schedule' : undefined}
          className={cx('flex h-9 items-center justify-center gap-2 rounded-md bg-brand text-[13px] font-semibold text-[#24364B] hover:brightness-105', collapsed && 'px-0')}
        >
          <Plus size={16} aria-hidden />
          {!collapsed && 'New schedule'}
        </a>
      </div>

      {!collapsed && (
        <div className="mx-3 mb-3 rounded-md bg-white/[0.06] px-3 py-2.5">
          <p className="truncate text-[12.5px] font-medium text-white">{settings.teacherName || 'My workspace'}</p>
          <p className="truncate text-[11.5px] text-sidebar-fg/80">
            {[settings.schoolName, settings.academicYear].filter(Boolean).join(' · ') || 'Local workspace'}
          </p>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2 scroll-thin">
        <ul className="space-y-0.5">
          {NAV.map((n) => {
            const isActive = active === n.key;
            return (
              <li key={n.key}>
                <a
                  href={n.href}
                  aria-current={isActive ? 'page' : undefined}
                  title={collapsed ? n.label : undefined}
                  className={cx(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-[13.5px] font-medium transition-colors',
                    collapsed && 'justify-center px-0',
                    isActive ? 'bg-sidebar-active text-white' : 'text-sidebar-fg hover:bg-white/[0.06] hover:text-white',
                  )}
                >
                  <n.icon size={17} aria-hidden className={isActive ? 'text-brand' : ''} />
                  {!collapsed && <span className="truncate">{n.label}</span>}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-white/10 px-2 py-2">
        <a
          href="#/help"
          title={collapsed ? 'Help' : undefined}
          aria-current={active === 'help' ? 'page' : undefined}
          className={cx(
            'flex items-center gap-3 rounded-md px-3 py-2 text-[13px] text-sidebar-fg hover:bg-white/[0.06] hover:text-white',
            collapsed && 'justify-center px-0',
            active === 'help' && 'bg-sidebar-active text-white',
          )}
        >
          <CircleHelp size={17} aria-hidden />
          {!collapsed && 'Help & guide'}
        </a>
        <a
          href="#/settings?tab=privacy"
          title={collapsed ? 'Privacy' : undefined}
          className={cx(
            'flex items-center gap-3 rounded-md px-3 py-2 text-[13px] text-sidebar-fg hover:bg-white/[0.06] hover:text-white',
            collapsed && 'justify-center px-0',
          )}
        >
          <ShieldCheck size={17} aria-hidden />
          {!collapsed && 'Privacy & data'}
        </a>
        {!narrow && (
          <button
            type="button"
            onClick={() => update({ sidebarCollapsed: !settings.sidebarCollapsed })}
            className={cx(
              'mt-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] text-sidebar-fg hover:bg-white/[0.06] hover:text-white',
              collapsed && 'justify-center px-0',
            )}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : undefined}
          >
            {collapsed ? <PanelLeftOpen size={17} aria-hidden /> : <PanelLeftClose size={17} aria-hidden />}
            {!collapsed && 'Collapse sidebar'}
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <div className="app-shell flex h-screen overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      {!narrow && sidebar}
      {narrow && mobileOpen && (
        <div className="fixed inset-0 z-40 flex no-print">
          <div className="h-full">{sidebar}</div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-black/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onMenu={narrow ? () => setMobileOpen(true) : undefined} />
        <main id="main" className="app-main flex-1 overflow-y-auto scroll-thin" tabIndex={-1}>
          <div className="mx-auto w-full max-w-[1280px] px-5 py-6 sm:px-8 sm:py-7">{children}</div>
        </main>
      </div>
    </div>
  );
}

function TopBar({ onMenu }: { onMenu?: () => void }) {
  const { settings } = useSettings();
  const now = useNow(20_000);
  const [savedAt, setSavedAt] = useState(getLastSavedAt());
  const [flash, setFlash] = useState(false);
  useEffect(
    () =>
      onSaved(() => {
        setSavedAt(getLastSavedAt());
        setFlash(true);
        window.setTimeout(() => setFlash(false), 1500);
      }),
    [],
  );
  const lastBackup = useLiveQuery(async () => (await db.meta.get('lastBackupAt'))?.value as string | undefined, []);
  const sampleCount = useLiveQuery(() => db.students.filter((s) => s.isSample === true).count(), []);
  const live = useLiveQuery(async () => (await db.meta.get('live'))?.value as { status?: string } | undefined, []);
  const recordCount = useLiveQuery(() => db.students.count(), []);
  const backupDue =
    !!recordCount && (!lastBackup || daysBetween(lastBackup.slice(0, 10), todayISO()) >= settings.backupReminderDays);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6 no-print">
      {onMenu && (
        <button type="button" aria-label="Open menu" onClick={onMenu} className="rounded-md p-1.5 text-soft hover:bg-surface-3">
          <Menu size={20} />
        </button>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {!!sampleCount && (
          <a
            href="#/settings?tab=data"
            className="hidden items-center gap-1.5 rounded-md bg-amber-soft px-2.5 py-1 text-[12.5px] font-medium text-amber-ink sm:inline-flex"
            title="Sample records are fictional. Remove them in Settings > Data."
          >
            <FlaskConical size={14} aria-hidden />
            Sample data is loaded ({sampleCount} fictional students)
          </a>
        )}
        {live && (live.status === 'running' || live.status === 'paused') && (
          <a href="#/live" className="inline-flex items-center gap-1.5 rounded-md bg-sage-soft px-2.5 py-1 text-[12.5px] font-medium text-sage-ink">
            <Timer size={14} aria-hidden />
            Rotations {live.status === 'paused' ? 'paused' : 'running'}
          </a>
        )}
      </div>
      <div className="flex items-center gap-2 text-[12.5px]">
        {backupDue && (
          <a
            href="#/settings?tab=data"
            className="inline-flex items-center gap-1.5 rounded-md border border-amber/40 px-2.5 py-1 font-medium text-amber-ink hover:bg-amber-soft"
            title="Download a backup file to keep your records safe"
          >
            <HardDriveDownload size={14} aria-hidden />
            <span className="hidden sm:inline">{lastBackup ? `Last backup ${relativeTime(lastBackup, now)}` : 'No backup yet'}</span>
            <span className="sm:hidden">Backup</span>
          </a>
        )}
        <span className="hidden items-center gap-1.5 text-muted md:inline-flex" role="status" aria-live="polite">
          {flash ? <Check size={14} className="text-sage" aria-hidden /> : <CloudOff size={14} aria-hidden />}
          {savedAt ? `Saved on this computer ${relativeTime(savedAt, now)}` : 'Stored on this computer'}
        </span>
        <QuickAdd />
      </div>
    </header>
  );
}

function QuickAdd() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest('[data-quickadd]')) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const items = [
    { label: 'New schedule', href: '#/builder/new' },
    { label: 'Add student', href: '#/students?new=1' },
    { label: 'Create group', href: '#/groups?new=1' },
    { label: 'Create station', href: '#/stations?new=1' },
    { label: 'Start live rotations', href: '#/live' },
    { label: 'Record participation', href: '#/history/record' },
  ];
  return (
    <div className="relative" data-quickadd>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-fg hover:bg-primary-hover"
      >
        <Plus size={15} aria-hidden /> New
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1.5 w-56 rounded-md border border-line bg-surface py-1 shadow-[0_8px_28px_rgba(15,23,32,0.14)]">
          {items.map((it) => (
            <a key={it.href} role="menuitem" href={it.href} onClick={() => setOpen(false)} className="block px-3.5 py-2 text-[13.5px] text-ink hover:bg-surface-2">
              {it.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
