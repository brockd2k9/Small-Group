import type { Schedule, WeekPlan } from './types';
import { resolveScheduleId } from './repo';
import { startOfWeek, weekdayOf } from './dates';

export type PlanSource = 'week' | 'default' | 'schedule-days' | 'none';

/**
 * The schedule for a date. Week plans are always keyed by the Monday of the week.
 * Order: that week's plan, then the recurring week, then a schedule whose own
 * days include the weekday (first by name). An explicit "no rotations" (null)
 * in a week plan wins.
 */
export function scheduleForDate(plans: WeekPlan[], schedules: Schedule[], date: string): { schedule: Schedule | null; source: PlanSource } {
  const day = weekdayOf(date);
  const week = startOfWeek(date);
  const id = resolveScheduleId(plans, week, day);
  if (id === null) return { schedule: null, source: plans.some((p) => p.weekStart === week && day in p.days) ? 'week' : 'default' };
  if (id) {
    const s = schedules.find((x) => x.id === id);
    if (s) return { schedule: s, source: plans.some((p) => p.weekStart === week && p.days[day] === id) ? 'week' : 'default' };
  }
  const byDay = schedules.filter((s) => s.days.includes(day)).sort((a, b) => a.name.localeCompare(b.name))[0];
  return byDay ? { schedule: byDay, source: 'schedule-days' } : { schedule: null, source: 'none' };
}
