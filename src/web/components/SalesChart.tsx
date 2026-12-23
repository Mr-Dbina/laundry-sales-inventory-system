// CMP-10: line chart with tooltip, delta label, text summary and table alternative.
import { ChevronDown, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { Series } from '../lib/api';
import { peso } from '../lib/format';

const PREVIOUS = { week: 'previous week', month: 'previous month', year: 'previous year' };
const compact = new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 });

type Point = Series['buckets'][number];

function ChartTooltip({ active, payload }: TooltipContentProps) {
  const p = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm shadow-lg">
      <div className="font-medium">{p.label}</div>
      <div className="num">{peso(p.salesCentavos)}</div>
      <div className="num text-muted">
        {p.orders} {p.orders === 1 ? 'order' : 'orders'}
      </div>
    </div>
  );
}

export function DeltaLabel({ delta, period }: { delta: number | null; period: Series['period'] }) {
  const Icon = delta === null || delta === 0 ? Minus : delta > 0 ? TrendingUp : TrendingDown;
  const color =
    delta === null || delta === 0 ? 'text-muted' : delta > 0 ? 'text-success' : 'text-danger';
  const text =
    delta === null
      ? `No sales in the ${PREVIOUS[period]}`
      : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}% vs ${PREVIOUS[period]}`;
  return (
    <p className="flex items-center gap-1.5 text-[13px]">
      {delta === null ? (
        <span aria-hidden className="h-0.5 w-4 rounded-full bg-[var(--c1)]" />
      ) : (
        <Icon aria-hidden className={`size-4 ${color}`} />
      )}
      <span>{text}</span>
    </p>
  );
}

export function SalesChart({ series }: { series: Series }) {
  const empty = series.totalSalesCentavos === 0;
  return (
    <div className="flex flex-col gap-1">
      <p className="sr-only">
        Sales total {peso(series.totalSalesCentavos)} from {series.totalOrders} orders.
      </p>
      {empty ? (
        <p className="flex h-44 items-center justify-center text-muted">No sales in this period</p>
      ) : (
        <div className="h-44 w-full" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series.buckets} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="sales-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--c1)', stopOpacity: 0.28 }} />
                  <stop offset="1" style={{ stopColor: 'var(--c1)', stopOpacity: 0 }} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                stroke="var(--border)"
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                width={48}
                tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                stroke="var(--border)"
                tickLine={false}
                tickFormatter={(c: number) => `₱${compact.format(Math.round(c / 100))}`}
              />
              <Tooltip content={ChartTooltip} cursor={{ stroke: 'var(--border)' }} />
              <Area
                type="monotone"
                dataKey="salesCentavos"
                stroke="var(--c1)"
                strokeWidth={2}
                fill="url(#sales-fill)"
                dot={{ r: 4, fill: 'var(--c1)', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <details className="group text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-orange sm:min-h-8">
          Show as table
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <table className="mt-2 w-full">
          <caption className="sr-only">Sales by period</caption>
          <thead className="text-muted">
            <tr>
              <th scope="col" className="py-1 text-left font-medium">
                Period
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Orders
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Sales
              </th>
            </tr>
          </thead>
          <tbody>
            {series.buckets.map((b) => (
              <tr key={b.key} className="border-t border-border">
                <td className="py-1">{b.label}</td>
                <td className="num py-1 text-right">{b.orders}</td>
                <td className="num py-1 text-right">{peso(b.salesCentavos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
