// SCR-10 / FLOW-7 (owner only): Services, Contracts, Soap mapping, Backup, Account. Theme lives in the sidebar.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dialog } from '../components/Dialog';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Alert,
  Button,
  Card,
  DIGITS,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  MONEY,
  PageHeader,
  PasswordInput,
  Select,
  SkeletonRows,
  SubmitButton,
  cx,
} from '../components/ui';
import {
  api,
  errorMessage,
  qk,
  type Addon,
  type Item,
  type Service,
  type Settings,
} from '../lib/api';
import { DEFAULT_MILLI_PER_LOAD } from '../../shared/inventory';
import { isDropOff, type Contract } from '../../shared/pricing';
import { centavosInput, dateTime, parseCentavos, peso } from '../lib/format';

const TABS = [
  ['services', 'Services'],
  ['contracts', 'Contracts'],
  ['soap', 'Soap mapping'],
  ['backup', 'Backup'],
  ['account', 'Account'],
] as const;

const useServices = () =>
  useQuery({ queryKey: qk.services, queryFn: () => api<Service[]>('GET', '/services') });
const useSettings = () =>
  useQuery({ queryKey: qk.settings, queryFn: () => api<Settings>('GET', '/settings') });

export function SettingsPage() {
  usePageTitle('Settings');
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'services';
  return (
    <>
      <PageHeader title="Settings" />
      <div
        role="tablist"
        aria-label="Settings"
        className="mb-6 flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map(([t, label]) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setParams({ tab: t }, { replace: true })}
            className={cx(
              '-mb-px min-h-11 border-b-2 px-3 text-sm',
              tab === t
                ? 'border-accent font-semibold text-text'
                : 'border-transparent text-muted hover:text-text',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="max-w-[720px]">
        {tab === 'services' && <ServicesTab />}
        {tab === 'contracts' && <ContractsTab />}
        {tab === 'soap' && <SoapTab />}
        {tab === 'backup' && <BackupTab />}
        {tab === 'account' && <AccountTab />}
      </div>
    </>
  );
}

function ServicesTab() {
  const services = useServices();
  const addons = useQuery({ queryKey: qk.addons, queryFn: () => api<Addon[]>('GET', '/addons') });
  if (services.isPending || addons.isPending) return <SkeletonRows rows={7} />;
  if (services.isError)
    return <ErrorState message={errorMessage(services.error)} onRetry={() => services.refetch()} />;
  if (addons.isError)
    return <ErrorState message={errorMessage(addons.error)} onRetry={() => addons.refetch()} />;
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-2" aria-label="Services and prices">
        {/* Old example services stay in the DB for past orders but are not shown. */}
        {services.data
          .filter((s) => s.isActive)
          .map((s) => (
            <PriceRow
              key={`${s.id}-${s.pricePerLoadCentavos}`}
              name={s.name}
              sub={s.includesSoap ? 'Includes soap' : 'No soap'}
              price={s.pricePerLoadCentavos}
              label="Price per load"
              path={`/services/${s.id}`}
              field="pricePerLoadCentavos"
              queryKey={qk.services}
            />
          ))}
      </ul>
      <ul className="flex flex-col gap-2" aria-label="Add-ons and prices">
        {addons.data.map((a) => (
          <PriceRow
            key={`${a.id}-${a.priceCentavos}`}
            name={a.name}
            sub="Add-on"
            price={a.priceCentavos}
            label="Price"
            path={`/addons/${a.id}`}
            field="priceCentavos"
            queryKey={qk.addons}
          />
        ))}
      </ul>
    </div>
  );
}

/** Price edits need an explicit Save (the confirm step). No Active switch (owner, 2026-12-19):
 *  shop services must not be turned off by accident and vanish from New order. */
function PriceRow({
  name,
  sub,
  price,
  label,
  path,
  field,
  queryKey,
}: {
  name: string;
  sub: string;
  price: number;
  label: string;
  path: string;
  field: 'pricePerLoadCentavos' | 'priceCentavos';
  queryKey: readonly string[];
}) {
  const [rate, setRate] = useState(centavosInput(price));
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (patch: Record<string, number>) => api('PATCH', path, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey });
      toast('Saved.');
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const parsed = parseCentavos(rate);
  const dirty = parsed !== price;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parsed === null || parsed <= 0) return setError('Price must be more than zero.');
    setError(null);
    save.mutate({ [field]: parsed });
  };

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <div className="font-medium break-words">{name}</div>
          <div className="text-sm text-muted">{sub}</div>
        </div>
        <Field label={label} error={error} className="sm:w-40">
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              value={rate}
              onChange={(e) => MONEY.test(e.target.value) && setRate(e.target.value)}
              aria-label={`${label} for ${name}`}
            />
          )}
        </Field>
        {dirty && (
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRate(centavosInput(price))}>
              Cancel
            </Button>
            <SubmitButton size="sm" loading={save.isPending} aria-label={`Save price for ${name}`}>
              Save
            </SubmitButton>
          </div>
        )}
      </form>
    </li>
  );
}

