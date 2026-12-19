// SCR-8. Tab and range live in the URL.
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { DataTable } from '../components/DataTable';
import { usePageTitle } from '../components/Layout';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonRows,
  cx,
} from '../components/ui';
import { api, errorMessage, qk, qs, type OrderSummary } from '../lib/api';
import { kg, manilaToday, orderNo, peso } from '../lib/format';

const TABS = [
  ['sales', 'Sales by service'],
  ['payments', 'Payments by method'],
  ['utang', 'Not paid'],
] as const;
type Tab = (typeof TABS)[number][0];

type SalesRow = { serviceName: string; orders: number; weightG: number; salesCentavos: number };
type Payments = { cashCentavos: number; gcashCentavos: number; totalCentavos: number };
type UtangRow = OrderSummary & { ageDays: number };

/** Monday-start week, month and year ranges in Manila dates. */
function presets() {
  const today = manilaToday();
  const d = new Date(`${today}T00:00:00Z`);
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return [
    ['Today', today, today],
    ['This week', monday, today],
    ['This month', `${today.slice(0, 8)}01`, today],
    ['This year', `${today.slice(0, 5)}01-01`, today],
  ] as const;
}

// Same rules as the server CSV: quote every cell, neutralize = + - @ (formula injection).
function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v);
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const blob = new Blob([`\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`], {
    type: 'text/csv;charset=utf-8',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ReportsPage() {
  usePageTitle('Reports');
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'sales') as Tab;
  const p = presets();
  const from = params.get('from') ?? p[2][1];
  const to = params.get('to') ?? p[2][2];
  const rangeError = from > to ? 'From date must be on or before To date.' : null;

  const set = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(values)) next.set(k, v);
    setParams(next, { replace: true });
  };

  const sales = useQuery({
    queryKey: qk.report('sales', { from, to }),
    queryFn: () => api<{ rows: SalesRow[] }>('GET', `/reports/sales-by-service${qs({ from, to })}`),
    enabled: tab === 'sales' && !rangeError,
  });
  const payments = useQuery({
    queryKey: qk.report('payments', { from, to }),
    queryFn: () => api<Payments>('GET', `/reports/payments-by-method${qs({ from, to })}`),
    enabled: tab === 'payments' && !rangeError,
  });
  const utang = useQuery({
    queryKey: qk.report('utang', {}),
    queryFn: () => api<UtangRow[]>('GET', '/reports/utang'),
    enabled: tab === 'utang',
  });

  const exportCsv = () => {
    if (tab === 'utang')
      return downloadCsv(`not-paid-${manilaToday()}.csv`, [
        ['Order #', 'Customer', 'Phone', 'Balance (PHP)', 'Age (days)'],
        ...(utang.data ?? []).map((o) => [
          o.id,
          o.customerName,
          o.phone ?? '',
          peso(o.balanceCentavos).replace(/[₱,]/g, ''),
          o.ageDays,
        ]),
      ]);
    // Server CSVs (API-30/31): orders for sales, payments for payments.
    window.location.assign(
      `/api/v1/reports/export/${tab === 'sales' ? 'orders' : 'payments'}.csv${qs({ from, to })}`,
    );
  };

  const active = { sales, payments, utang }[tab];

  return (
    <>
      <PageHeader title="Reports" />
      {tab !== 'utang' && (
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="grid grid-cols-2 gap-3 lg:w-96">
            <Field label="From" error={rangeError}>
              {(a) => (
                <Input
                  {...a}
                  type="date"
                  value={from}
                  onChange={(e) => set({ from: e.target.value })}
                />
              )}
            </Field>
            <Field label="To">
              {(a) => (
                <Input
                  {...a}
                  type="date"
                  value={to}
                  onChange={(e) => set({ to: e.target.value })}
                />
              )}
            </Field>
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
        <Button onClick={exportCsv} disabled={!!rangeError && tab !== 'utang'}>
          <Download aria-hidden className="size-4" />
          Export CSV
        </Button>
      </div>

      <div role="tabpanel">
        {rangeError && tab !== 'utang' ? null : active.isPending ? (
          <SkeletonRows />
        ) : active.isError ? (
          <ErrorState message={errorMessage(active.error)} onRetry={() => active.refetch()} />
        ) : tab === 'sales' ? (
          !sales.data?.rows.length ? (
            <EmptyState message="No sales in this date range." />
          ) : (
            <DataTable
              caption="Sales by service"
              rows={sales.data.rows}
              rowKey={(r) => r.serviceName}
              columns={[
                { header: 'Service', primary: true, cell: (r) => r.serviceName },
                { header: 'Orders', align: 'right', cell: (r) => r.orders },
                { header: 'Weight', align: 'right', cell: (r) => kg(r.weightG) },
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
              {
                header: 'Age',
                align: 'right',
                cell: (o) => `${o.ageDays} ${o.ageDays === 1 ? 'day' : 'days'}`,
              },
            ]}
          />
        )}
      </div>
    </>
  );
}
