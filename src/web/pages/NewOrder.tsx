// SCR-4 / FLOW-2. Opened with ?new=1 on any page so a session-expiry round trip reopens it;
// the draft lives in module memory (never storage) and survives the trip to Login.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  basePriceCentavos,
  chargedWeightG,
  MAX_WEIGHT_G,
  MIN_WEIGHT_G,
} from '../../shared/pricing';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { Alert, Button, Field, Input, Select, SubmitButton, Textarea } from '../components/ui';
import { api, ApiError, errorMessage, qk, type Order, type Service, type User } from '../lib/api';
import { can } from '../lib/auth';
import { kgNumber, parseGrams, peso } from '../lib/format';

type Draft = {
  name: string;
  phone: string;
  serviceId: string;
  weight: string;
  note: string;
  requestId: string;
};
const blank = (): Draft => ({
  name: '',
  phone: '',
  serviceId: '',
  weight: '',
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

type Errors = Partial<Record<'name' | 'serviceId' | 'weight', string>>;

function validate(d: Draft): Errors {
  const e: Errors = {};
  if (!d.name.trim()) e.name = 'Customer name is required.';
  if (!d.serviceId) e.serviceId = 'Choose a service.';
  const g = parseGrams(d.weight);
  if (g === null || g < MIN_WEIGHT_G || g > MAX_WEIGHT_G || g % 10 !== 0)
    e.weight = 'Enter a weight from 0.01 to 200 kg.';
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
  const active = services.data?.filter((s) => s.isActive) ?? [];
  const service = active.find((s) => String(s.id) === d.serviceId);
  const grams = parseGrams(d.weight);

  const set = (k: keyof Draft) => (v: string) => {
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
    const first = (['name', 'serviceId', 'weight'] as const).find((k) => errs[k]);
    if (first) {
      document.getElementById(`no-${first}`)?.focus();
      return;
    }
    save.mutate();
  };

  const cancel = () => {
    const filled = d.name || d.phone || d.serviceId || d.weight || d.note;
    if (filled && !window.confirm('Discard this order?')) return;
    clearDraft();
    onClose();
  };

  const preview =
    service && grams !== null && grams >= MIN_WEIGHT_G && grams <= MAX_WEIGHT_G
      ? `${kgNumber(chargedWeightG(grams))} kg × ${peso(service.rateCentavosPerKg)} = ${peso(basePriceCentavos(service.rateCentavosPerKg, grams))}`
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
            {grams !== null && grams < 7000 && service && (
              <div className="text-sm text-muted">Minimum charge is 7 kg.</div>
            )}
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
            `${peso(service.rateCentavosPerKg)} per kg${service.includesSoap ? '. Soap is deducted automatically for this service.' : ''}`
          }
        >
          {(a) => (
            <Select {...a} value={d.serviceId} onChange={(e) => set('serviceId')(e.target.value)}>
              <option value="">{services.isPending ? 'Loading…' : 'Choose a service'}</option>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {peso(s.rateCentavosPerKg)}/kg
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
