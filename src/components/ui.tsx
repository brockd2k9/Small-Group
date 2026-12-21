import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronRight, Search, X, type LucideIcon } from 'lucide-react';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

// ---------- Buttons ----------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type Size = 'sm' | 'md';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-primary-fg hover:bg-primary-hover border border-transparent',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'bg-transparent text-soft border border-transparent hover:bg-surface-3 hover:text-ink',
  subtle: 'bg-surface-3 text-ink border border-transparent hover:bg-line',
  danger: 'bg-danger text-white border border-transparent hover:opacity-90',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {Icon && <Icon size={size === 'sm' ? 15 : 16} strokeWidth={2} aria-hidden />}
      {children}
      {IconRight && <IconRight size={15} strokeWidth={2} aria-hidden />}
    </button>
  );
});

export function IconButton({
  icon: Icon,
  label,
  className,
  size = 16,
  ...rest
}: { icon: LucideIcon; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-3 hover:text-ink disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      <Icon size={size} aria-hidden />
    </button>
  );
}

// ---------- Layout ----------

export interface Crumb {
  label: string;
  href?: string;
}

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  crumbs?: Crumb[];
}) {
  return (
    <div className="mb-6">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-[13px] text-muted no-print">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <ChevronRight size={13} aria-hidden className="opacity-60" />}
              {c.href ? (
                <a href={c.href} className="hover:text-ink hover:underline">
                  {c.label}
                </a>
              ) : (
                <span aria-current="page" className="text-soft">
                  {c.label}
                </span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-heading">{title}</h1>
          {description && <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
  bodyClassName,
  description,
  id,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  description?: ReactNode;
  id?: string;
}) {
  return (
    <section className={cx('card', className)} id={id}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-heading">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 no-print">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName ?? 'p-5'}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'py-6' : 'py-12')}>
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-3 text-soft">
        <Icon size={20} aria-hidden />
      </div>
      <p className="font-medium text-heading">{title}</p>
      {children && <div className="mt-1 max-w-md text-[13px] text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------- Badges ----------

export type Tone = 'neutral' | 'sage' | 'blue' | 'amber' | 'red' | 'navy';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-soft',
  sage: 'bg-sage-soft text-sage-ink',
  blue: 'bg-blue-soft text-blue-ink',
  amber: 'bg-amber-soft text-amber-ink',
  red: 'bg-danger-soft text-danger-ink',
  navy: 'bg-primary text-primary-fg',
};

export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] leading-4 font-medium whitespace-nowrap', TONES[tone], className)}
    >
      {children}
    </span>
  );
}

export function SampleBadge() {
  return (
    <Badge tone="amber" title="Fictional demonstration record">
      Sample
    </Badge>
  );
}

// ---------- Form controls ----------

