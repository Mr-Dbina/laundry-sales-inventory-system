// SCR-9 (owner only). Temporary passwords are shown once, then gone.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  DEFAULT_STAFF_PERMISSIONS,
  PERMISSION_KEYS,
  type PermissionKey,
  type Permissions,
} from '../../shared/permissions';
import { DataTable } from '../components/DataTable';
import { Dialog } from '../components/Dialog';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Alert,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SkeletonRows,
  SubmitButton,
  Toggle,
} from '../components/ui';
import { api, errorMessage, qk, type StaffUser } from '../lib/api';
import { dateTime } from '../lib/format';

const PERMISSION_LABEL: Record<PermissionKey, string> = {
  'orders.create': 'Create orders',
  'orders.update_status': 'Update order status',
  'payments.record': 'Record payments',
  'inventory.view': 'View inventory',
  'inventory.manage': 'Manage inventory',
  'analytics.view': 'View dashboard and reports',
};

type Modal =
  | { kind: 'create' }
  | { kind: 'edit'; user: StaffUser }
  | { kind: 'password'; username: string; password: string }
  | { kind: 'delete'; user: StaffUser }
  | null;

export function StaffPage() {
  usePageTitle('Staff');
  const [modal, setModal] = useState<Modal>(null);
  const toast = useToast();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: qk.users, queryFn: () => api<StaffUser[]>('GET', '/users') });
  const remove = useMutation({
    mutationFn: (u: StaffUser) => api('DELETE', `/users/${u.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.users });
      toast('Staff removed.');
      setModal(null);
    },
  });
  const reset = useMutation({
    mutationFn: (u: StaffUser) =>
      api<{ temporaryPassword: string }>('POST', `/users/${u.id}/reset-password`),
    onSuccess: (r, u) =>
      setModal({ kind: 'password', username: u.username, password: r.temporaryPassword }),
    onError: (e) => toast(errorMessage(e), 'danger'),
  });

  const addButton = (
    <Button variant="primary" onClick={() => setModal({ kind: 'create' })}>
      Add staff
    </Button>
  );

  return (
    <>
      <PageHeader title="Staff" action={addButton} />
      {query.isPending ? (
        <SkeletonRows />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : !query.data.length ? (
        <EmptyState message="No staff yet." action={addButton} />
      ) : (
        <DataTable
          caption="Staff accounts"
          rows={query.data}
          rowKey={(u) => u.id}
          columns={[
            {
              header: 'Name',
              primary: true,
              cell: (u) => <span className="break-words">{u.displayName}</span>,
            },
            {
              header: 'Username',
              cell: (u) => <span className="font-mono text-sm">{u.username}</span>,
            },
            { header: 'Role', cell: (u) => (u.role === 'owner' ? 'Owner' : 'Staff') },
            {
              header: 'Active',
              cell: (u) =>
                u.isActive ? (
                  <Chip tone="success">Active</Chip>
                ) : (
                  <Chip tone="muted">Inactive</Chip>
                ),
            },
            {
              header: 'Last sign-in',
              cell: (u) => (u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Never'),
            },
            {
              header: 'Actions',
              cell: (u) =>
                u.role === 'staff' && (
                  <div className="flex flex-wrap justify-end gap-2 sm:justify-start">
                    <Button
                      size="sm"
                      onClick={() => setModal({ kind: 'edit', user: u })}
                      aria-label={`Edit ${u.displayName}`}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      loading={reset.isPending && reset.variables?.id === u.id}
                      onClick={() => reset.mutate(u)}
                      aria-label={`Reset password for ${u.displayName}`}
                    >
                      Reset password
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        remove.reset();
                        setModal({ kind: 'delete', user: u });
                      }}
                      aria-label={`Remove ${u.displayName}`}
                    >
                      Remove
                    </Button>
                  </div>
                ),
            },
          ]}
        />
      )}
      {modal?.kind === 'create' && (
        <StaffForm
          onClose={() => setModal(null)}
          onCreated={(username, password) => setModal({ kind: 'password', username, password })}
        />
      )}
      {modal?.kind === 'edit' && <StaffForm user={modal.user} onClose={() => setModal(null)} />}
      {modal?.kind === 'delete' && (
        <Dialog
          title={`Remove ${modal.user.displayName}?`}
          onClose={() => setModal(null)}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={remove.isPending}
                onClick={() => remove.mutate(modal.user)}
              >
                Remove staff
              </Button>
            </div>
          }
        >
          {remove.isError && <Alert>{errorMessage(remove.error)}</Alert>}
          <p>
            <span className="font-mono">{modal.user.username}</span> is signed out and can no longer
            sign in. Orders and payments they recorded stay in the history.
          </p>
        </Dialog>
      )}
      {modal?.kind === 'password' && (
        <Dialog
          title="Temporary password"
          onClose={() => setModal(null)}
          footer={
            <div className="flex justify-end">
              <Button variant="primary" onClick={() => setModal(null)}>
                Done
              </Button>
            </div>
          }
        >
          <p className="mb-3">
            Give this password to <span className="font-mono">{modal.username}</span>. It is shown
            only once.
          </p>
          <p
            className="rounded-lg bg-surface-2 px-3 py-3 text-center font-mono text-xl break-all select-all"
            data-testid="temp-password"
          >
            {modal.password}
          </p>
        </Dialog>
      )}
    </>
  );
}

function StaffForm({
  user,
  onClose,
  onCreated,
}: {
  user?: StaffUser;
  onClose: () => void;
  onCreated?: (username: string, password: string) => void;
}) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [perms, setPerms] = useState<Permissions>(user?.permissions ?? DEFAULT_STAFF_PERMISSIONS);
  const [active, setActive] = useState(user?.isActive ?? true);
  const [errors, setErrors] = useState<{ username?: string; displayName?: string }>({});
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () =>
      user
        ? api('PATCH', `/users/${user.id}`, {
            displayName: displayName.trim(),
            permissions: perms,
            isActive: active,
          })
        : api<{ temporaryPassword: string; user: StaffUser }>('POST', '/users', {
            username: username.trim(),
            displayName: displayName.trim(),
            role: 'staff',
            permissions: perms,
          }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: qk.users });
      if (!user && r && onCreated) {
        const created = r as { temporaryPassword: string; user: StaffUser };
        onCreated(created.user.username, created.temporaryPassword);
      } else {
        toast('Staff updated.');
        onClose();
      }
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = {
      username:
        user || /^[A-Za-z0-9._-]{3,40}$/.test(username.trim())
          ? undefined
          : 'Use 3 to 40 letters, numbers, dot, dash, or underscore.',
      displayName: displayName.trim() ? undefined : 'Display name is required.',
    };
    setErrors(errs);
    if (!errs.username && !errs.displayName) save.mutate();
  };

  return (
    <Dialog
      title={user ? `Edit ${user.displayName}` : 'Add staff'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton form="staff" loading={save.isPending}>
            {user ? 'Save changes' : 'Add staff'}
          </SubmitButton>
        </div>
      }
    >
      <form id="staff" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        {!user && (
          <Field label="Username" error={errors.username}>
            {(a) => (
              <Input
                {...a}
                autoFocus
                autoCapitalize="none"
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="Display name" error={errors.displayName}>
          {(a) => (
            <Input
              {...a}
              autoFocus={!!user}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          )}
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Permissions</legend>
          {PERMISSION_KEYS.map((k) => (
            <Toggle
              key={k}
              label={PERMISSION_LABEL[k]}
              checked={perms[k]}
              onChange={(v) => setPerms((p) => ({ ...p, [k]: v }))}
            />
          ))}
        </fieldset>
        {user && <Toggle label="Active" checked={active} onChange={setActive} />}
      </form>
    </Dialog>
  );
}