type ContractModal = { kind: 'form' | 'remove'; contract?: Contract } | null;

/** Fixed drop-off prices for office customers. New order matches them by customer name. */
function ContractsTab() {
  const services = useServices();
  const contracts = useQuery({
    queryKey: qk.contracts,
    queryFn: () => api<Contract[]>('GET', '/contracts'),
  });
  const [modal, setModal] = useState<ContractModal>(null);
  if (services.isPending || contracts.isPending) return <SkeletonRows rows={3} />;
  if (services.isError)
    return <ErrorState message={errorMessage(services.error)} onRetry={() => services.refetch()} />;
  if (contracts.isError)
    return (
      <ErrorState message={errorMessage(contracts.error)} onRetry={() => contracts.refetch()} />
    );
  const dropOffs = services.data.filter((s) => s.isActive && isDropOff(s.name));
  const close = () => setModal(null);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">
        Contract prices apply on New order when the customer name matches. Drop-off services only.
      </p>
      <Button
        variant="primary"
        className="self-start"
        onClick={() => setModal({ kind: 'form' })}
        disabled={!dropOffs.length}
      >
        <Plus aria-hidden className="size-4" />
        Add contract
      </Button>
      {!contracts.data.length ? (
        <EmptyState message="No contracts yet." />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Contracts">
          {contracts.data.map((c) => (
            <li
              key={c.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border bg-surface p-4"
            >
              <div className="min-w-0">
                <div className="font-medium break-words">{c.customerName}</div>
                {c.prices.map((p) => (
                  <div key={p.serviceId} className="text-sm text-muted">
                    {services.data.find((s) => s.id === p.serviceId)?.name}:{' '}
                    <span className="num text-text">{peso(p.priceCentavos)}</span> per load
                  </div>
                ))}
              </div>
              <div className="flex shrink-0 gap-1">
                <IconButton
                  label={`Edit contract ${c.customerName}`}
                  onClick={() => setModal({ kind: 'form', contract: c })}
                >
                  <Pencil aria-hidden className="size-4" />
                </IconButton>
                <IconButton
                  label={`Remove contract ${c.customerName}`}
                  variant="danger"
                  onClick={() => setModal({ kind: 'remove', contract: c })}
                >
                  <Trash2 aria-hidden className="size-4" />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {modal?.kind === 'form' && (
        <ContractForm contract={modal.contract} services={dropOffs} onClose={close} />
      )}
      {modal?.kind === 'remove' && <RemoveContract contract={modal.contract!} onClose={close} />}
    </div>
  );
}

function ContractForm({
  contract,
  services,
  onClose,
}: {
  contract?: Contract;
  services: Service[];
  onClose: () => void;
}) {
  const [name, setName] = useState(contract?.customerName ?? '');
  const [prices, setPrices] = useState<Record<number, string>>(
    Object.fromEntries(
      (contract?.prices ?? []).map((p) => [p.serviceId, centavosInput(p.priceCentavos)]),
    ),
  );
  const [errors, setErrors] = useState<{ name?: string; prices?: string }>({});
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body: Omit<Contract, 'id'>) =>
      contract ? api('PUT', `/contracts/${contract.id}`, body) : api('POST', '/contracts', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.contracts });
      toast('Contract saved.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const filled = services
      .filter((s) => prices[s.id]?.trim())
      .map((s) => ({ serviceId: s.id, priceCentavos: parseCentavos(prices[s.id]!) ?? 0 }));
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = 'Customer name is required.';
    if (!filled.length) errs.prices = 'Enter at least one contract price.';
    else if (filled.some((p) => p.priceCentavos <= 0))
      errs.prices = 'Price must be more than zero.';
    setErrors(errs);
    if (!errs.name && !errs.prices) save.mutate({ customerName: name.trim(), prices: filled });
  };

  return (
    <Dialog
      title={contract ? 'Edit contract' : 'Add contract'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton form="contract" loading={save.isPending}>
            Save contract
          </SubmitButton>
        </div>
      }
    >
      <form id="contract" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field label="Customer name" hint="Type this same name on New order." error={errors.name}>
          {(a) => (
            <Input
              {...a}
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        {services.map((s) => (
          <Field
            key={s.id}
            label={`${s.name} (₱ per load)`}
            hint={`Shop price ${peso(s.pricePerLoadCentavos)}. Leave blank to use it.`}
          >
            {(a) => (
              <Input
                {...a}
                inputMode="decimal"
                value={prices[s.id] ?? ''}
                onChange={(e) =>
                  MONEY.test(e.target.value) && setPrices((p) => ({ ...p, [s.id]: e.target.value }))
                }
              />
            )}
          </Field>
        ))}
        {errors.prices && <Alert>{errors.prices}</Alert>}
      </form>
    </Dialog>
  );
}

function RemoveContract({ contract, onClose }: { contract: Contract; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/contracts/${contract.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.contracts });
      toast('Contract removed.');
      onClose();
    },
  });
  return (
    <Dialog
      title="Remove contract?"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
            Remove contract
          </Button>
        </div>
      }
    >
      {remove.isError && <Alert>{errorMessage(remove.error)}</Alert>}
      <p className="break-words">
        New orders for {contract.customerName} will use shop prices. Past orders keep their saved
        prices.
      </p>
    </Dialog>
  );
}

type MapRow = { itemId: string; per: string };

function SoapTab() {
  const services = useServices();
  const addons = useQuery({ queryKey: qk.addons, queryFn: () => api<Addon[]>('GET', '/addons') });
  const items = useQuery({
    queryKey: qk.items,
    queryFn: () => api<Item[]>('GET', '/inventory-items'),
  });
  const [pick, setPick] = useState('');
  if (services.isPending || addons.isPending || items.isPending) return <SkeletonRows rows={3} />;
  for (const q of [services, addons, items])
    if (q.isError)
      return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  // Value is "s:<id>" for a service (per load) or "a:<id>" for an add-on (per qty).
  const targets: Target[] = [
    ...services
      .data!.filter((s) => s.isActive)
      .map((s) => ({
        key: `s:${s.id}`,
        label: `${s.name}${s.includesSoap ? '' : ' (no soap)'}`,
        path: `/services/${s.id}/consumables`,
        consumables: s.consumables,
        per: 'load' as const,
        noSoap: !s.includesSoap,
      })),
    ...addons
      .data!.filter((a) => a.isActive)
      .map((a) => ({
        key: `a:${a.id}`,
        label: a.name,
        path: `/addons/${a.id}/consumables`,
        consumables: a.consumables,
        per: 'add-on' as const,
        noSoap: false,
      })),
  ];
  const target = targets.find((t) => t.key === pick) ?? targets[0];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">
        Enter how many loads one unit covers. Default: 1 pc = 15 loads (0.065 pc each). Services
        deduct per load; add-ons deduct per quantity sold. Dryer and wash extensions use no stock.
      </p>
      <Select
        label="Service or add-on"
        value={target?.key ?? ''}
        onChange={setPick}
        options={targets.map((t) => ({
          value: t.key,
          label: t.label,
          group: t.per === 'load' ? 'Services (per load)' : 'Add-ons (per quantity)',
        }))}
      />
      {target && (
        <MappingEditor
          key={`${target.key}-${JSON.stringify(target.consumables)}`}
          target={target}
          items={items.data!}
        />
      )}
    </div>
  );
}

