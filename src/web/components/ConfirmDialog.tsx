// Shared confirmation for every delete, remove and void action.
import { Trash2, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { errorMessage } from '../lib/api';
import { Dialog } from './Dialog';
import { Alert, Button } from './ui';

export function ConfirmDialog({
  title,
  subject,
  confirmLabel,
  icon: Icon = Trash2,
  run,
  onClose,
  children,
}: {
  title: string;
  /** What is about to be deleted, shown next to the icon. */
  subject: string;
  confirmLabel: string;
  icon?: LucideIcon;
  run: { mutate: () => void; isPending: boolean; error: unknown };
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
          {/* Focused first, so a stray Enter never deletes. */}
          <Button data-autofocus onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger-solid" loading={run.isPending} onClick={() => run.mutate()}>
            {!run.isPending && <Icon aria-hidden className="size-4" />}
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {run.error != null && <Alert>{errorMessage(run.error)}</Alert>}
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-danger/15 text-danger-text">
            <Icon aria-hidden className="size-5" />
          </span>
          <p className="min-w-0 font-semibold break-words">{subject}</p>
        </div>
        {children}
      </div>
    </Dialog>
  );
}
