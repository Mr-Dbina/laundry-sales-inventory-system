// SCR-2.
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePageTitle } from '../components/Layout';
import { SalesChart } from '../components/SalesChart';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusChip,
  cx,
} from '../components/ui';
import {
  api,
  errorMessage,
  qk,
  qs,
  type Item,
  type Series,
  type Summary,
  type User,
} from '../lib/api';
import { can, isOwner } from '../lib/auth';
import { manilaToday, orderNo, peso, qty, stockWithLoads } from '../lib/format';
import { useOpenNewOrder } from './NewOrder';

const PERIODS = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
] as const;

function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex rounded-lg border border-border p-0.5">
      {tabs.map(([t, text]) => (
        <button
          key={t}
          role="tab"
          type="button"
          aria-selected={value === t}
          onClick={() => onChange(t)}
          className={cx(
            'min-h-11 rounded-md px-3 text-sm sm:min-h-8',
            value === t ? 'bg-surface-2 font-semibold text-text' : 'text-muted hover:text-text',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Day-over-day change, one decimal, integer math. */
const dayDelta = (today: number, yesterday: number) =>
  yesterday === 0 ? null : Math.round(((today - yesterday) * 1000) / yesterday) / 10;

function Kpi({
  label,
  value,
  extra,
  to,
}: {
  label: string;
  value: string;
  extra?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <div className="text-sm text-muted">{label}</div>
      <div className="num mt-1 text-[22px] leading-tight font-bold break-words sm:text-[28px]">
        {value}
      </div>
      {extra}
    </>
  );
  const cls = 'kpi block min-w-0 rounded-lg border border-border bg-surface p-4';
  return to ? (
    <Link to={to} className={cx(cls, 'hover:bg-surface-2')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function DashboardPage({ user }: { user: User }) {
  usePageTitle('Dashboard');
  const [period, setPeriod] = useState<Series['period']>('week');
  const openNew = useOpenNewOrder();
  const today = manilaToday();
  const summary = useQuery({
    queryKey: qk.summary(today),
    queryFn: () => api<Summary>('GET', `/analytics/summary${qs({ date: today })}`),
  });
  const yesterday = useQuery({
    queryKey: qk.summary(manilaToday(-1)),
    queryFn: () => api<Summary>('GET', `/analytics/summary${qs({ date: manilaToday(-1) })}`),
  });
  const series = useQuery({
    queryKey: qk.series(period),
    queryFn: () => api<Series>('GET', `/analytics/series${qs({ period })}`),
  });

  const newButton = can(user, 'orders.create') && (
    <Button variant="primary" onClick={openNew}>
      New order
    </Button>
  );

  const header = (
    <h1 className="mb-6 text-[26px] leading-tight font-semibold sm:text-[32px]">Dashboard</h1>
  );

  if (summary.isError)
    return (
      <>
        {header}
        <ErrorState message={errorMessage(summary.error)} onRetry={() => summary.refetch()} />
      </>
    );
  if (summary.isPending)
    return (
      <>
        {header}
        <div role="status" aria-label="Loading" className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-80" />
        </div>
      </>
    );

  const s = summary.data;
  const delta = yesterday.data
    ? dayDelta(s.salesTodayCentavos, yesterday.data.salesTodayCentavos)
    : null;
  const noData = s.recentOrders.length === 0;

  return (
    <>
      {header}
      {noData ? (
        <Card>
          <EmptyState message="No sales yet. Create the first order." action={newButton} />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label="Sales today"
              value={peso(s.salesTodayCentavos)}
              extra={
                yesterday.data && (
                  <div className="mt-1 text-sm">
                    {delta === null ? (
                      <span className="text-muted">No sales yesterday</span>
                    ) : (
                      <span>
                        {delta > 0 ? '+' : ''}
                        {delta.toFixed(1)}% vs yesterday
                      </span>
                    )}
                  </div>
                )
              }
            />
            <Kpi label="Orders today" value={String(s.ordersToday)} />
            <Kpi label="Collected today" value={peso(s.collectedTodayCentavos)} />
            <Kpi label="Not paid" value={peso(s.utangCentavos)} to="/reports?tab=utang" />
          </div>

          <Card
            title="Sales trend"
            action={<Tabs label="Period" tabs={PERIODS} value={period} onChange={setPeriod} />}
          >
            {series.isPending ? (
              <Skeleton className="h-72" />
            ) : series.isError ? (
              <ErrorState message={errorMessage(series.error)} onRetry={() => series.refetch()} />
            ) : (
              <SalesChart series={series.data} />
            )}
          </Card>

          <div className={cx('grid gap-4', isOwner(user) ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
            <Payments unpaid={s.unpaid} paid={s.paid} />
            {isOwner(user) && (
              <Card title="Low stock">
                <LowStock count={s.lowStockCount} />
              </Card>
            )}
            <Card
              title={
                <Link to="/orders" className="hover:underline">
                  Recent orders
                </Link>
              }
            >
              <ul className="divide-y divide-border">
                {s.recentOrders.map((o) => (
                  <li key={o.id}>
                    <Link
                      to={`/orders/${o.id}`}
                      className="flex min-h-11 items-center justify-between gap-2 py-1 hover:bg-surface-2"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-sm text-muted">{orderNo(o.id)}</span>{' '}
                        {o.customerName}
                      </span>
                      <StatusChip status={o.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

/** Newest unpaid (partly paid included) and paid orders; unpaid rows show the balance. */
function Payments({ unpaid, paid }: Pick<Summary, 'unpaid' | 'paid'>) {
  const [tab, setTab] = useState<'unpaid' | 'paid'>('unpaid');
  const { orders } = tab === 'unpaid' ? unpaid : paid;
  return (
    <Card
      title="Payments"
      action={
        <Tabs
          label="Payment state"
          tabs={[
            ['unpaid', `Unpaid ${unpaid.count}`],
            ['paid', `Paid ${paid.count}`],
          ]}
          value={tab}
          onChange={setTab}
        />
      }
    >
      {orders.length === 0 ? (
        <p className="text-muted">No {tab} orders.</p>
      ) : (
        <ul className="divide-y divide-border">
          {orders.map((o) => (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="block min-h-11 py-1.5 hover:bg-surface-2">
                <span className="block truncate">
                  <span className="font-mono text-sm text-muted">{orderNo(o.id)}</span>{' '}
                  {o.customerName}
                </span>
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate text-muted">{o.serviceName}</span>
                  {tab === 'unpaid' && <b className="num shrink-0">{peso(o.balanceCentavos)}</b>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Owner card: each low item with stock and the loads it still covers. */
function LowStock({ count }: { count: number }) {
  const items = useQuery({
    queryKey: qk.items,
    queryFn: () => api<Item[]>('GET', '/inventory-items'),
    enabled: count > 0,
  }).data?.filter((i) => i.isLow);
  return (
    <>
      <p className="text-muted">
        <span className="num">{count}</span> {count === 1 ? 'item' : 'items'} at or below threshold
      </p>
      {!!items?.length && (
        <ul className="mt-2 divide-y divide-border">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <b className="block truncate">{i.name}</b>
                <small className="num text-muted">
                  {stockWithLoads(i)}, low at {qty(i.lowStockThresholdMilli)} {i.unit}
                </small>
              </span>
              {i.quantityMilli < 0 ? (
                <Chip tone="danger">Negative</Chip>
              ) : (
                <Chip tone="warning">Low</Chip>
              )}
            </li>
          ))}
        </ul>
      )}
      <Link
        to="/inventory"
        className="mt-1 inline-flex min-h-11 items-center font-semibold text-accent-text hover:underline"
      >
        Restock inventory
      </Link>
    </>
  );
}