export function Field({
  label,
  hint,
  error,
  children,
  required,
  htmlFor,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={htmlFor}>
        {label}
        {required && (
          <span className="ml-0.5 text-danger" aria-hidden>
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[12.5px] text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[12.5px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx('input', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, rows = 3, ...rest },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cx('input resize-y leading-relaxed', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx('input appearance-auto pr-8', className)} {...rest}>
      {children}
    </select>
  );
});

/** Labeled control helper: generates an id and wires the label to the control. */
export function useFieldId(prefix = 'f') {
  const id = useId();
  return `${prefix}-${id.replace(/:/g, '')}`;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  className,
  label = 'Search',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  label?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
      <input
        type="search"
        aria-label={label}
        className="input pl-9"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={cx('flex items-start gap-2.5 text-sm', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong accent-[var(--c-primary)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="text-ink">{label}</span>
        {description && <span className="block text-[12.5px] text-muted">{description}</span>}
      </span>
    </label>
  );
}

/** Segmented control (radio group). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line-strong bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-[5px] font-medium transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-[12.5px]' : 'px-3 py-1.5 text-[13px]',
            value === o.value ? 'bg-primary text-primary-fg' : 'text-soft hover:bg-surface-3',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode; count?: number }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line scroll-thin">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13.5px] font-medium whitespace-nowrap transition-colors',
            value === t.value ? 'border-primary text-heading' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded bg-surface-3 px-1.5 text-[11px] text-soft">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Modal ----------

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  initialFocus?: string; // CSS selector inside the dialog
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const lastFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    const el = ref.current;
    const t = window.setTimeout(() => {
      // Do not steal focus if the user has already moved into the dialog.
      if (el && el.contains(document.activeElement) && document.activeElement !== el) return;
      const target =
        (initialFocus && el?.querySelector<HTMLElement>(initialFocus)) ||
        el?.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), select, textarea, button[data-autofocus]') ||
        el;
      target?.focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && el) {
        const focusables = Array.from(
          el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
        ).filter((n) => n.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      if (lastFocus.current instanceof HTMLElement) lastFocus.current.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0f1720]/45 p-4 sm:p-8 no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('my-auto w-full rounded-lg border border-line bg-surface shadow-[0_12px_40px_rgba(15,23,32,0.18)] outline-none', width)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-heading">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <IconButton icon={X} label="Close dialog" onClick={onClose} className="-mt-1 -mr-2" />
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3 rounded-b-lg">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- Misc ----------

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  href,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  hint?: ReactNode;
  href?: string;
  tone?: 'neutral' | 'sage' | 'amber' | 'blue';
}) {
  const toneCls = {
    neutral: 'bg-surface-3 text-soft',
    sage: 'bg-sage-soft text-sage-ink',
    amber: 'bg-amber-soft text-amber-ink',
    blue: 'bg-blue-soft text-blue-ink',
  }[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <span className={cx('flex h-7 w-7 items-center justify-center rounded-md', toneCls)}>
          <Icon size={15} aria-hidden />
        </span>
      </div>
      <p className="mt-2 text-[26px] leading-none font-semibold tracking-tight text-heading tabular-nums">{value}</p>
      {hint && <p className="mt-2 text-[12px] text-muted">{hint}</p>}
    </>
  );
  return href ? (
    <a href={href} className="card block p-4 transition-colors hover:border-line-strong hover:bg-surface-2">
      {body}
    </a>
  ) : (
    <div className="card p-4">{body}</div>
  );
}

export function ProgressBar({ value, tone = 'sage', label }: { value: number; tone?: 'sage' | 'blue' | 'amber'; label?: string }) {
  const color = { sage: 'bg-sage', blue: 'bg-blue', amber: 'bg-amber' }[tone];
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cx('h-full rounded-full', color)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function KeyValue({ items, cols = 2 }: { items: { label: string; value: ReactNode }[]; cols?: 1 | 2 | 3 }) {
  const grid = { 1: 'grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }[cols];
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', grid)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-[12px] font-medium tracking-wide text-muted uppercase">{it.label}</dt>
          <dd className="mt-0.5 text-sm break-words text-ink">{it.value || <span className="text-muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Avatar({ text, sample }: { text: string; sample?: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold',
        sample ? 'bg-amber-soft text-amber-ink' : 'bg-blue-soft text-blue-ink',
      )}
    >
      {text}
    </span>
  );
}

export function Notice({ tone = 'blue', icon: Icon, children, title, action }: { tone?: 'blue' | 'amber' | 'red' | 'sage'; icon?: LucideIcon; children: ReactNode; title?: ReactNode; action?: ReactNode }) {
  const cls = {
    blue: 'border-blue/30 bg-blue-soft text-blue-ink',
    amber: 'border-amber/35 bg-amber-soft text-amber-ink',
    red: 'border-danger/30 bg-danger-soft text-danger-ink',
    sage: 'border-sage/35 bg-sage-soft text-sage-ink',
  }[tone];
  return (
    <div className={cx('flex items-start gap-3 rounded-md border px-4 py-3 text-[13px]', cls)} role={tone === 'red' ? 'alert' : undefined}>
      {Icon && <Icon size={17} className="mt-0.5 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? 'mt-0.5' : ''}>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-primary" aria-hidden />
      {label}
    </div>
  );
}
