import type { ReactNode } from 'react';
import { Lock, UserRound } from 'lucide-react';
import type { Group, ParticipationStatus, Station } from '../lib/types';
import { Badge, cx } from './ui';
import { stationTypeLabel } from '../lib/defaults';
import { statusLabel } from '../lib/insights';

export function ColorDot({ color, size = 10, className }: { color: string; size?: number; className?: string }) {
  return <span aria-hidden className={cx('inline-block shrink-0 rounded-full', className)} style={{ width: size, height: size, background: color }} />;
}

export function GroupChip({ group, href, className }: { group: Pick<Group, 'name' | 'color' | 'id'>; href?: string; className?: string }) {
  const inner = (
    <>
      <ColorDot color={group.color} />
      <span className="truncate">{group.name}</span>
    </>
  );
  const cls = cx('inline-flex max-w-full items-center gap-1.5 rounded border border-line bg-surface px-1.5 py-0.5 text-[12px] font-medium text-ink', className);
  return href ? (
    <a href={href} className={cx(cls, 'hover:border-line-strong')}>
      {inner}
    </a>
  ) : (
    <span className={cls}>{inner}</span>
  );
}

export function StationTypeBadge({ station }: { station: Pick<Station, 'type' | 'teacherLed'> }) {
  if (station.teacherLed)
    return (
      <Badge tone="navy" title="Needs an adult for the whole rotation">
        <UserRound size={11} aria-hidden /> Teacher-led
      </Badge>
    );
  return <Badge>{stationTypeLabel(station.type)}</Badge>;
}

const STATUS_TONE: Record<ParticipationStatus, 'sage' | 'red' | 'amber' | 'blue'> = { completed: 'sage', absent: 'red', missed: 'amber', rescheduled: 'blue' };

export function StatusBadge({ status }: { status: ParticipationStatus | null }) {
  if (status === null) return <Badge>Not recorded</Badge>;
  return <Badge tone={STATUS_TONE[status]}>{statusLabel(status)}</Badge>;
}

export function LockBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] text-muted" title="Locked: automatic scheduling keeps this assignment">
      <Lock size={11} aria-hidden />
      <span className="sr-only">Locked</span>
    </span>
  );
}

export function ColorPicker({ value, onChange, colors, label = 'Group color' }: { value: string; onChange: (c: string) => void; colors: string[]; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value.toLowerCase() === c.toLowerCase()}
          aria-label={`Color ${c}`}
          onClick={() => onChange(c)}
          className={cx('h-7 w-7 rounded-full border-2', value.toLowerCase() === c.toLowerCase() ? 'border-heading' : 'border-transparent')}
          style={{ background: c }}
        />
      ))}
      <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
        Custom
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-line-strong bg-surface p-0.5" aria-label="Custom color" />
      </label>
    </div>
  );
}

export function Legend({ items }: { items: { swatch: ReactNode; label: string }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-muted" aria-label="Legend">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          {it.swatch}
          {it.label}
        </li>
      ))}
    </ul>
  );
}

export function DayPicker<T extends string>({ value, onChange, days, labels, label }: { value: T[]; onChange: (v: T[]) => void; days: T[]; labels: Record<T, string>; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {days.map((d) => {
        const on = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d])}
            className={cx('h-8 min-w-11 rounded-md border px-2.5 text-[13px] font-medium', on ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong bg-surface text-soft hover:bg-surface-3')}
          >
            {labels[d]}
          </button>
        );
      })}
    </div>
  );
}
