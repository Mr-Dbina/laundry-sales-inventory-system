// SCR-2.
import { useQuery } from '@tanstack/react-query';
import {
  ChartNoAxesColumn,
  ChevronRight,
  Clock,
  Package,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePageTitle } from '../components/Layout';
import { DeltaLabel, SalesChart } from '../components/SalesChart';
import { ServiceDonut } from '../components/ServiceDonut';
import { Button, Card, Chip, EmptyState, ErrorState, Skeleton, cx } from '../components/ui';
import {
  api,
  errorMessage,
  qk,
  qs,
  type Item,
  type OrderSummary,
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
    <div
      role="tablist"
      aria-label={label}
      className="flex w-fit rounded-full border border-border p-0.5"
    >
      {tabs.map(([t, text]) => (
        <button
          key={t}
          role="tab"
          type="button"
          aria-selected={value === t}
          onClick={() => onChange(t)}
          className={cx(
            'min-h-11 rounded-full px-3 text-xs font-medium sm:min-h-7 lg:px-2 xl:px-3',
            value === t ? 'bg-text text-surface' : 'text-muted hover:text-text',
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

const IconBadge = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span
    aria-hidden
    className="grid size-11 shrink-0 place-items-center rounded-full bg-gold/20 text-text"
  >
    <Icon className={cx('size-5', Icon === Users && 'fill-current')} strokeWidth={2.25} />
  </span>
);

const BIG = 'num text-[22px] leading-tight font-bold break-words sm:text-2xl';

function Kpi({
  icon,
  label,
  value,
  extra,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  extra?: ReactNode;
}) {
  return (
    <div className="kpi flex min-w-0 gap-3 rounded-2xl border border-border bg-surface p-4">
      <IconBadge icon={icon} />
      <div className="min-w-0">
        <div className="text-sm text-muted">{label}</div>
        <div className={cx(BIG, 'mt-1')}>{value}</div>
        {extra}
      </div>
    </div>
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
    <div className="mb-4">
      <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">
        Sales Dashboard
      </h1>
      <p className="text-sm text-muted">Track your business performance and growth in real time.</p>
    </div>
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
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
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
  const noData = s.unclaimed.count + s.claimed.count === 0;

  return (
    <>
      {header}
      {noData ? (
        <Card className="sm:p-4!">
          <EmptyState message="No sales yet. Create the first order." action={newButton} />
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi
              icon={ChartNoAxesColumn}
              label="Sales today"
              value={peso(s.salesTodayCentavos)}
              extra={
                yesterday.data && (
                  <div className="mt-1 text-[13px] text-muted">
                    {delta === null ? (
                      <span>No sales yesterday</span>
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
            <Kpi icon={ShoppingCart} label="Orders today" value={String(s.ordersToday)} />
            <Kpi icon={Users} label="Customers today" value={String(s.customersToday)} />
          </div>

          <div className="grid gap-3 lg:grid-cols-[1.9fr_1fr]">
            <Card className="sm:p-4!">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 gap-3">
                  <IconBadge icon={TrendingUp} />
                  <div className="min-w-0">
                    <h2 className="font-semibold">Sales trend</h2>
                    {series.data && <p className={BIG}>{peso(series.data.totalSalesCentavos)}</p>}
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:items-end">
                  <Tabs label="Period" tabs={PERIODS} value={period} onChange={setPeriod} />
                  {series.data && <DeltaLabel delta={series.data.deltaPercent} period={period} />}
                </div>
              </div>
              {series.isPending ? (
                <Skeleton className="h-52" />
              ) : series.isError ? (
                <ErrorState message={errorMessage(series.error)} onRetry={() => series.refetch()} />
              ) : (
                <SalesChart series={series.data} />
              )}
            </Card>
            <ServiceDonut />
          </div>

          <div
            className={cx(
              'grid gap-3 sm:grid-cols-2',
              isOwner(user) && 'min-[68.75rem]:grid-cols-3',
            )}
          >
            <OrdersCard
              title="Customer Payments"
              icon={Wallet}
              label="Payment state"
              initial="unpaid"
              views={{
                paid: {
                  tab: 'Paid',
                  heading: 'Paid Customers',
                  sub: 'Fully paid services',
                  all: 'paid customers',
                  to: '/orders?payment=paid',
                  ...s.paid,
                },
                unpaid: {
                  tab: 'Unpaid',
                  heading: 'Unpaid Customers',
                  sub: 'Pending balances for services',
                  all: 'unpaid customers',
                  // Not /orders?payment=unpaid: that filter leaves out partly paid orders.
                  to: '/reports?tab=utang',
                  ...s.unpaid,
                },
              }}
              detail={(o) => (
                <span className="text-muted">
                  <span className="num font-medium text-text">
                    {peso(o.balanceCentavos > 0 ? o.balanceCentavos : o.totalCentavos)}
                  </span>{' '}
                  • {o.paymentState[0]!.toUpperCase() + o.paymentState.slice(1)}
                </span>
              )}
            />
            {isOwner(user) && (
              <Card className="sm:p-4!" title={<CardTitle icon={Package}>Low stock</CardTitle>}>
                <LowStock count={s.lowStockCount} />
              </Card>
            )}
            <OrdersCard
              title="Recent orders"
              icon={Clock}
              label="Claim state"
              initial="unclaimed"
              views={{
                claimed: {
                  tab: 'Claimed',
                  heading: 'Claimed Services',
                  sub: 'Orders already picked up',
                  all: 'claimed',
                  to: '/orders?status=claimed',
                  ...s.claimed,
                },
                unclaimed: {
                  tab: 'Unclaimed',
                  heading: 'Unclaimed Services',
                  sub: 'Orders ready for pickup',
                  all: 'unclaimed',
                  to: '/orders?status=received',
                  ...s.unclaimed,
                },
              }}
              detail={(o) =>
                o.status === 'claimed' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium">
                    <span aria-hidden className="size-2 rounded-full bg-success" />
                    Claimed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/25 px-2 py-0.5 text-xs font-medium">
                    <span aria-hidden className="size-2 rounded-full bg-gold" />
                    Unclaimed
                  </span>
                )
              }
            />
          </div>
        </div>
      )}
    </>
  );
}

const CardTitle = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <span className="flex items-center gap-1.5 text-base lg:text-sm xl:text-base">
    <Icon aria-hidden className="size-5 shrink-0" /> {children}
  </span>
);

type View = {
  tab: string;
  heading: string;
  sub: string;
  all: string;
  to: string;
  count: number;
  orders: OrderSummary[];
};

/** Two-way switch over the newest orders of each state, with a link to the full list. */
function OrdersCard<T extends string>({
  title,
  icon,
  label,
  views,
  initial,
  detail,
}: {
  title: string;
  icon: LucideIcon;
  label: string;
  views: Record<T, View>;
  initial: NoInfer<T>;
  detail: (o: OrderSummary) => ReactNode;
}) {
  const [key, setKey] = useState<T>(initial);
  const view = views[key];
  const name = view.tab.toLowerCase();
  return (
    <Card
      className="sm:p-4!"
      title={<CardTitle icon={icon}>{title}</CardTitle>}
      action={
        <Tabs
          label={label}
          tabs={(Object.keys(views) as T[]).map((k) => [k, views[k].tab] as const)}
          value={key}
          onChange={setKey}
        />
      }
    >
      <h3 className="text-sm font-semibold">{view.heading}</h3>
      <p className="text-[13px] text-muted">{view.sub}</p>
      {view.orders.length === 0 ? (
        <p className="mt-3 text-muted">No {name} orders.</p>
      ) : (
        <>
          <ul className="mt-2">
            {view.orders.slice(0, 3).map((o) => (
              <li key={o.id}>
                <Link
                  to={`/orders/${o.id}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-lg text-sm hover:bg-surface-2 sm:min-h-7"
                >
                  <span className="min-w-0 truncate">
                    <span
                      aria-hidden
                      className="mr-2 inline-block size-1.5 rounded-full bg-text align-middle"
                    />
                    <span className="num text-muted">{orderNo(o.id)}</span> {o.customerName}
                  </span>
                  <span className="shrink-0">{detail(o)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            to={view.to}
            className="mt-1 inline-flex min-h-11 items-center text-[13px] font-medium hover:underline sm:min-h-8"
          >
            View all {view.all} ({view.count})
          </Link>
        </>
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
        className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-orange hover:underline"
      >
        Restock inventory
        <ChevronRight aria-hidden className="size-4" />
      </Link>
    </>
  );
}
