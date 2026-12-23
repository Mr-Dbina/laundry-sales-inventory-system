// Dashboard "Sales by Category": share of orders per service.
import { useQuery } from '@tanstack/react-query';
import { ChartPie } from 'lucide-react';
import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { api, errorMessage, qk, qs, type SalesRow } from '../lib/api';
import { presets } from '../lib/format';
import { Card, ErrorState, Select, Skeleton } from './ui';

const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
const OTHERS = 'var(--text-muted)';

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

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <ChartPie aria-hidden className="size-5" /> Sales by Category
        </span>
      }
      action={
        <Select
          label="Category date range"
          className="w-36 text-sm [&>span:first-child]:sr-only"
          options={ranges.map(([label]) => ({ value: label, label }))}
          value={range}
          onChange={setRange}
        />
      }
    >
      {query.isPending ? (
        <Skeleton className="h-56" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : total === 0 ? (
        <p className="flex h-56 items-center justify-center text-muted">No sales in this period</p>
      ) : (
        <div className="flex flex-col items-center gap-5">
          <div className="relative size-44" aria-hidden>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="orders"
                  nameKey="name"
                  innerRadius="66%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  stroke="var(--surface)"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {data.map((s) => (
                    <Cell key={s.name} fill={s.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <b className="num text-[22px] leading-tight">{total}</b>
              <span className="text-sm text-muted">{total === 1 ? 'order' : 'orders'}</span>
            </div>
          </div>
          <ul aria-label="Orders by service" className="flex w-full flex-col gap-2 text-sm">
            {data.map((s) => (
              <li key={s.name} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-full"
                  style={{ background: s.color }}
                />
                <span className="min-w-0 flex-1 break-words">{s.name}</span>
                <span className="num text-muted">
                  {s.orders} {s.orders === 1 ? 'order' : 'orders'}
                </span>
                <b className="num w-10 text-right">{Math.round((s.orders * 100) / total)}%</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