type Target = {
  key: string;
  label: string;
  path: string;
  consumables: Service['consumables'];
  per: 'load' | 'add-on';
  noSoap: boolean;
};

// The owner thinks in "1 pc covers 15 loads"; the API stores milli-units used per load/add-on.
// 15 is the shop default, 65 milli (1000/65 ≈ 15.4), not 1000/15 = 67.
const perUnit = (qtyMilli: number) => String(Math.max(1, Math.round(1000 / qtyMilli)));
const toMilli = (per: number) => (per === 15 ? DEFAULT_MILLI_PER_LOAD : Math.round(1000 / per));

function MappingEditor({ target, items }: { target: Target; items: Item[] }) {
  const [rows, setRows] = useState<MapRow[]>(
    target.consumables.map((c) => ({ itemId: String(c.itemId), per: perUnit(c.qtyMilli) })),
  );
  const [errors, setErrors] = useState<Record<number, { item?: string; per?: string }>>({});
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body: { items: { itemId: number; qtyMilli: number }[] }) =>
      api('PUT', target.path, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: target.per === 'load' ? qk.services : qk.addons });
      qc.invalidateQueries({ queryKey: ['items'] });
      toast('Soap mapping saved.');
    },
  });
  // Archived items already mapped stay selectable (FAIL-18).
  const options = [
    ...items,
    ...target.consumables
      .filter((c) => !items.some((i) => i.id === c.itemId))
      .map((c) => ({ id: c.itemId, name: `${c.itemName} (archived)`, unit: c.unit })),
  ];

  const update = (i: number, patch: Partial<MapRow>) =>
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    const seen = new Set<string>();
    const out = rows.map((r, i) => {
      const n = Number(r.per);
      const err: { item?: string; per?: string } = {};
      if (!r.itemId) err.item = 'Choose an item.';
      else if (seen.has(r.itemId)) err.item = 'Each item only once.';
      if (!r.per || n < 1 || n > 1000) err.per = 'Enter a whole number from 1 to 1000.';
      seen.add(r.itemId);
      if (err.item || err.per) errs[i] = err;
      return { itemId: Number(r.itemId), qtyMilli: toMilli(n) };
    });
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate({ items: out });
  };

  return (
    <Card title={target.per === 'load' ? 'Stock used per load' : 'Stock used per add-on'}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        {target.noSoap && (
          <Alert tone="neutral">
            This service does not include soap, so nothing is deducted for it.
          </Alert>
        )}
        {rows.length === 0 && <p className="text-sm text-muted">No soap mapped yet.</p>}
        {rows.map((r, i) => {
          const unit = options.find((o) => String(o.id) === r.itemId)?.unit ?? 'unit';
          const n = Number(r.per);
          return (
            <div
              key={i}
              className="grid grid-cols-[1fr_auto] items-start gap-2 sm:grid-cols-[1fr_12rem_auto]"
            >
              <Select
                label="Item"
                className="col-span-2 sm:col-span-1"
                value={r.itemId}
                onChange={(v) => update(i, { itemId: v })}
                placeholder="Choose an item"
                error={errors[i]?.item}
                options={options.map((o) => ({ value: String(o.id), label: o.name }))}
              />
              <Field
                label={`${target.per === 'load' ? 'Loads' : 'Add-ons'} per ${unit}`}
                error={errors[i]?.per}
                hint={
                  n >= 1 && n <= 1000 ? `${(toMilli(n) / 1000).toFixed(3)} ${unit} each` : undefined
                }
              >
                {(a) => (
                  <Input
                    {...a}
                    inputMode="numeric"
                    value={r.per}
                    onChange={(e) =>
                      DIGITS.test(e.target.value) && update(i, { per: e.target.value })
                    }
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                className="mt-6 min-w-11 px-0"
                onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
                aria-label={`Remove row ${i + 1}`}
                title="Remove"
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          );
        })}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            onClick={() => setRows((x) => [...x, { itemId: '', per: '15' }])}
            disabled={!items.length}
          >
            <Plus aria-hidden className="size-4" />
            Add item
          </Button>
          <SubmitButton loading={save.isPending}>Save mapping</SubmitButton>
        </div>
        {!items.length && <p className="text-sm text-muted">Add soaps in Inventory first.</p>}
      </form>
    </Card>
  );
}

const NO_PASSWORDS = { current: '', next: '', repeat: '' };

function AccountTab() {
  const [values, setValues] = useState(NO_PASSWORDS);
  const [errors, setErrors] = useState<Partial<typeof NO_PASSWORDS>>({});
  const toast = useToast();
  const save = useMutation({
    mutationFn: () =>
      api('POST', '/auth/change-password', {
        currentPassword: values.current,
        newPassword: values.next,
      }),
    onSuccess: () => {
      setValues(NO_PASSWORDS);
      toast('Password changed.');
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!values.current) errs.current = 'Current password is required.';
    if (values.next.length < 8) errs.next = 'Use at least 8 characters.';
    if (values.repeat !== values.next) errs.repeat = 'The new passwords do not match.';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };

  const field = (key: keyof typeof NO_PASSWORDS, label: string, autoComplete: string) => (
    <Field label={label} error={errors[key]}>
      {(a) => (
        <PasswordInput
          {...a}
          autoComplete={autoComplete}
          maxLength={200}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
        />
      )}
    </Field>
  );

  return (
    <Card title="Change password">
      <form onSubmit={submit} noValidate className="flex max-w-sm flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        {field('current', 'Current password', 'current-password')}
        {field('next', 'New password', 'new-password')}
        {field('repeat', 'Repeat new password', 'new-password')}
        <p className="text-sm text-muted">
          Other devices signed in to this account are signed out.
        </p>
        <SubmitButton loading={save.isPending}>Change password</SubmitButton>
      </form>
    </Card>
  );
}

function BackupTab() {
  const settings = useSettings();
  if (settings.isPending) return <SkeletonRows rows={2} />;
  if (settings.isError)
    return <ErrorState message={errorMessage(settings.error)} onRetry={() => settings.refetch()} />;
  const s = settings.data;
  const failed = s['backup.last_status'] === 'failed' || s['backup.last_status'] === 'error';
  const size = Number(s['backup.last_size_bytes']);
  return (
    <Card title="Last backup">
      <dl className="divide-y divide-border text-sm">
        <div className="flex justify-between gap-4 py-2">
          <dt className="text-muted">Last success</dt>
          <dd>{s['backup.last_success_at'] ? dateTime(s['backup.last_success_at']) : 'Never'}</dd>
        </div>
        <div className="flex justify-between gap-4 py-2">
          <dt className="text-muted">Size</dt>
          <dd className="num">{size ? `${(size / 1_048_576).toFixed(1)} MB` : '—'}</dd>
        </div>
        <div className="flex justify-between gap-4 py-2">
          <dt className="text-muted">Result</dt>
          <dd className={cx(failed && 'font-semibold text-danger-text')}>
            {s['backup.last_status'] ?? '—'}
          </dd>
        </div>
      </dl>
      {failed && s['backup.last_error'] && (
        <div className="mt-3">
          <Alert>{s['backup.last_error']}</Alert>
        </div>
      )}
      <p className="mt-3 text-sm text-muted">Backups run on a schedule on the shop PC.</p>
    </Card>
  );
}
