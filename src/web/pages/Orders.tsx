// SCR-3. Filters live in the URL so back/refresh restore them.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ORDER_STATUSES } from '../../shared/pricing';
import { DataTable } from '../components/DataTable';
import { usePageTitle } from '../components/Layout';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  PaymentChip,
  Select,
  SkeletonRows,
  STATUS_LABEL,
  StatusChip,
  cx,
} from '../components/ui';
import { api, errorMessage, qk, qs, type OrderSummary, type Page, type User } from '../lib/api';
import { can } from '../lib/auth';
import { kg, orderNo, peso, shortDate } from '../lib/format';
import { useOpenNewOrder } from './NewOrder';
import { PaymentModal } from './OrderModals';

const LIMIT = 25;

export function OrdersPage({ user }: { user: User }) {
  usePageTitle('Orders');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const openNew = useOpenNewOrder();
  const [paying, setPaying] = useState<OrderSummary | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');

  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    paymentState: params.get('payment') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    page: Number(params.get('page')) || 1,
  };
  const rangeError = filters.from && filters.to && filters.from > filters.to;

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value);
    else p.delete(key);
    if (key !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };

  // Debounce search 300 ms.
  useEffect(() => {
    if (search === filters.q) return;
    const t = setTimeout(() => setParam('q', search.trim()), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useQuery({
    queryKey: qk.orders(filters),
    queryFn: () =>
      api<Page<OrderSummary>>(
        'GET',
        `/orders${qs({ q: filters.q, status: filters.status, paymentState: filters.paymentState, from: filters.from, to: filters.to, page: filters.page, limit: LIMIT })}`,
      ),
    enabled: !rangeError,
    placeholderData: keepPreviousData,
  });

  const newButton = can(user, 'orders.create') && (
    <Button variant="primary" onClick={openNew}>
      New order
    </Button>
  );
  const canPay = can(user, 'payments.record');
  const data = query.data;
  const start = data && data.total ? (data.page - 1) * data.limit + 1 : 0;
  const end = data ? Math.min(data.page * data.limit, data.total) : 0;

  return (
    <>
      <PageHeader title="Orders" action={newButton} />

      <Button
        className="mb-3 w-full sm:hidden"
        onClick={() => setFiltersOpen((o) => !o)}
        aria-expanded={filtersOpen}
      >
        <SlidersHorizontal aria-hidden className="size-4" />
        Filters
      </Button>
      <div
        className={cx(
          'mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr]',
          !filtersOpen && 'max-sm:hidden',
        )}
      >
        <Field label="Search">
          {(a) => (
            <Input
              {...a}
              type="search"
              placeholder="Search name or order #"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </Field>
        <Field label="Status">
          {(a) => (
            <Select
              {...a}
              value={filters.status}
              onChange={(e) => setParam('status', e.target.value)}
            >
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Payment">
          {(a) => (
            <Select
              {...a}
              value={filters.paymentState}
              onChange={(e) => setParam('payment', e.target.value)}
            >
              <option value="">All payments</option>
              <option value="unpaid">Unpaid</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
            </Select>
          )}
        </Field>
        <Field label="From" error={rangeError ? 'From date must be on or before To date.' : null}>
          {(a) => (
            <Input
              {...a}
              type="date"
              value={filters.from}
              onChange={(e) => setParam('from', e.target.value)}
            />
          )}
        </Field>
        <Field label="To">
          {(a) => (
            <Input
              {...a}
              type="date"
              value={filters.to}
              onChange={(e) => setParam('to', e.target.value)}
            />
          )}
        </Field>
      </div>

      {query.isPending && !rangeError ? (
        <SkeletonRows rows={8} />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : !data?.items.length ? (
        <EmptyState message="No orders match these filters." action={newButton} />
      ) : (
        <>
          <DataTable
            caption="Orders"
            rows={data.items}
            rowKey={(o) => o.id}
            onRowClick={(o) => navigate(`/orders/${o.id}`)}
            columns={[
              {
                header: 'Order',
                primary: true,
                cell: (o) => (
                  <Link
                    to={`/orders/${o.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex min-h-11 items-center gap-2 font-medium hover:underline sm:min-h-0"
                  >
                    <span className="font-mono text-sm text-muted">{orderNo(o.id)}</span>
                    <span className="break-words">{o.customerName}</span>
                  </Link>
                ),
              },
              { header: 'Service', cell: (o) => o.serviceName },
              { header: 'Weight', align: 'right', cell: (o) => kg(o.weightG) },
              { header: 'Total', align: 'right', cell: (o) => peso(o.totalCentavos) },
              {
                header: 'Balance',
                align: 'right',
                cell: (o) => (
                  <span className="inline-flex items-center gap-2">
                    {peso(o.balanceCentavos)} <PaymentChip state={o.paymentState} />
                  </span>
                ),
              },
              { header: 'Status', cell: (o) => <StatusChip status={o.status} /> },
              { header: 'Date', cell: (o) => shortDate(o.createdAt) },
              ...(canPay
                ? [
                    {
                      header: 'Actions',
                      cell: (o: OrderSummary) =>
                        o.balanceCentavos > 0 && (
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPaying(o);
                            }}
                            aria-label={`Pay order ${orderNo(o.id)}`}
                          >
                            Pay
                          </Button>
                        ),
                    },
                  ]
                : []),
            ]}
          />
          <nav
            aria-label="Pagination"
            className="mt-4 flex flex-wrap items-center justify-between gap-2"
          >
            <p className="num text-sm text-muted">
              Showing {start}–{end} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={data.page <= 1}
                onClick={() => setParam('page', String(data.page - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => setParam('page', String(data.page + 1))}
              >
                Next
              </Button>
            </div>
          </nav>
        </>
      )}
      {paying && <PaymentModal order={paying} onClose={() => setPaying(null)} />}
    </>
  );
}
