// SCR-4 / FLOW-2. Opened with ?new=1 on any page so a session-expiry round trip reopens it;
// the draft lives in module memory (never storage) and survives the trip to Login.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  basePriceCentavos,
  MAX_ADDON_QTY,
  MAX_LOADS,
  MAX_WEIGHT_G,
  MIN_WEIGHT_G,
} from '../../shared/pricing';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { Alert, Button, Field, Input, Select, SubmitButton, Textarea } from '../components/ui';
import {
  api,
  ApiError,
  errorMessage,
  qk,
  type Addon,
  type Order,
  type Service,
  type User,
} from '../lib/api';
import { can } from '../lib/auth';
import { parseGrams, peso } from '../lib/format';

type Draft = {
  name: string;
  phone: string;
  serviceId: string;
  weight: string;
  loads: string;
  addons: Record<string, string>; // add-on id → qty as typed
  note: string;
  requestId: string;
};
const blank = (): Draft => ({
  name: '',
  phone: '',
  serviceId: '',
  weight: '',
  loads: '1',
  addons: {},
  note: '',
  requestId: crypto.randomUUID(),
});
let draft: Draft = blank();
const keepDraft = (d: Draft) => {
  draft = d;
};
const clearDraft = () => keepDraft(blank());

export function useOpenNewOrder() {
  const [params, setParams] = useSearchParams();
  return () => {
    const p = new URLSearchParams(params);
    p.set('new', '1');
    setParams(p);
  };
}

