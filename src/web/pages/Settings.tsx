// SCR-10 / FLOW-7 (owner only): Services, Soap mapping, Shop, Backup, Appearance.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Alert,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonRows,
  SubmitButton,
  Toggle,
  cx,
} from '../components/ui';
import { api, errorMessage, qk, type Item, type Service, type Settings } from '../lib/api';
import { cacheShopName } from '../lib/auth';
import { centavosInput, dateTime, milliInput, parseCentavos, parseMilli } from '../lib/format';
import { useTheme, type ThemeChoice } from '../lib/theme';

const TABS = [
  ['services', 'Services'],
  ['soap', 'Soap mapping'],
  ['shop', 'Shop'],
  ['backup', 'Backup'],
  ['appearance', 'Appearance'],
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
        {tab === 'soap' && <SoapTab />}
        {tab === 'shop' && <ShopTab />}
        {tab === 'backup' && <BackupTab />}
        {tab === 'appearance' && <AppearanceTab />}
      </div>
    </>
  );
}

function ServicesTab() {
  const services = useServices();
  if (services.isPending) return <SkeletonRows rows={7} />;
  if (services.isError)
    return <ErrorState message={errorMessage(services.error)} onRetry={() => services.refetch()} />;
  return (
    <ul className="flex flex-col gap-2" aria-label="Services and rates">
      {services.data.map((s) => (
        <ServiceRow key={`${s.id}-${s.rateCentavosPerKg}-${s.isActive}`} service={s} />
      ))}
    </ul>
  );
}

/** Rate edits need an explicit Save (the confirm step); the active switch saves at once. */
function ServiceRow({ service: s }: { service: Service }) {
  const [rate, setRate] = useState(centavosInput(s.rateCentavosPerKg));
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (patch: { rateCentavosPerKg?: number; isActive?: boolean }) =>
      api('PATCH', `/services/${s.id}`, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.services });
      toast('Service saved.');
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const parsed = parseCentavos(rate);
  const dirty = parsed !== s.rateCentavosPerKg;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parsed === null || parsed <= 0) return setError('Rate must be more than zero.');
    setError(null);
    save.mutate({ rateCentavosPerKg: parsed });
  };

  return (
    <li className="rounded-lg border border-border bg-surface p-4">
      <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <div className="font-medium break-words">{s.name}</div>
          <div className="text-sm text-muted">{s.includesSoap ? 'Includes soap' : 'No soap'}</div>
        </div>
        <Field label="Rate per kg" error={error} className="sm:w-40">
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              aria-label={`Rate per kg for ${s.name}`}
            />
          )}
        </Field>
        {dirty && (
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRate(centavosInput(s.rateCentavosPerKg))}
            >
              Cancel
            </Button>
            <SubmitButton size="sm" loading={save.isPending} aria-label={`Save rate for ${s.name}`}>
              Save
            </SubmitButton>
          </div>
        )}
        <div className="sm:w-28">
          <Toggle
            label="Active"
            checked={s.isActive}
            disabled={save.isPending}
            onChange={(v) => save.mutate({ isActive: v })}
          />
        </div>
      </form>
    </li>
  );
}

type MapRow = { itemId: string; qty: string };

