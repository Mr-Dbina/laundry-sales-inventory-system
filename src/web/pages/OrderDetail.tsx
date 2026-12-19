// SCR-5 / FLOW-3–5.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { canTransition, ORDER_STATUSES, type OrderStatus } from '../../shared/pricing';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  ErrorState,
  PaymentChip,
  Skeleton,
  STATUS_LABEL,
  StatusChip,
  cx,
} from '../components/ui';
import { api, ApiError, errorMessage, qk, type OrderDetail, type User } from '../lib/api';
import { can, isOwner } from '../lib/auth';
import { dateTime, kg, orderNo, peso, qty } from '../lib/format';
import { ErrorPage } from './ErrorPage';
import { AdjustModal, EditOrderModal, PaymentModal } from './OrderModals';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 py-1.5">
    <dt className="text-muted">{label}</dt>
    <dd className="num min-w-0 text-right break-words">{children}</dd>
  </div>
);

export function OrderDetailPage({ user }: { user: User }) {
  const id = Number(useParams().id);
  usePageTitle(Number.isInteger(id) && id > 0 ? `Order ${orderNo(id)}` : 'Order');
  const [modal, setModal] = useState<'pay' | 'adjust' | 'edit' | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: qk.order(id),
    queryFn: () => api<OrderDetail>('GET', `/orders/${id}`),
    enabled: Number.isInteger(id) && id > 0,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });

  const status = useMutation({
    mutationFn: (to: OrderStatus) => api('PATCH', `/orders/${id}/status`, { status: to }),
    onSuccess: (_d, to) => toast(`Marked as ${STATUS_LABEL[to]}.`),
    onError: (e) => toast(errorMessage(e), 'danger'),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: qk.order(id) });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['summary'] });
    },
  });

  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    (query.error instanceof ApiError && query.error.status === 404)
  )
    return <ErrorPage kind="404" user={user} />;
  if (query.isError)
    return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  if (query.isPending)
    return (
      <div role="status" aria-label="Loading" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );

  const { order: o, payments, adjustments, movements, addons } = query.data;
  const owner = isOwner(user);
  const next = ORDER_STATUSES.filter((s) => canTransition(o.status, s));
  const currentIdx = ORDER_STATUSES.indexOf(o.status);
  const adjTotal = adjustments.reduce((s, a) => s + a.amountCentavos, 0);

  const history = [
    { at: o.createdAt, text: `Order created by ${o.createdByName ?? 'unknown'}` },
    ...movements.map((m) => ({
      at: m.createdAt,
      text: `Soap used: ${m.itemName} ${qty(m.deltaMilli)} ${m.unit}`,
    })),
    ...adjustments.map((a) => ({
      at: a.createdAt,
      text: `Price adjusted ${a.amountCentavos > 0 ? '+' : ''}${peso(a.amountCentavos)} by ${a.createdByName}: ${a.reason}`,
    })),
    ...payments.map((p) => ({
      at: p.paidAt,
      text: `Payment ${peso(p.amountCentavos)} (${p.method === 'cash' ? 'Cash' : 'GCash'}) by ${p.recordedByName}`,
    })),
    ...(o.claimedAt ? [{ at: o.claimedAt, text: 'Claimed' }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <>
      <Link
        to="/orders"
        className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-text"
      >
        <ArrowLeft aria-hidden className="size-4" /> Orders
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-mono text-[26px] leading-tight font-semibold sm:text-[32px]">
          {orderNo(o.id)}
        </h1>
        <StatusChip status={o.status} />
        <PaymentChip state={o.paymentState} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Customer">
            <p className="text-lg font-semibold break-words">{o.customerName}</p>
            {o.phone && (
              <a
                href={`tel:${o.phone}`}
                className="inline-flex min-h-11 items-center text-accent-text hover:underline"
              >
                {o.phone}
              </a>
            )}
            {o.note && <p className="mt-2 text-sm break-words text-muted">{o.note}</p>}
          </Card>

          <Card title="Status">
            <ol className="mb-4 grid grid-cols-4" aria-label="Order status">
              {ORDER_STATUSES.map((s, i) => (
                <li
                  key={s}
                  aria-current={i === currentIdx ? 'step' : undefined}
                  className={cx(
                    'relative flex flex-col items-center gap-1.5 text-center text-sm font-semibold',
                    // Gold progress line from the previous step.
                    i > 0 &&
                      'before:absolute before:top-[15px] before:right-1/2 before:h-0.5 before:w-full',
                    i > 0 && (i <= currentIdx ? 'before:bg-gold' : 'before:bg-border'),
                    i <= currentIdx ? 'text-text' : 'text-muted',
                  )}
                >
                  <span
                    className={cx(
                      'relative z-[1] flex size-[30px] items-center justify-center rounded-full border',
                      i <= currentIdx
                        ? 'border-gold bg-gold text-ink'
                        : 'border-border bg-surface-2 text-muted',
                    )}
                  >
                    {i < currentIdx ? <Check aria-hidden className="size-4" /> : i + 1}
                  </span>
                  <span>{STATUS_LABEL[s]}</span>
                </li>
              ))}
            </ol>
            {next.length > 0 && can(user, 'orders.update_status') && (
              <div className="flex flex-wrap gap-2">
                {next.map((s, i) => (
                  <Button
                    key={s}
                    variant={i === 0 ? 'primary' : 'secondary'}
                    loading={status.isPending && status.variables === s}
                    disabled={status.isPending}
                    onClick={() => status.mutate(s)}
                  >
                    Mark {STATUS_LABEL[s]}
                  </Button>
                ))}
              </div>
            )}
          </Card>

          <Card title="Details">
            <dl className="divide-y divide-border text-sm">
              <Row label="Service">{o.serviceName}</Row>
              <Row label="Weight">{kg(o.weightG)}</Row>
              <Row label="Loads">
                {o.loads} × {peso(o.pricePerLoadCentavos)}
              </Row>
              {addons.map((a) => (
                <Row key={a.addonId} label={a.addonName}>
                  {a.qty} × {peso(a.priceCentavos)}
                </Row>
              ))}
              <Row label="Created by">{o.createdByName ?? '—'}</Row>
              <Row label="Created">{dateTime(o.createdAt)}</Row>
              {o.claimedAt && <Row label="Claimed">{dateTime(o.claimedAt)}</Row>}
            </dl>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Money">
            <dl className="text-sm">
              <Row label="Base price">{peso(o.baseCentavos)}</Row>
              <Row label="Adjustments">{peso(adjTotal)}</Row>
              <Row label="Total">{peso(o.totalCentavos)}</Row>
              <Row label="Paid">{peso(o.paidCentavos)}</Row>
            </dl>
            <div className="mt-3 flex items-baseline justify-between border-t border-border pt-3">
              <span className="font-medium">Balance</span>
              <span className="num text-[22px] font-bold sm:text-[28px]" data-testid="balance">
                {peso(o.balanceCentavos)}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {o.balanceCentavos > 0 && can(user, 'payments.record') && (
                <Button variant="primary" onClick={() => setModal('pay')}>
                  Add payment
                </Button>
              )}
              {owner && (
                <>
                  <Button onClick={() => setModal('adjust')}>Adjust price</Button>
                  <Button
                    onClick={() => setModal('edit')}
                    disabled={o.paidCentavos > 0}
                    title={
                      o.paidCentavos > 0
                        ? 'This order already has a payment. Use a price adjustment instead.'
                        : undefined
                    }
                  >
                    Edit order
                  </Button>
                </>
              )}
            </div>
          </Card>

          <Card title="Payments">
            {payments.length === 0 ? (
              <p className="text-sm text-muted">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                    <span className="num font-semibold">{peso(p.amountCentavos)}</span>
                    <span>{p.method === 'cash' ? 'Cash' : 'GCash'}</span>
                    <span className="w-full text-muted">
                      {dateTime(p.paidAt)} · {p.recordedByName}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold sm:text-lg">
                History
              </summary>
              <ol className="mt-2 divide-y divide-border text-sm">
                {history.map((h, i) => (
                  <li key={i} className="py-2">
                    <div className="break-words">{h.text}</div>
                    <div className="text-muted">{dateTime(h.at)}</div>
                  </li>
                ))}
              </ol>
            </details>
          </Card>
        </div>
      </div>

      {modal === 'pay' && <PaymentModal order={o} onClose={() => setModal(null)} />}
      {modal === 'adjust' && <AdjustModal order={o} onClose={() => setModal(null)} />}
      {modal === 'edit' && (
        <EditOrderModal order={o} addons={addons} onClose={() => setModal(null)} />
      )}
    </>
  );
}
