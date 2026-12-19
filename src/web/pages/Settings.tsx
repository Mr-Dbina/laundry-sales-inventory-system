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
import {
  api,
  errorMessage,
  qk,
  type Addon,
  type Item,
  type Service,
  type Settings,
} from '../lib/api';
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
  const addons = useQuery({ queryKey: qk.addons, queryFn: () => api<Addon[]>('GET', '/addons') });
  if (services.isPending || addons.isPending) return <SkeletonRows rows={7} />;
  if (services.isError)
    return <ErrorState message={errorMessage(services.error)} onRetry={() => services.refetch()} />;
  if (addons.isError)
    return <ErrorState message={errorMessage(addons.error)} onRetry={() => addons.refetch()} />;
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-2" aria-label="Services and prices">
        {services.data.map((s) => (
          <PriceRow
            key={`${s.id}-${s.pricePerLoadCentavos}-${s.isActive}`}
            name={s.name}
            sub={s.includesSoap ? 'Includes soap' : 'No soap'}
            price={s.pricePerLoadCentavos}
            isActive={s.isActive}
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
            key={`${a.id}-${a.priceCentavos}-${a.isActive}`}
            name={a.name}
            sub="Add-on"
            price={a.priceCentavos}
            isActive={a.isActive}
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

/** Price edits need an explicit Save (the confirm step); the active switch saves at once. */
function PriceRow({
  name,
  sub,
  price,
  isActive,
  label,
  path,
  field,
  queryKey,
}: {
  name: string;
  sub: string;
  price: number;
  isActive: boolean;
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
    mutationFn: (patch: Record<string, number | boolean>) => api('PATCH', path, patch),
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
              onChange={(e) => setRate(e.target.value)}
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
        <div className="sm:w-28">
          <Toggle
            label="Active"
            checked={isActive}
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
  const addons = useQuery({ queryKey: qk.addons, queryFn: () => api<Addon[]>('GET', '/addons') });
  const items = useQuery({
    queryKey: qk.items(false),
    queryFn: () => api<Item[]>('GET', '/inventory-items'),
  });
  const [pick, setPick] = useState('');
  if (services.isPending || addons.isPending || items.isPending) return <SkeletonRows rows={3} />;
  for (const q of [services, addons, items])
    if (q.isError)
      return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  // Value is "s:<id>" for a service (per load) or "a:<id>" for an add-on (per qty).
  const targets: Target[] = [
    ...services.data!.map((s) => ({
      key: `s:${s.id}`,
      label: `${s.name}${s.includesSoap ? '' : ' (no soap)'}`,
      path: `/services/${s.id}/consumables`,
      consumables: s.consumables,
      per: 'load' as const,
      noSoap: !s.includesSoap,
    })),
    ...addons.data!.map((a) => ({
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
        Default is 1:10: 0.1 unit per load, so 1 L covers 10 loads. Services deduct per load;
        add-ons deduct per quantity sold. Dryer extension uses no stock.
      </p>
      <Field label="Service or add-on">
        {(a) => (
          <Select {...a} value={target?.key ?? ''} onChange={(e) => setPick(e.target.value)}>
            <optgroup label="Services (per load)">
              {targets
                .filter((t) => t.per === 'load')
                .map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Add-ons (per quantity)">
              {targets
                .filter((t) => t.per === 'add-on')
                .map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
            </optgroup>
          </Select>
        )}
      </Field>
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

/** "0.100 unit/load = 10 loads per unit"; "~" when 1 unit does not divide evenly. */
function ratioHint(qtyText: string, per: Target['per']) {
  const q = parseMilli(qtyText);
  if (q === null || q <= 0) return undefined;
  const n = Math.floor(1000 / q);
  const unit = (q / 1000).toFixed(3);
  return `${unit} unit/${per} = ${1000 % q ? '~' : ''}${n} ${per === 'load' ? 'loads' : 'add-ons'} per unit`;
}

function MappingEditor({ target, items }: { target: Target; items: Item[] }) {
  const [rows, setRows] = useState<MapRow[]>(
    target.consumables.map((c) => ({ itemId: String(c.itemId), qty: milliInput(c.qtyMilli) })),
  );
  const [errors, setErrors] = useState<Record<number, { item?: string; qty?: string }>>({});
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
                label={`Per ${target.per}${unit ? ` (${unit})` : ''}`}
                error={errors[i]?.qty}
                hint={ratioHint(r.qty, target.per)}
                className="sm:w-56"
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
