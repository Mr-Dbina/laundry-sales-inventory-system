// CMP-1, CMP-2, CMP-4, CMP-7 (inline alerts), CMP-8, CMP-9. Colors come from tokens only.
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import {
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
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

export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={cx(control, 'pr-8', className)} {...p} />
);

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
      'relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-navy text-[15px] font-extrabold text-gold after:absolute after:-inset-x-1 after:-bottom-[5px] after:h-[11px] after:rounded-[50%] after:bg-blue',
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
