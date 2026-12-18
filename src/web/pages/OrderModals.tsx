// FLOW-3 payment, FLOW-5 adjustment, owner edit (API-21). Small centered modals (CMP-6).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { MAX_WEIGHT_G, MIN_WEIGHT_G } from '../../shared/pricing';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { Alert, Button, Field, Input, Select, SubmitButton } from '../components/ui';
import {
  api,
  ApiError,
  errorMessage,
  qk,
  type Order,
  type OrderSummary,
  type Service,
} from '../lib/api';
import { centavosInput, kgNumber, parseCentavos, parseGrams, peso } from '../lib/format';

const useRefreshOrder = () => {
  const qc = useQueryClient();
  return (id: number) => {
    qc.invalidateQueries({ queryKey: qk.order(id) });
    qc.invalidateQueries({ queryKey: ['orders'] });
    qc.invalidateQueries({ queryKey: ['summary'] });
    qc.invalidateQueries({ queryKey: ['report'] });
  };
};

const overpaid = (balance: number) =>
  `Amount is more than the remaining balance of ${peso(balance)}.`;

function ModalFooter({
  form,
  label,
  pending,
  onCancel,
}: {
  form: string;
  label: string;
  pending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <SubmitButton form={form} loading={pending}>
        {label}
      </SubmitButton>
    </div>
  );
}

export function PaymentModal({
  order,
  onClose,
}: {
  order: Pick<OrderSummary, 'id' | 'balanceCentavos' | 'customerName'>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(centavosInput(order.balanceCentavos));
  const [method, setMethod] = useState<'cash' | 'gcash'>('cash');
  const [error, setError] = useState<string | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const refresh = useRefreshOrder();
  const toast = useToast();

  const save = useMutation({
    mutationFn: (amountCentavos: number) =>
      api('POST', `/orders/${order.id}/payments`, {
        amountCentavos,
        method,
        clientRequestId: requestId,
      }),
    onSuccess: () => finish(),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'DUPLICATE_REQUEST') return finish();
      if (e instanceof ApiError && e.code === 'OVERPAYMENT') {
        const b = (e.details[0] as { balanceCentavos?: number } | undefined)?.balanceCentavos;
        setError(overpaid(b ?? order.balanceCentavos));
        refresh(order.id);
      }
    },
  });
  const finish = () => {
    refresh(order.id);
    toast('Payment recorded.');
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = parseCentavos(amount);
    if (c === null || c <= 0) return setError('Enter an amount more than zero.');
    if (c > order.balanceCentavos) return setError(overpaid(order.balanceCentavos));
    setError(null);
    save.mutate(c);
  };

  return (
    <Dialog
      title="Add payment"
      onClose={onClose}
      footer={
        <ModalFooter form="pay" label="Save payment" pending={save.isPending} onCancel={onClose} />
      }
    >
      <form id="pay" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {order.customerName} · Balance{' '}
          <span className="num font-semibold text-text">{peso(order.balanceCentavos)}</span>
        </p>
        {save.isError &&
          !(
            save.error instanceof ApiError &&
            ['OVERPAYMENT', 'DUPLICATE_REQUEST'].includes(save.error.code)
          ) && <Alert>{errorMessage(save.error)}</Alert>}
        <Field label="Amount (₱)" error={error}>
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Method</legend>
          <div className="flex gap-2">
            {(['cash', 'gcash'] as const).map((m) => (
              <label
                key={m}
                className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 has-checked:border-accent-solid has-checked:bg-surface-2"
              >
                <input
                  type="radio"
                  name="method"
                  value={m}
                  checked={method === m}
                  onChange={() => setMethod(m)}
                />
                {m === 'cash' ? 'Cash' : 'GCash'}
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

export function AdjustModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({});
  const refresh = useRefreshOrder();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (amountCentavos: number) =>
      api('POST', `/orders/${order.id}/adjustments`, { amountCentavos, reason: reason.trim() }),
    onSuccess: () => {
      refresh(order.id);
      toast('Price adjusted.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = parseCentavos(amount, true);
    const errs: typeof errors = {};
    if (c === null || c === 0) errs.amount = 'Enter an amount that is not zero, like -50 or 20.';
    else if (order.totalCentavos + c < order.paidCentavos)
      errs.amount = 'This would make the total lower than the amount already paid.';
    if (!reason.trim()) errs.reason = 'Reason is required.';
    setErrors(errs);
    if (!errs.amount && !errs.reason) save.mutate(c!);
  };

  return (
    <Dialog
      title="Adjust price"
      onClose={onClose}
      footer={
        <ModalFooter
          form="adjust"
          label="Save adjustment"
          pending={save.isPending}
          onCancel={onClose}
        />
      }
    >
      <form id="adjust" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field
          label="Amount (₱)"
          hint="Use a minus sign to lower the price, like -50."
          error={errors.amount}
        >
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Reason" error={errors.reason}>
          {(a) => (
            <Input
              {...a}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

export function EditOrderModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const [serviceId, setServiceId] = useState(String(order.serviceId));
  const [weight, setWeight] = useState(kgNumber(order.weightG).replace(/,/g, ''));
  const [error, setError] = useState<string | null>(null);
  const services = useQuery({
    queryKey: qk.services,
    queryFn: () => api<Service[]>('GET', '/services'),
  });
  const refresh = useRefreshOrder();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (weightG: number) =>
      api('PATCH', `/orders/${order.id}`, { serviceId: Number(serviceId), weightG }),
    onSuccess: () => {
      refresh(order.id);
      toast('Order updated.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const g = parseGrams(weight);
    if (g === null || g < MIN_WEIGHT_G || g > MAX_WEIGHT_G || g % 10 !== 0)
      return setError('Enter a weight from 0.01 to 200 kg.');
    setError(null);
    save.mutate(g);
  };

  const options = (services.data ?? []).filter((s) => s.isActive || s.id === order.serviceId);
  return (
    <Dialog
      title="Edit order"
      onClose={onClose}
      footer={
        <ModalFooter form="edit" label="Save changes" pending={save.isPending} onCancel={onClose} />
      }
    >
      <form id="edit" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field label="Service">
          {(a) => (
            <Select {...a} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {peso(s.rateCentavosPerKg)}/kg
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Weight (kg)" error={error}>
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
