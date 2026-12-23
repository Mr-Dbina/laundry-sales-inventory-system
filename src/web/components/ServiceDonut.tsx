// Dashboard "Sales by Category": share of orders per service.
import { useQuery } from '@tanstack/react-query';
import { ChartPie } from 'lucide-react';
import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { api, errorMessage, qk, qs, type SalesRow } from '../lib/api';
import { peso, presets } from '../lib/format';
import { Card, ErrorState, Select, Skeleton } from './ui';

const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
const OTHERS = 'var(--c5)';

/** ₱84.3K from ₱10,000 up, so it fits inside the ring. */
const short = (centavos: number) =>
  centavos < 1_000_000
    ? peso(centavos)
    : `₱${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(centavos / 100)}`;

/** The 4 services with the most orders; the rest become "Others". */
function slices(rows: SalesRow[]) {
  const sorted = [...rows].sort((a, b) => b.orders - a.orders);
  const top = sorted
    .slice(0, COLORS.length)
    .map((r, i) => ({ name: r.serviceName, orders: r.orders, color: COLORS[i]! }));
  const rest = sorted.slice(COLORS.length).reduce((n, r) => n + r.orders, 0);
  return rest ? [...top, { name: 'Others', orders: rest, color: OTHERS }] : top;
}

export function ServiceDonut() {
  const [range, setRange] = useState<string>('This month');
  const ranges = presets();
  const [, from, to] = ranges.find(([label]) => label === range)!;
  const query = useQuery({
    queryKey: qk.report('sales', { from, to }),
    queryFn: () => api<{ rows: SalesRow[] }>('GET', `/reports/sales-by-service${qs({ from, to })}`),
  });
  const data = slices(query.data?.rows ?? []);
  const total = data.reduce((n, s) => n + s.orders, 0);
  const sales = (query.data?.rows ?? []).reduce((n, r) => n + r.salesCentavos, 0);

  return (
    <Card
      className="sm:p-4!"
      title={
        <span className="flex items-center gap-1.5 text-base lg:text-sm xl:text-base">
          <ChartPie aria-hidden className="size-5 shrink-0" strokeWidth={2.25} /> Sales by Category
        </span>
      }
      action={
        <Select
          label="Category date range"
          className="w-32 text-xs [&_[role=combobox]]:rounded-full sm:[&_[role=combobox]]:min-h-8 [&>span:first-child]:sr-only"
          options={ranges.map(([label]) => ({ value: label, label }))}
          value={range}
          onChange={setRange}
        />
      }
    >
      {query.isPending ? (
        <Skeleton className="h-52" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : total === 0 ? (
        <p className="flex h-52 items-center justify-center text-muted">No sales in this period</p>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-3 lg:min-h-52">
          <div className="relative size-32 xl:size-36 shrink-0" aria-hidden>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="orders"
                  nameKey="name"
                  innerRadius="65%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  stroke="var(--surface)"
                  strokeWidth={data.length > 1 ? 1 : 0}
                  isAnimationActive={false}
                >
                  {data.map((s) => (
                    <Cell key={s.name} fill={s.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <b className="num text-[13px] leading-tight xl:text-[15px]">{short(sales)}</b>
              <span className="text-xs text-muted">Total Sales</span>
            </div>
          </div>
          <ul
            aria-label="Orders by service"
            className="flex min-w-32 flex-1 flex-col gap-2 text-xs leading-snug xl:text-[13px]"
          >
            {data.map((s) => (
              <li key={s.name} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: s.color }}
                />
                <span className="min-w-0 flex-1 break-words">{s.name}</span>
                <span className="num font-medium">
                  <span className="sr-only">{s.orders} orders, </span>
                  {Math.round((s.orders * 100) / total)}%
                </span>
              </li>
            ))}
            <li className="text-xs text-muted">% of orders</li>
          </ul>
        </div>
      )}
    </Card>
  );
}
