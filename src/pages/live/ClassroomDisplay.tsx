// Full-screen classroom display: large countdown, where each group goes now,
// and what comes next. Readable from across the room.
import { useEffect, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { navigate } from '../../app/router';
import { useSettings } from '../../app/context';
import { formatCountdown, formatTime } from '../../lib/time';
import { cx } from '../../components/ui';
import { useLiveSounds, useLiveTimer } from './useLiveTimer';
import { useCurrentAssignments } from './LivePage';

export function ClassroomDisplay() {
  const t = useLiveTimer();
  useLiveSounds(t.view, t.live?.status);
  const { settings, range } = useSettings();
  const [clock, setClock] = useState(new Date());
  const [full, setFull] = useState(!!document.fullscreenElement);
  const phase = t.view?.phase;
  const { rows, next, nextSlot } = useCurrentAssignments(t.schedule, phase);

  useEffect(() => {
    const i = window.setInterval(() => setClock(new Date()), 1000);
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape' && !document.fullscreenElement) navigate('/live');
      if (e.key === ' ' && t.live) {
        e.preventDefault();
        void t.act(t.live.status === 'running' ? 'pause' : t.live.status === 'paused' ? 'resume' : 'start');
      }
      if (e.key === 'ArrowRight') void t.act('next');
      if (e.key === 'ArrowLeft') void t.act('previous');
    };
    window.addEventListener('keydown', key);
    return () => {
      window.clearInterval(i);
      document.removeEventListener('fullscreenchange', f);
      window.removeEventListener('keydown', key);
    };
  }, [t]);

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* fullscreen not allowed; the display still works in the window */
    }
  };

  const hh = String(clock.getHours()).padStart(2, '0');
  const mm = String(clock.getMinutes()).padStart(2, '0');
  const clockText = formatTime(`${hh}:${mm}`, settings.timeFormat);
  const active = t.live && t.live.status !== 'ended' && t.schedule;
  const view = t.view;
  const over = !!view && view.remaining <= 0;
  const warn = !!view && t.live?.status === 'running' && view.remaining > 0 && view.remaining <= settings.timer.warningSeconds;

  return (
    <div className="classroom-display flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-4 px-8 py-5">
        <button type="button" onClick={() => navigate('/live')} className="cd-muted inline-flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:text-white focus-visible:outline-2">
          <ArrowLeft size={18} aria-hidden /> Back to controls
        </button>
        <p className="text-3xl font-semibold tabular-nums" aria-label={`Current time ${clockText}`}>
          {clockText}
        </p>
      </header>
      {!active ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="text-4xl font-semibold">No rotations running</p>
          <p className="cd-muted text-xl">Start a session from Live Rotations.</p>
        </main>
      ) : (
        <main className="flex flex-1 flex-col px-8 pb-6">
          <div className="text-center">
            <p className="cd-muted text-xl">{t.schedule!.name}</p>
            <h1 className="mt-1 text-5xl font-bold">{phase?.label}</h1>
            {phase?.slot && <p className="cd-muted mt-1 text-2xl">{range(phase.slot)}</p>}
            <p
              className={cx('mt-4 font-mono text-[clamp(5rem,16vw,12rem)] leading-none font-bold tabular-nums', over ? 'text-[#f0a39b]' : warn ? 'text-[#f2cf8a]' : 'text-white')}
              role="timer"
              aria-live="off"
            >
              {view ? (over ? `+${formatCountdown(-view.remaining)}` : formatCountdown(view.remaining)) : '--:--'}
            </p>
            <p className="cd-muted mt-2 text-xl">
              {t.live!.status === 'ready' ? 'Ready to start' : t.live!.status === 'paused' ? 'Paused' : over ? 'Time to rotate' : phase?.kind === 'rotation' ? 'until the next rotation' : 'to move to your next station'}
            </p>
          </div>

          {phase?.kind === 'rotation' && rows.length > 0 && (
            <ul className="mx-auto mt-8 grid w-full max-w-6xl gap-4" style={{ gridTemplateColumns: `repeat(${Math.min(rows.length, 3)}, minmax(0, 1fr))` }}>
              {rows.map((r) => (
                <li key={r.group.id} className="rounded-lg bg-white/8 p-5" style={{ borderTop: `6px solid ${r.group.color}` }}>
                  <p className="text-2xl font-semibold">{r.group.name}</p>
                  <p className="mt-2 text-3xl font-bold">{r.station?.name ?? 'No station'}</p>
                  {r.activity && <p className="cd-muted mt-1 text-xl">{r.activity}</p>}
                  {r.station?.location && <p className="cd-muted mt-1 text-lg">{r.station.location}</p>}
                </li>
              ))}
            </ul>
          )}

          {next.length > 0 && nextSlot && (
            <div className="mx-auto mt-8 w-full max-w-6xl">
              <p className="cd-muted mb-2 text-lg font-semibold">
                {phase?.kind === 'rotation' ? 'Next' : 'Go to'}: {nextSlot.label}
              </p>
              <ul className="flex flex-wrap gap-3">
                {next.map((r) => (
                  <li key={r.group.id} className={cx('rounded-md bg-white/8 px-4 py-2', phase?.kind === 'rotation' ? 'text-lg' : 'text-2xl font-semibold')}>
                    <span style={{ color: r.group.color }}>●</span> {r.group.name} → {r.station?.name ?? 'No station'}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </main>
      )}
      <footer className="flex flex-wrap items-center justify-center gap-2 px-8 pb-6" aria-label="Timer controls">
        {active && (
          <>
            <DisplayButton label="Previous" onClick={() => t.act('previous')}>
              <SkipBack size={20} aria-hidden />
            </DisplayButton>
            {t.live!.status === 'running' ? (
              <DisplayButton label="Pause" onClick={() => t.act('pause')}>
                <Pause size={20} aria-hidden />
              </DisplayButton>
            ) : (
              <DisplayButton label={t.live!.status === 'ready' ? 'Start' : 'Resume'} onClick={() => t.act(t.live!.status === 'ready' ? 'start' : 'resume')}>
                <Play size={20} aria-hidden />
              </DisplayButton>
            )}
            <DisplayButton label="Next" onClick={() => t.act('next')}>
              <SkipForward size={20} aria-hidden />
            </DisplayButton>
          </>
        )}
        <DisplayButton label={full ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}>
          {full ? <Minimize2 size={20} aria-hidden /> : <Maximize2 size={20} aria-hidden />}
        </DisplayButton>
      </footer>
    </div>
  );
}

function DisplayButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-2 rounded-md bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white">
      {children}
      {label}
    </button>
  );
}