export function NewOrderHost({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  if (params.get('new') !== '1' || !can(user, 'orders.create')) return null;
  const close = () => {
    const p = new URLSearchParams(params);
    p.delete('new');
    setParams(p, { replace: true });
  };
  return <NewOrderDrawer onClose={close} />;
}

type Errors = Partial<Record<'name' | 'serviceId' | 'weight' | 'loads' | 'addons', string>>;

export const wholeIn = (s: string, min: number, max: number) =>
  /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max;

function validate(d: Draft): Errors {
  const e: Errors = {};
  if (!d.name.trim()) e.name = 'Customer name is required.';
  if (!d.serviceId) e.serviceId = 'Choose a service.';
  const g = parseGrams(d.weight);
  if (g === null || g < MIN_WEIGHT_G || g > MAX_WEIGHT_G || g % 10 !== 0)
    e.weight = 'Enter a weight from 0.01 to 200 kg.';
  if (!wholeIn(d.loads, 1, MAX_LOADS)) e.loads = `Enter loads from 1 to ${MAX_LOADS}.`;
  if (Object.values(d.addons).some((q) => q.trim() && !wholeIn(q, 0, MAX_ADDON_QTY)))
    e.addons = `Add-on quantity must be a whole number from 0 to ${MAX_ADDON_QTY}.`;
  return e;
}

function NewOrderDrawer({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<Draft>(draft);
  const [errors, setErrors] = useState<Errors>({});
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const services = useQuery({
    queryKey: qk.services,
    queryFn: () => api<Service[]>('GET', '/services'),
  });
  const addonList = useQuery({
    queryKey: qk.addons,
    queryFn: () => api<Addon[]>('GET', '/addons'),
  });
  const active = services.data?.filter((s) => s.isActive) ?? [];
  const activeAddons = addonList.data?.filter((a) => a.isActive) ?? [];
  const service = active.find((s) => String(s.id) === d.serviceId);
  const grams = parseGrams(d.weight);
  const loads = wholeIn(d.loads, 1, MAX_LOADS) ? Number(d.loads) : null;
  const chosen = activeAddons
    .map((a) => ({ ...a, qty: Number(d.addons[a.id] || 0) }))
    .filter((a) => Number.isInteger(a.qty) && a.qty > 0 && a.qty <= MAX_ADDON_QTY);

  const update = (next: Draft, k: keyof Errors) => {
    keepDraft(next);
    setD(next);
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const setAddon = (id: number, v: string) =>
    update({ ...d, addons: { ...d.addons, [id]: v } }, 'addons');

  const set = (k: Exclude<keyof Draft, 'addons'>) => (v: string) => {
    const next = { ...d, [k]: v };
    keepDraft(next);
    setD(next);
    if (errors[k as keyof Errors]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = useMutation({
    mutationFn: () =>
      api<Order>('POST', '/orders', {
        customerName: d.name.trim(),
        customerPhone: d.phone.trim() || null,
        serviceId: Number(d.serviceId),
        weightG: grams,
        loads,
        addons: chosen.map((a) => ({ addonId: a.id, qty: a.qty })),
        note: d.note.trim() || null,
        clientRequestId: d.requestId,
      }),
    onSuccess: (order) => done(order.id),
    onError: (e) => {
      // The first attempt saved but its response was lost: open that order.
      if (e instanceof ApiError && e.code === 'DUPLICATE_REQUEST') {
        const id = (e.details[0] as { orderId?: number } | undefined)?.orderId;
        if (id) done(id);
      }
    },
  });

  const done = (id: number) => {
    clearDraft();
    qc.invalidateQueries({ queryKey: ['orders'] });
    qc.invalidateQueries({ queryKey: ['summary'] });
    qc.invalidateQueries({ queryKey: ['items'] });
    toast('Order saved.');
    navigate(`/orders/${id}`);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validate(d);
    setErrors(errs);
    const first = (['name', 'serviceId', 'weight', 'loads', 'addons'] as const).find(
      (k) => errs[k],
    );
    if (first) {
      document.getElementById(`no-${first}`)?.focus();
      return;
    }
    save.mutate();
  };

  const cancel = () => {
    const filled =
      d.name ||
      d.phone ||
      d.serviceId ||
      d.weight ||
      d.note ||
      Object.values(d.addons).some(Boolean);
    if (filled && !window.confirm('Discard this order?')) return;
    clearDraft();
    onClose();
  };

  const addonText = chosen.map((a) => ` + ${a.qty} × ${a.name}`).join('');
  const preview =
    service && loads !== null
      ? `${loads} × ${peso(service.pricePerLoadCentavos)}${addonText} = ${peso(basePriceCentavos(service.pricePerLoadCentavos, loads, chosen))}`
      : null;

  return (
    <Dialog
      title="New order"
      variant="drawer"
      onClose={cancel}
      footer={
        <div className="flex flex-col gap-3">
          <div className="rounded-lg bg-surface-2 px-3 py-2">
            <div className="text-sm text-muted">Price</div>
            <div className="num text-xl font-bold" aria-live="polite" data-testid="price-preview">
              {preview ?? '—'}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={cancel} className="flex-1">
              Cancel
            </Button>
            <SubmitButton form="new-order" loading={save.isPending} className="flex-1">
              Save order
            </SubmitButton>
          </div>
        </div>
      }
    >
      <form id="new-order" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError &&
          !(save.error instanceof ApiError && save.error.code === 'DUPLICATE_REQUEST') && (
            <Alert>{errorMessage(save.error)}</Alert>
          )}
        <Field id="no-name" label="Customer name" error={errors.name}>
          {(a) => (
            <Input
              {...a}
              autoFocus
              maxLength={80}
              autoComplete="off"
              value={d.name}
              onChange={(e) => set('name')(e.target.value)}
              onBlur={() =>
                !d.name.trim() && d.name && setErrors((x) => ({ ...x, name: validate(d).name }))
              }
            />
          )}
        </Field>
        <Field label="Phone (optional)">
          {(a) => (
            <Input
              {...a}
              type="tel"
              maxLength={20}
              autoComplete="off"
              value={d.phone}
              onChange={(e) => set('phone')(e.target.value)}
            />
          )}
        </Field>
        <Field
          id="no-serviceId"
          label="Service"
          error={errors.serviceId}
          hint={
            service &&
            `${peso(service.pricePerLoadCentavos)} per load${service.includesSoap ? '. Soap is deducted automatically for this service.' : ''}`
          }
        >
          {(a) => (
            <Select {...a} value={d.serviceId} onChange={(e) => set('serviceId')(e.target.value)}>
              <option value="">{services.isPending ? 'Loading…' : 'Choose a service'}</option>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {peso(s.pricePerLoadCentavos)}/load
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field id="no-weight" label="Weight (kg)" error={errors.weight}>
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              placeholder="0.00"
              value={d.weight}
              onChange={(e) => set('weight')(e.target.value)}
              onBlur={() => d.weight && setErrors((x) => ({ ...x, weight: validate(d).weight }))}
            />
          )}
        </Field>
        <Field id="no-loads" label="Loads" error={errors.loads}>
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              value={d.loads}
              onChange={(e) => set('loads')(e.target.value)}
              onBlur={() => setErrors((x) => ({ ...x, loads: validate(d).loads }))}
            />
          )}
        </Field>
        <AddonQtyFields
          id="no-addons"
          options={activeAddons}
          values={d.addons}
          onChange={setAddon}
          error={errors.addons}
        />
        <Field label="Note (optional)">
          {(a) => (
            <Textarea
              {...a}
              maxLength={300}
              value={d.note}
              onChange={(e) => set('note')(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** Quantity per add-on; blank means none. Shared with the owner's Edit order modal. */
export function AddonQtyFields({
  id,
  options,
  values,
  onChange,
  error,
}: {
  id: string;
  options: { id: number; name: string; priceCentavos: number }[];
  values: Record<string, string>;
  onChange: (id: number, qty: string) => void;
  error?: string | null;
}) {
  if (!options.length) return null;
  return (
    <fieldset id={id} tabIndex={-1} className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">Add-ons (quantity)</legend>
      {options.map((ad) => (
        <Field key={ad.id} label={`${ad.name} · ${peso(ad.priceCentavos)}`}>
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              placeholder="0"
              value={values[ad.id] ?? ''}
              onChange={(e) => onChange(ad.id, e.target.value)}
            />
          )}
        </Field>
      ))}
      {error && <Alert>{error}</Alert>}
    </fieldset>
  );
}
