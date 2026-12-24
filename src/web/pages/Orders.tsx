// SCR-3. Filters live in the URL so back/refresh restore them.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ORDER_STATUSES, STATUS_LABEL } from '../../shared/pricing';
import { DataTable } from '../components/DataTable';
import { usePageTitle } from '../components/Layout';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  PageHeader,
  PaymentChip,
  Select,
  SkeletonRows,
  StatusChip,
  cx,
} from '../components/ui';
import { api, errorMessage, qk, qs, type OrderSummary, type Page, type User } from '../lib/api';
import { can, isOwner } from '../lib/auth';
import { orderNo, peso, shortDate } from '../lib/format';
import { useOpenNewOrder } from './NewOrder';
import { ConfirmOrderModal, PaymentModal } from './OrderModals';

const LIMIT = 25;

export function OrdersPage({ user }: { user: User }) {
  usePageTitle('Orders');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const openNew = useOpenNewOrder();
  const [paying, setPaying] = useState<OrderSummary | null>(null);
  const [deleting, setDeleting] = useState<OrderSummary | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');

  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    paymentState: params.get('payment') ?? '',
    page: Number(params.get('page')) || 1,
  };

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
        `/orders${qs({ q: filters.q, status: filters.status, paymentState: filters.paymentState, page: filters.page, limit: LIMIT })}`,
      ),
    placeholderData: keepPreviousData,
  });

  const newButton = can(user, 'orders.create') && (
    <Button variant="primary" onClick={openNew}>
      New order
    </Button>
  );
  const canPay = can(user, 'payments.record');
  const owner = isOwner(user);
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
          'mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]',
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
        <Select
          label="Status"
          value={filters.status}
          onChange={(v) => setParam('status', v)}
          options={[
            { value: '', label: 'All statuses' },
            ...ORDER_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })),
          ]}
        />
        <Select
          label="Payment"
          value={filters.paymentState}
          onChange={(v) => setParam('payment', v)}
          options={[
            { value: '', label: 'All payments' },
            { value: 'unpaid', label: 'Unpaid' },
            { value: 'partial', label: 'Partial' },
            { value: 'paid', label: 'Paid' },
            { value: 'voided', label: 'Voided' },
          ]}
        />
      </div>

      {query.isPending ? (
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
              ...(canPay || owner
                ? [
                    {
                      header: 'Actions',
                      align: 'right' as const,
                      cell: (o: OrderSummary) => (
                        <div className="flex justify-end gap-1">
                          {canPay && o.balanceCentavos > 0 && (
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
                          )}
                          {owner && (
                            <IconButton
                              label={`Delete order ${orderNo(o.id)}`}
                              variant="danger"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleting(o);
                              }}
                            >
                              <Trash2 aria-hidden className="size-4" />
                            </IconButton>
                          )}
                        </div>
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
      {deleting && (
        <ConfirmOrderModal action="delete" order={deleting} onClose={() => setDeleting(null)} />
      )}
    </>
  );
}
