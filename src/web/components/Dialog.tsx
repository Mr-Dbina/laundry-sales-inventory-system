// CMP-6: native <dialog> gives the focus trap (inert page) and Escape; we add overlay click,
// focus return to the trigger, and the drawer/modal layouts.
import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cx } from './ui';

export function Dialog({
  title,
  onClose,
  variant = 'modal',
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  variant?: 'modal' | 'drawer';
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const d = ref.current!;
    const trigger = document.activeElement as HTMLElement | null;
    d.showModal();
    // showModal focuses the Close button; forms start on their first typing field instead,
    // confirmations on Cancel.
    d.querySelector<HTMLElement>(
      'input:not([type=radio]), select, textarea, [data-autofocus]',
    )?.focus();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    d.addEventListener('cancel', onCancel);
    return () => {
      d.removeEventListener('cancel', onCancel);
      d.close();
      trigger?.focus?.();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClick={(e) => e.target === ref.current && close.current()}
      className={cx(
        'max-h-none max-w-none overflow-hidden border-border bg-surface p-0 shadow-2xl',
        // Phones: bottom sheet. Wider: right drawer or centered modal.
        'max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:h-auto max-sm:max-h-[92dvh] max-sm:w-full max-sm:rounded-t-2xl max-sm:border-t',
        variant === 'drawer'
          ? 'sm:m-0 sm:ml-auto sm:h-dvh sm:w-[440px] sm:border-l'
          : 'sm:m-auto sm:h-fit sm:max-h-[90dvh] sm:w-[calc(100%-2rem)] sm:max-w-[460px] sm:rounded-2xl sm:border',
      )}
    >
      <div
        className={cx(
          'flex max-h-[92dvh] flex-col',
          variant === 'drawer' ? 'sm:h-full sm:max-h-none' : 'sm:max-h-[90dvh]',
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-6">
          <h2 id={titleId} className="text-lg font-semibold sm:text-xl">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => close.current()}
            aria-label="Close"
            className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">{children}</div>
        {footer && <div className="border-t border-border px-4 py-3 sm:px-6">{footer}</div>}
      </div>
    </dialog>
  );
}