function SoapTab() {
  const services = useServices();
  const items = useQuery({
    queryKey: qk.items(false),
    queryFn: () => api<Item[]>('GET', '/inventory-items'),
  });
  const [serviceId, setServiceId] = useState('');
  if (services.isPending || items.isPending) return <SkeletonRows rows={3} />;
  if (services.isError)
    return <ErrorState message={errorMessage(services.error)} onRetry={() => services.refetch()} />;
  if (items.isError)
    return <ErrorState message={errorMessage(items.error)} onRetry={() => items.refetch()} />;
  const service = services.data.find((s) => String(s.id) === serviceId) ?? services.data[0];
  return (
    <div className="flex flex-col gap-4">
      <Field label="Service">
        {(a) => (
          <Select
            {...a}
            value={service ? String(service.id) : ''}
            onChange={(e) => setServiceId(e.target.value)}
          >
            {services.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.includesSoap ? '' : ' (no soap)'}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {service && (
        <MappingEditor
          key={`${service.id}-${JSON.stringify(service.consumables)}`}
          service={service}
          items={items.data}
        />
      )}
    </div>
  );
}

function MappingEditor({ service, items }: { service: Service; items: Item[] }) {
  const [rows, setRows] = useState<MapRow[]>(
    service.consumables.map((c) => ({ itemId: String(c.itemId), qty: milliInput(c.qtyMilli) })),
  );
  const [errors, setErrors] = useState<Record<number, { item?: string; qty?: string }>>({});
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body: { items: { itemId: number; qtyMilli: number }[] }) =>
      api('PUT', `/services/${service.id}/consumables`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.services });
      toast('Soap mapping saved.');
    },
  });
  // Archived items already mapped stay selectable (FAIL-18).
  const options = [
    ...items,
    ...service.consumables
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
      const q = parseMilli(r.qty);
      const err: { item?: string; qty?: string } = {};
      if (!r.itemId) err.item = 'Choose an item.';
      else if (seen.has(r.itemId)) err.item = 'Each item only once.';
      if (q === null || q <= 0) err.qty = 'Quantity must be more than zero.';
      seen.add(r.itemId);
      if (err.item || err.qty) errs[i] = err;
      return { itemId: Number(r.itemId), qtyMilli: q ?? 0 };
    });
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate({ items: out });
  };

  return (
    <Card title="Soap used per load">
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        {!service.includesSoap && (
          <Alert tone="neutral">
            This service does not include soap, so nothing is deducted for it.
          </Alert>
        )}
        {rows.length === 0 && <p className="text-sm text-muted">No soap mapped yet.</p>}
        {rows.map((r, i) => {
          const unit = options.find((o) => String(o.id) === r.itemId)?.unit;
          return (
            <div
              key={i}
              className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-start"
            >
              <Field label="Item" error={errors[i]?.item} className="flex-1">
                {(a) => (
                  <Select
                    {...a}
                    value={r.itemId}
                    onChange={(e) => update(i, { itemId: e.target.value })}
                  >
                    <option value="">Choose an item</option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                label={`Quantity${unit ? ` (${unit})` : ''}`}
                error={errors[i]?.qty}
                className="sm:w-40"
              >
                {(a) => (
                  <Input
                    {...a}
                    inputMode="decimal"
                    value={r.qty}
                    onChange={(e) => update(i, { qty: e.target.value })}
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                className="sm:mt-6"
                onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
                aria-label={`Remove row ${i + 1}`}
              >
                <Trash2 aria-hidden className="size-4" />
                <span className="sm:sr-only">Remove</span>
              </Button>
            </div>
          );
        })}
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            onClick={() => setRows((x) => [...x, { itemId: '', qty: '' }])}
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

function ShopTab() {
  const settings = useSettings();
  if (settings.isPending) return <SkeletonRows rows={3} />;
  if (settings.isError)
    return <ErrorState message={errorMessage(settings.error)} onRetry={() => settings.refetch()} />;
  return <ShopForm settings={settings.data} />;
}

function ShopForm({ settings }: { settings: Settings }) {
  const [name, setName] = useState(settings['shop.name'] ?? '');
  const [address, setAddress] = useState(settings['shop.address'] ?? '');
  const [phone, setPhone] = useState(settings['shop.phone'] ?? '');
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () =>
      api<Settings>('PATCH', '/settings', {
        'shop.name': name.trim(),
        'shop.address': address.trim(),
        'shop.phone': phone.trim(),
      }),
    onSuccess: (s) => {
      qc.setQueryData(qk.settings, s);
      cacheShopName(s['shop.name']);
      toast('Shop info saved.');
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Shop name is required.');
    setError(null);
    save.mutate();
  };
  return (
    <Card>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field label="Shop name" error={error}>
          {(a) => (
            <Input {...a} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Address" optional>
          {(a) => (
            <Input
              {...a}
              maxLength={200}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          )}
        </Field>
        <Field label="Phone" optional>
          {(a) => (
            <Input
              {...a}
              type="tel"
              maxLength={20}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
        </Field>
        <div>
          <SubmitButton loading={save.isPending}>Save shop info</SubmitButton>
        </div>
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

function AppearanceTab() {
  const theme = useTheme();
  return (
    <Card>
      <fieldset>
        <legend className="mb-2 font-semibold">Appearance</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          {(
            [
              ['dark', 'Dark'],
              ['light', 'Light'],
              ['system', 'System'],
            ] as [ThemeChoice, string][]
          ).map(([c, label]) => (
            <label
              key={c}
              className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 has-checked:border-accent-solid has-checked:bg-surface-2"
            >
              <input
                type="radio"
                name="theme"
                value={c}
                checked={theme.choice === c}
                onChange={() => theme.set(c)}
              />
              {label}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">Saved on this browser.</p>
      </fieldset>
    </Card>
  );
}
