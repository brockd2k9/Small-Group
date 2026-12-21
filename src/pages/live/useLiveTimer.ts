// Shared live-timer state for the Live Rotations page and the classroom display.
// The session lives in IndexedDB (meta "live"), so both views (even in two
// windows) and a reopened app show the same timer.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setMeta } from '../../lib/db';
import { applyAction, buildPhases, viewAt, type LiveAction, type LiveSession } from '../../lib/live';
import { useLive } from '../../app/data';
import { useSettings } from '../../app/context';

export function useLiveTimer() {
  const live = useLive();
  const schedule = useLiveQuery(async () => (live ? ((await db.schedules.get(live.scheduleId)) ?? null) : null), [live?.scheduleId]);
  const phases = useMemo(() => (schedule ? buildPhases(schedule) : []), [schedule]);
  const [now, setNow] = useState(Date.now());
  const running = live?.status === 'running';

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [running]);
  // Refresh immediately when the page becomes visible again.
  useEffect(() => {
    const on = () => setNow(Date.now());
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const view = live && phases.length ? viewAt(live, phases, running ? now : Date.now()) : null;

  const act = useCallback(
    async (action: LiveAction, jumpTo?: number) => {
      const cur = (await db.meta.get('live'))?.value as LiveSession | undefined;
      if (!cur) return;
      const t = Date.now();
      await setMeta('live', applyAction(cur, phases, action, t, jumpTo));
      setNow(t);
    },
    [phases],
  );

  return { live, schedule, phases, view, act, loading: live === undefined || (live !== null && schedule === undefined) };
}

/** Short tones via WebAudio when a phase ends or reaches its warning time. No audio files needed. */
export function useLiveSounds(view: ReturnType<typeof useLiveTimer>['view'], status: LiveSession['status'] | undefined) {
  const { settings } = useSettings();
  const last = useRef<{ phase: number; warned: boolean; ended: boolean } | null>(null);
  useEffect(() => {
    if (!view || status !== 'running') {
      last.current = view ? { phase: view.phaseIndex, warned: true, ended: true } : null;
      return;
    }
    const prev = last.current;
    if (!prev || prev.phase !== view.phaseIndex) {
      const changed = !!prev && prev.phase !== view.phaseIndex;
      last.current = { phase: view.phaseIndex, warned: view.remaining <= settings.timer.warningSeconds, ended: view.remaining <= 0 };
      if (changed && settings.timer.sound && document.visibilityState === 'visible') beep(2);
      return;
    }
    if (!prev.warned && settings.timer.warningSeconds > 0 && view.remaining <= settings.timer.warningSeconds) {
      prev.warned = true;
      if (settings.timer.sound && document.visibilityState === 'visible') beep(1);
    }
    if (!prev.ended && view.remaining <= 0) {
      prev.ended = true;
      if (settings.timer.sound && document.visibilityState === 'visible') beep(3);
    }
  }, [view, status, settings.timer.sound, settings.timer.warningSeconds]);
}

let audio: AudioContext | null = null;
export function beep(times = 1) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio = audio ?? new Ctx();
    if (audio.state === 'suspended') void audio.resume();
    for (let i = 0; i < times; i++) {
      const t = audio.currentTime + i * 0.28;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  } catch {
    /* sound is optional */
  }
}
