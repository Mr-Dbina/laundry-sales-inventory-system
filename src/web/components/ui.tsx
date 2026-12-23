// CMP-1, CMP-2, CMP-4, CMP-7 (inline alerts), CMP-8, CMP-9. Colors come from tokens only.
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import type { OrderStatus, PaymentState } from '../../shared/pricing';
import { OFFLINE_ERROR } from '../lib/api';
import { useOnline } from '../lib/net';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---- CMP-1 Buttons ----
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-accent-solid text-on-accent hover:bg-accent-solid-hover',
  secondary: 'border border-border bg-surface text-text hover:bg-surface-2',
  ghost: 'text-text hover:bg-surface-2',
  danger: 'border border-danger text-danger-text hover:bg-surface-2',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'md' | 'sm';
  loading?: boolean;
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'md' ? 'min-h-11 px-4 sm:min-h-10' : 'min-h-11 px-3 text-sm sm:min-h-8',
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

/** Submit button: disabled while pending and while offline (no fake success). */
export function SubmitButton(props: ButtonProps) {
  const online = useOnline();
  return (
    <Button
      type="submit"
      variant="primary"
      {...props}
      disabled={props.disabled || !online}
      title={online ? props.title : OFFLINE_ERROR}
    />
  );
}

/** Square icon-only button; the label is both the accessible name and the tooltip. */
export function IconButton({ label, className, ...rest }: ButtonProps & { label: string }) {
  return (
    <Button
      size="sm"
      aria-label={label}
      title={label}
      className={cx('min-w-11 px-0 sm:min-w-8', className)}
      {...rest}
    />
  );
}

// ---- CMP-2 Inputs and forms ----
type FieldA11y = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean };

