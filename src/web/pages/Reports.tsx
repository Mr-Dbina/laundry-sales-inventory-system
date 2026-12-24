// SCR-8. Tab and range live in the URL.
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { DataTable } from '../components/DataTable';
import { usePageTitle } from '../components/Layout';
import {
  Button,
  Card,
  DatePicker,
  EmptyState,
  ErrorState,
  PageHeader,
  Select,
  SkeletonRows,
  cx,
} from '../components/ui';
import { api, errorMessage, qk, qs, type OrderSummary, type SalesRow } from '../lib/api';
import { manilaToday, orderNo, peso, presets, shortDate } from '../lib/format';

const TABS = [
  ['sales', 'Sales by service'],
  ['payments', 'Payments by method'],
  ['utang', 'Not paid'],
  ['general', 'General'],
] as const;
type Tab = (typeof TABS)[number][0];

type GeneralRow = {
  id: number;
  customerName: string;
  createdAt: string;
  serviceName: string;
  methods: ('cash' | 'gcash')[];
  paidCentavos: number;
  voided: boolean;
};
const paidWith = (r: GeneralRow) =>
  r.voided
    ? `Owner — ${peso(0)}`
    : r.methods.map((m) => (m === 'cash' ? 'Cash' : 'GCash')).join(' / ') || 'Not paid';

type Payments = { cashCentavos: number; gcashCentavos: number; totalCentavos: number };

export function ReportsPage() {
  usePageTitle('Reports');
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'sales') as Tab;
  const p = presets();
  const today = manilaToday();
  const from = params.get('from') ?? p[2][1];
  const to = params.get('to') ?? p[2][2];
  const rangeError = from > to ? 'From date must be on or before To date.' : null;

  const set = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    // An empty value (date Clear) drops the param, so the range falls back to This month.
    for (const [k, v] of Object.entries(values))
      if (v) next.set(k, v);
      else next.delete(k);
    setParams(next, { replace: true });
  };

  const sales = useQuery({
    queryKey: qk.report('sales', { from, to }),
    queryFn: () =>
      api<{ rows: SalesRow[]; voidedOrders: number }>(
        'GET',
        `/reports/sales-by-service${qs({ from, to })}`,
      ),
    enabled: tab === 'sales' && !rangeError,
  });
  const payments = useQuery({
    queryKey: qk.report('payments', { from, to }),
    queryFn: () => api<Payments>('GET', `/reports/payments-by-method${qs({ from, to })}`),
    enabled: tab === 'payments' && !rangeError,
  });
  const utang = useQuery({
    queryKey: qk.report('utang', {}),
    queryFn: () => api<OrderSummary[]>('GET', '/reports/utang'),
    enabled: tab === 'utang',
  });

  const general = useQuery({
    queryKey: qk.report('general', { from, to }),
    queryFn: () => api<GeneralRow[]>('GET', `/reports/general${qs({ from, to })}`),
    enabled: tab === 'general' && !rangeError,
  });

  // Every tab downloads a PDF table built by the server (API-30/31/39/40).
  const exportFile = () => {
    const name = { sales: 'orders', payments: 'payments', utang: 'not-paid', general: 'general' }[
      tab
    ];
    window.location.assign(
      `/api/v1/reports/export/${name}.pdf${tab === 'utang' ? '' : qs({ from, to })}`,
    );
  };

  // Voided orders are the owner's own laundry: one ₱0.00 line after the services.
  const salesRows = [
    ...(sales.data?.rows ?? []),
    ...(sales.data?.voidedOrders
      ? [{ serviceName: `Owner — ${peso(0)}`, orders: sales.data.voidedOrders, salesCentavos: 0 }]
      : []),
  ];
  const active = { sales, payments, utang, general }[tab];

  return (
    <>
      <PageHeader title="Reports" />
      {tab !== 'utang' && (
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="grid grid-cols-2 gap-3 lg:w-96">
            <DatePicker
              label="From"
              value={from}
              today={today}
              range={[from, to]}
              error={rangeError}
              onChange={(v) => set({ from: v })}
            />
            <DatePicker
              label="To"
              value={to}
              today={today}
              range={[from, to]}
              onChange={(v) => set({ to: v })}
            />
          </div>
          <Select
            label="Date range"
            className="lg:w-56"
            options={p.map(([label]) => ({ value: label, label }))}
            value={p.find(([, f, t]) => from === f && to === t)?.[0] ?? ''}
            placeholder="Custom"
            onChange={(v) => {
              const [, f, t] = p.find(([label]) => label === v)!;
              set({ from: f, to: t });
            }}
          />
        </div>
      )}

      <div
        role="tablist"
        aria-label="Report"
        className="mb-4 flex flex-wrap gap-1 border-b border-border"
      >
        {TABS.map(([t, label]) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => set({ tab: t })}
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

      <div className="mb-4 flex justify-end">
        <Button onClick={exportFile} disabled={!!rangeError && tab !== 'utang'}>
          <Download aria-hidden className="size-4" />
          Export file
        </Button>
      </div>

      <div role="tabpanel">
        {rangeError && tab !== 'utang' ? null : active.isPending ? (
          <SkeletonRows />
        ) : active.isError ? (
          <ErrorState message={errorMessage(active.error)} onRetry={() => active.refetch()} />
        ) : tab === 'sales' ? (
          !salesRows.length ? (
            <EmptyState message="No sales in this date range." />
          ) : (
            <DataTable
              caption="Sales by service"
              rows={salesRows}
              rowKey={(r) => r.serviceName}
              columns={[
                { header: 'Service', primary: true, cell: (r) => r.serviceName },
                { header: 'Orders', align: 'right', cell: (r) => r.orders },
                { header: 'Sales', align: 'right', cell: (r) => peso(r.salesCentavos) },
              ]}
            />
          )
        ) : tab === 'payments' ? (
          payments.data && (
            <Card>
              {payments.data.totalCentavos === 0 ? (
                <EmptyState message="No payments in this date range." />
              ) : (
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {(
                    [
                      ['Cash', payments.data.cashCentavos],
                      ['GCash', payments.data.gcashCentavos],
                      ['Total', payments.data.totalCentavos],
                    ] as const
                  ).map(([label, c]) => (
                    <div key={label}>
                      <dt className="text-sm text-muted">{label}</dt>
                      <dd className="num text-[22px] font-bold sm:text-[28px]">{peso(c)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Card>
          )
        ) : tab === 'general' ? (
          !general.data?.length ? (
            <EmptyState message="No orders in this date range." />
          ) : (
            <DataTable
              caption="General"
              rows={general.data}
              rowKey={(r) => r.id}
              columns={[
                { header: 'Name', primary: true, cell: (r) => r.customerName },
                { header: 'Date', cell: (r) => shortDate(r.createdAt) },
                { header: 'Service', cell: (r) => r.serviceName },
                { header: 'Payment Method', cell: paidWith },
                {
                  header: 'Total Service Payment',
                  align: 'right',
                  cell: (r) => peso(r.paidCentavos),
                },
              ]}
            />
          )
        ) : !utang.data?.length ? (
          <EmptyState message="No unpaid balances." />
        ) : (
          <DataTable
            caption="Not paid"
            rows={utang.data}
            rowKey={(o) => o.id}
            columns={[
              {
                header: 'Order',
                primary: true,
                cell: (o) => (
                  <span>
                    <span className="font-mono text-sm text-muted">{orderNo(o.id)}</span>{' '}
                    {o.customerName}
                  </span>
                ),
              },
              { header: 'Balance', align: 'right', cell: (o) => peso(o.balanceCentavos) },
            ]}
          />
        )}
      </div>
    </>
  );
}
