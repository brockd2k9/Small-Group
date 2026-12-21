// Live rotation timer.
//
// The timer never depends on a continuously running browser interval for
// elapsed time. The session stores wall-clock timestamps (when the current
// phase started, when it was paused, total paused time). The remaining time is
// always recalculated from Date.now(), so it stays correct after switching
// tabs, sleeping the computer, or closing and reopening the application.

import type { Schedule } from './types';
import { rotationSlots, type Slot } from './scheduler';
import { durationMinutes, toMinutes } from './time';

export interface Phase {
  kind: 'rotation' | 'transition' | 'break';
  label: string;
  seconds: number;
  slot?: Slot; // for rotation phases
  nextSlot?: Slot; // for transition/break phases
}

export interface LiveSession {
  scheduleId: string;
  date: string;
  status: 'ready' | 'running' | 'paused' | 'ended';
  phaseIndex: number;
  /** Epoch ms when the current phase began (pauses are tracked separately). */
  phaseStartedAt: number;
  pausedAt: number | null;
  pausedMs: number;
  startedAt: number | null;
  autoAdvance: boolean;
}

export interface LiveView {
  phaseIndex: number;
  phase: Phase | undefined;
  elapsed: number; // seconds into the phase
  remaining: number; // seconds left (negative = overtime)
  finished: boolean; // past the end of the last phase
}

/** The sequence of timed phases for a schedule: rotations with transitions or breaks between them. */
export function buildPhases(schedule: Schedule): Phase[] {
  const slots = rotationSlots(schedule.blocks);
  const phases: Phase[] = [];
  slots.forEach((sl, i) => {
    phases.push({ kind: 'rotation', label: sl.label, seconds: Math.max(60, durationMinutes(sl) * 60), slot: sl });
    const next = slots[i + 1];
    if (!next) return;
    const gap = toMinutes(next.start) - toMinutes(sl.end);
    if (gap <= 0) return;
    const between = schedule.blocks.filter((b) => b.kind !== 'rotation' && toMinutes(b.start) >= toMinutes(sl.end) && toMinutes(b.end) <= toMinutes(next.start));
    const isBreak = between.some((b) => b.kind !== 'transition');
    const label = isBreak ? between.find((b) => b.kind !== 'transition')?.label || 'Break' : 'Transition';
    phases.push({ kind: isBreak ? 'break' : 'transition', label, seconds: gap * 60, nextSlot: next });
  });
  return phases;
}

export function newLiveSession(scheduleId: string, date: string, autoAdvance: boolean): LiveSession {
  return { scheduleId, date, status: 'ready', phaseIndex: 0, phaseStartedAt: 0, pausedAt: null, pausedMs: 0, startedAt: null, autoAdvance };
}

/** Compute what the timer shows at `now`. Pure function. */
export function viewAt(s: LiveSession, phases: Phase[], now: number): LiveView {
  let idx = Math.min(Math.max(0, s.phaseIndex), Math.max(0, phases.length - 1));
  if (!phases.length) return { phaseIndex: 0, phase: undefined, elapsed: 0, remaining: 0, finished: true };
  if (s.status === 'ready') return { phaseIndex: idx, phase: phases[idx], elapsed: 0, remaining: phases[idx].seconds, finished: false };
  const end = s.status === 'paused' && s.pausedAt ? s.pausedAt : now;
  let elapsed = Math.max(0, (end - s.phaseStartedAt - s.pausedMs) / 1000);
  if (s.status === 'ended') elapsed = 0;
  if (s.autoAdvance && s.status !== 'ended') {
    while (idx < phases.length - 1 && elapsed >= phases[idx].seconds) {
      elapsed -= phases[idx].seconds;
      idx++;
    }
  }
  const remaining = phases[idx].seconds - elapsed;
  const finished = idx === phases.length - 1 && remaining <= 0;
  return { phaseIndex: idx, phase: phases[idx], elapsed, remaining, finished };
}

/** Fold automatic advancement into the stored state, so manual actions start from what is on screen. */
function materialize(s: LiveSession, phases: Phase[], now: number): LiveSession {
  if (s.status !== 'running' && s.status !== 'paused') return s;
  const v = viewAt(s, phases, now);
  const ref = s.status === 'paused' && s.pausedAt ? s.pausedAt : now;
  return { ...s, phaseIndex: v.phaseIndex, phaseStartedAt: ref - v.elapsed * 1000, pausedMs: 0, pausedAt: s.status === 'paused' ? ref : null };
}

export type LiveAction = 'start' | 'pause' | 'resume' | 'next' | 'previous' | 'restart' | 'end';

export function applyAction(s: LiveSession, phases: Phase[], action: LiveAction, now: number, jumpTo?: number): LiveSession {
  const m = materialize(s, phases, now);
  const last = Math.max(0, phases.length - 1);
  const goTo = (i: number): LiveSession => ({ ...m, phaseIndex: Math.min(Math.max(0, i), last), phaseStartedAt: now, pausedMs: 0, pausedAt: m.status === 'paused' ? now : null });
  switch (action) {
    case 'start':
      return { ...m, status: 'running', phaseIndex: jumpTo ?? m.phaseIndex, phaseStartedAt: now, pausedMs: 0, pausedAt: null, startedAt: m.startedAt ?? now };
    case 'pause':
      return m.status === 'running' ? { ...m, status: 'paused', pausedAt: now } : m;
    case 'resume':
      return m.status === 'paused' && m.pausedAt !== null ? { ...m, status: 'running', pausedMs: m.pausedMs + (now - m.pausedAt), pausedAt: null } : m;
    case 'next':
      return m.status === 'ready' ? { ...m, phaseIndex: Math.min(m.phaseIndex + 1, last) } : goTo(m.phaseIndex + 1);
    case 'previous':
      return m.status === 'ready' ? { ...m, phaseIndex: Math.max(m.phaseIndex - 1, 0) } : goTo(m.phaseIndex - 1);
    case 'restart':
      return m.status === 'ready' ? m : goTo(m.phaseIndex);
    case 'end':
      return { ...m, status: 'ended', pausedAt: null };
  }
}