export function Field({
  label,
  hint,
  error,
  optional,
  className,
  id: fixedId,
  children,
}: {
  id?: string;
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  className?: string;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const noteId = `${id}-note`;
  const note = error || hint;
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional && !label.includes('(optional)') && (
          <span className="font-normal text-muted"> (optional)</span>
        )}
      </label>
      {children({
        id,
        'aria-describedby': note ? noteId : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {error ? (
        <p id={noteId} role="alert" className="flex items-center gap-1 text-sm text-danger-text">
          <AlertCircle aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      ) : (
        hint && (
          <p id={noteId} className="text-sm text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

const control =
  'min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface-2 px-3 text-text placeholder:text-muted aria-[invalid=true]:border-danger sm:min-h-10';

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={cx(control, className)} {...p} />
);

export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea className={cx(control, 'py-2', className)} rows={3} {...p} />
);

export type SelectOption = { value: string; label: string; group?: string };

/** Custom dropdown (select-only combobox, WAI-ARIA APG): label above the box like other fields,
 *  value and chevron inside, floating menu.
 *  Arrow keys / Home / End move, Enter or Space picks, Escape closes, typing filters the list.
 *  The menu is fixed-position so dialogs and scroll areas never clip it. */
export function Select({
  label,
  options,
  value,
  onChange,
  placeholder = 'Choose…',
  error,
  hint,
  className,
  id: fixedId,
}: {
  label: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string | null;
  hint?: ReactNode;
  className?: string;
  id?: string;
}) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const q = query.toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  const selected = options.find((o) => o.value === value);
  const note = error || hint;

  const show = () => {
    const r = box.current!.getBoundingClientRect();
    const below = innerHeight - r.bottom - 12;
    const up = below < 200 && r.top > below;
    setPos({
      left: r.left,
      width: r.width,
      maxHeight: Math.min(320, up ? r.top - 12 : below),
      ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
    setQuery('');
    setActive(Math.max(0, options.indexOf(selected!)));
    setOpen(true);
  };
  const choose = (o?: SelectOption) => {
    if (o) onChange(o.value);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const shut = (e: Event) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && (e.type !== 'pointerdown' || !box.current?.contains(t)))
        setOpen(false);
    };
    const resize = () => setOpen(false);
    document.addEventListener('pointerdown', shut);
    addEventListener('scroll', shut, true);
    addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', shut);
      removeEventListener('scroll', shut, true);
      removeEventListener('resize', resize);
    };
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${id}-o${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) || printable) {
        e.preventDefault();
        show();
        if (printable && e.key !== ' ') setQuery(e.key);
      }
      return;
    }
    const last = shown.length - 1;
    const move = (i: number) => {
      e.preventDefault();
      setActive(Math.max(0, Math.min(i, last)));
    };
    if (e.key === 'ArrowDown') move(active + 1);
    else if (e.key === 'ArrowUp') move(active - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(last);
    else if (e.key === 'Enter' || (e.key === ' ' && !query)) {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === 'Escape') {
      // Keep a surrounding <dialog> open: Escape only closes the menu.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab') setOpen(false);
    else if (e.key === 'Backspace') {
      e.preventDefault();
      setQuery((x) => x.slice(0, -1));
      setActive(0);
    } else if (printable) {
      e.preventDefault();
      setQuery((x) => x + e.key);
      setActive(0);
    }
  };

  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <span id={`${id}-label`} className="text-sm font-medium">
        {label}
      </span>
      <div
        ref={box}
        id={id}
        role="combobox"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-haspopup="listbox"
        aria-controls={`${id}-list`}
        aria-expanded={open}
        aria-activedescendant={open && shown[active] ? `${id}-o${active}` : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        aria-invalid={error ? true : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        className="relative flex min-h-11 w-full min-w-0 cursor-pointer items-center rounded-lg border border-border bg-surface-2 px-3 text-left text-text transition-colors hover:border-muted aria-expanded:border-accent aria-[invalid=true]:border-danger sm:min-h-10"
      >
        <span className={cx('min-w-0 flex-1 truncate pr-7', !selected && 'text-muted')}>
          {query ? `Filter: ${query}` : (selected?.label ?? placeholder)}
        </span>
        <ChevronDown
          aria-hidden
          className={cx(
            'absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted transition-transform',
            open && 'rotate-180',
          )}
        />
      </div>
      {open && (
        <ul
          ref={menu}
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          style={pos}
          className="fixed z-50 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-2xl"
        >
          {shown.length ? (
            shown.map((o, i) => (
              <Fragment key={o.value}>
                {o.group && o.group !== shown[i - 1]?.group && (
                  <li
                    role="presentation"
                    className="px-3 pt-2 pb-1 text-xs font-semibold text-muted"
                  >
                    {o.group}
                  </li>
                )}
                <li
                  id={`${id}-o${i}`}
                  role="option"
                  aria-selected={o.value === value}
                  // Keep focus on the combobox so keyboard and screen-reader state stay put.
                  onPointerDown={(e) => e.preventDefault()}
                  onPointerMove={() => setActive(i)}
                  onClick={() => choose(o)}
                  className={cx(
                    'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 sm:min-h-10',
                    i === active && 'bg-surface-2',
                    o.value === value && 'font-semibold text-accent-text',
                  )}
                >
                  <span className="min-w-0 break-words">{o.label}</span>
                  {o.value === value && <Check aria-hidden className="size-4 shrink-0" />}
                </li>
              </Fragment>
            ))
          ) : (
            <li role="presentation" className="px-3 py-2 text-sm text-muted">
              No match
            </li>
          )}
        </ul>
      )}
      {error ? (
        <p
          id={`${id}-note`}
          role="alert"
          className="flex items-center gap-1 text-sm text-danger-text"
        >
          <AlertCircle aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="text-sm text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

// Date math on YYYY-MM-DD strings at UTC midnight, so the device time zone never shifts a day.
const DAY_MS = 86_400_000;
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const addDays = (iso: string, n: number) =>
  new Date(utc(iso).getTime() + n * DAY_MS).toISOString().slice(0, 10);
/** Same day of month n months away, clamped to the month's last day (Jan 31 + 1 = Feb 28). */
function addMonths(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
const fmtDate = (iso: string, o: Intl.DateTimeFormatOptions) =>
  utc(iso).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** Custom date field: label above, formatted date and calendar icon inside, floating month grid.
 *  Value is YYYY-MM-DD ('' when cleared). Arrow keys move a day/week, PageUp/PageDown a month,
 *  Enter or Space picks, Escape or a click outside closes. `range` tints the days between its ends.
 *  The popover is fixed-position and clamped to the viewport, like Select's menu. */
export function DatePicker({
  label,
  value,
  onChange,
  today,
  range,
  error,
  className,
  id: fixedId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Today's date (YYYY-MM-DD) in the business time zone. */
  today: string;
  range?: readonly [string, string];
  error?: string | null;
  className?: string;
  id?: string;
}) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(value || today);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const first = `${focus.slice(0, 7)}-01`;
  const start = addDays(first, -utc(first).getUTCDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  const pick = (iso: string) => {
    onChange(iso);
    close();
  };

  // Place before paint: below the field, or above when there is more room there; never off-screen.
  useLayoutEffect(() => {
    if (!open || !btn.current || !pop.current) return;
    const r = btn.current.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = pop.current;
    const up = innerHeight - r.bottom < h + 12 && r.top > innerHeight - r.bottom;
    Object.assign(pop.current.style, {
      left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`,
      top: `${Math.max(8, up ? r.top - h - 4 : r.bottom + 4)}px`,
    });
  }, [open]);

  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus();
  }, [open, focus]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const shut = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    addEventListener('scroll', outside, true);
    addEventListener('resize', shut);
    return () => {
      document.removeEventListener('pointerdown', outside);
      removeEventListener('scroll', outside, true);
      removeEventListener('resize', shut);
    };
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // Keep a surrounding <dialog> open: Escape only closes the calendar.
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (!(e.target as HTMLElement).dataset.day) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const months = { PageUp: -1, PageDown: 1 }[e.key];
    if (step === undefined && months === undefined) return;
    e.preventDefault();
    setFocus(step === undefined ? addMonths(focus, months!) : addDays(focus, step));
  };

  const [lo, hi] = range ?? ['', ''];
  const navBtn =
    'grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text sm:size-9';
  const footBtn = 'min-h-11 rounded-lg px-3 text-sm font-semibold hover:bg-surface-2 sm:min-h-9';

  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <span id={`${id}-label`} className="text-sm font-medium">
        {label}
      </span>
      <button
        ref={btn}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={error ? `${id}-note` : undefined}
        aria-invalid={error ? true : undefined}
        onClick={() => {
          if (open) return close(false);
          setFocus(value || today);
          setOpen(true);
        }}
        className="relative flex min-h-11 w-full min-w-0 items-center rounded-lg border border-border bg-surface-2 px-3 text-left text-text transition-colors hover:border-muted aria-expanded:border-accent aria-[invalid=true]:border-danger sm:min-h-10"
      >
        <span
          id={`${id}-value`}
          className={cx('min-w-0 flex-1 truncate pr-7', !value && 'text-muted')}
        >
          {value
            ? fmtDate(value, { month: 'short', day: 'numeric', year: 'numeric' })
            : 'Pick a date'}
        </span>
        <Calendar
          aria-hidden
          className="absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted"
        />
      </button>
      {open && (
        <div
          ref={pop}
          role="dialog"
          aria-label={`${label}: choose date`}
          onKeyDown={onKey}
          onBlur={(e) => {
            // Tab out of the calendar closes it.
            const t = e.relatedTarget as Node | null;
            if (t && !pop.current?.contains(t) && t !== btn.current) setOpen(false);
          }}
          className="fixed z-50 rounded-2xl border border-border bg-surface p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              className={navBtn}
              onClick={() => setFocus(addMonths(focus, -1))}
            >
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <p aria-live="polite" className="font-semibold">
              {fmtDate(first, { month: 'long', year: 'numeric' })}
            </p>
            <button
              type="button"
              aria-label="Next month"
              className={navBtn}
              onClick={() => setFocus(addMonths(focus, 1))}
            >
              <ChevronRight aria-hidden className="size-5" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-y-0.5">
            {WEEKDAYS.map((d) => (
              <span
                key={d}
                aria-hidden
                className="grid h-8 place-items-center text-xs font-semibold text-muted"
              >
                {d}
              </span>
            ))}
            {days.map((d) => {
              const selected = d === value;
              const inRange = !!lo && !!hi && d >= lo && d <= hi && !selected;
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  tabIndex={d === focus ? 0 : -1}
                  aria-label={fmtDate(d, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                  aria-pressed={selected}
                  aria-current={d === today ? 'date' : undefined}
                  onClick={() => pick(d)}
                  className={cx(
                    'num grid size-11 place-items-center rounded-full text-sm transition-colors sm:size-10',
                    selected
                      ? 'bg-gold font-bold text-ink'
                      : cx(
                          'hover:bg-surface-2',
                          inRange && 'bg-gold/15',
                          d.slice(0, 7) !== focus.slice(0, 7) && 'text-muted',
                          d === today && 'font-semibold text-accent-text ring-1 ring-accent-text',
                        ),
                  )}
                >
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
            <button type="button" className={cx(footBtn, 'text-muted')} onClick={() => pick('')}>
              Clear
            </button>
            <button
              type="button"
              className={cx(footBtn, 'text-accent-text')}
              onClick={() => pick(today)}
            >
              Today
            </button>
          </div>
        </div>
      )}
      {error && (
        <p
          id={`${id}-note`}
          role="alert"
          className="flex items-center gap-1 text-sm text-danger-text"
        >
          <AlertCircle aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

/** Keystroke guards for numbers-only fields: pass the new value, apply it only when it matches. */
export const DIGITS = /^\d{0,9}$/;
export const DECIMAL = /^\d{0,9}(\.\d{0,3})?$/;
export const SIGNED_DECIMAL = /^-?\d{0,9}(\.\d{0,3})?$/;

export function PasswordInput(p: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...p} type={show ? 'text' : 'password'} className="pr-12" />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted hover:text-text"
      >
        {show ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
      </button>
    </div>
  );
}

/** Switch with a visible label; native checkbox for keyboard and screen readers. */
export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden
        className="relative h-6 w-10 shrink-0 rounded-full border border-border bg-surface-2 transition-colors peer-checked:border-accent-solid peer-checked:bg-accent-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-text after:transition-transform peer-checked:after:translate-x-4 peer-checked:after:bg-on-accent"
      />
    </label>
  );
}

// ---- CMP-4 Cards ----
export function Card({
  title,
  action,
  className,
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cx('min-w-0 rounded-[14px] border border-border bg-surface p-4 sm:p-5', className)}
    >
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold sm:text-lg">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

// ---- CMP-9 Status chips: always text + color ----
type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger' | 'muted';
const dot: Record<Tone, string> = {
  neutral: 'bg-text',
  accent: 'bg-accent',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-muted',
};
const tint: Record<Tone, string> = {
  neutral: 'bg-surface-2',
  accent: 'bg-accent/15',
  info: 'bg-info/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  danger: 'bg-danger/15',
  muted: 'bg-surface-2 text-muted',
};

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap',
        tint[tone],
      )}
    >
      <span aria-hidden className={cx('size-2 rounded-full', dot[tone])} />
      {children}
    </span>
  );
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Received',
  washing: 'Washing',
  ready: 'Ready',
  claimed: 'Claimed',
};
const STATUS_TONE: Record<OrderStatus, Tone> = {
  received: 'muted',
  washing: 'info',
  ready: 'success',
  claimed: 'accent',
};
export const StatusChip = ({ status }: { status: OrderStatus }) => (
  <Chip tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Chip>
);

const PAY: Record<PaymentState, [Tone, string]> = {
  unpaid: ['danger', 'Unpaid'],
  partial: ['warning', 'Partial'],
  paid: ['success', 'Paid'],
};
export const PaymentChip = ({ state }: { state: PaymentState }) => (
  <Chip tone={PAY[state][0]}>{PAY[state][1]}</Chip>
);

/** A&A badge: gold initials on navy with the blue wave along the bottom. */
export const Logo = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    className={cx(
      'app-logo relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy text-[15px] font-extrabold text-gold after:absolute after:-inset-x-1 after:-bottom-[5px] after:h-[11px] after:rounded-[50%] after:bg-blue',
      className,
    )}
  >
    A&amp;A
  </span>
);

// ---- CMP-7 inline alerts ----
export function Alert({
  tone = 'danger',
  children,
  action,
}: {
  tone?: 'danger' | 'warning' | 'neutral';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === 'neutral' ? 'status' : 'alert'}
      className={cx(
        'flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2',
        tone === 'danger' && 'border-danger bg-danger/10',
        tone === 'warning' && 'border-warning bg-warning/10',
        tone === 'neutral' && 'border-border bg-surface-2',
      )}
    >
      <AlertCircle aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

// ---- CMP-8 Empty, loading, error ----
export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-muted">{message}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert
      action={
        onRetry && (
          <Button size="sm" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    >
      {message}
    </Alert>
  );
}

export const Skeleton = ({ className }: { className?: string }) => (
  <div aria-hidden className={cx('animate-pulse rounded-lg bg-surface-2', className)} />
);

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </div>
  );
}

// ---- Page header: primary action in header (≥ 640 px), full-width bottom bar on mobile ----
export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-[26px] leading-tight font-semibold sm:text-[32px]">{title}</h1>
        {action && <div className="hidden sm:block">{action}</div>}
      </div>
      {action && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface p-3 sm:hidden [&_button]:w-full">
          {action}
        </div>
      )}
    </>
  );
}

export { cx };
