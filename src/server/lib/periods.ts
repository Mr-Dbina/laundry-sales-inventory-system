// API-25 bucket math on Manila calendar dates (YYYY-MM-DD strings). Pure, so TEST-18 to
// TEST-20 run without a database.
export type Period = 'week' | 'month' | 'year';
export type Bucket = { key: string; label: string; from: string | null; to: string | null };
export type PeriodRange = { from: string; to: string; buckets: Bucket[] };

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00.000Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY);
const pad = (n: number) => String(n).padStart(2, '0');
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today's date in Manila (UTC+8, no DST). */
export const manilaToday = (now = Date.now()) => fromMs(now + 8 * 3_600_000);

export function periodRange(period: Period, anchor: string): PeriodRange {
  const [y, m] = anchor.split('-').map(Number) as [number, number];
  if (period === 'week') {
    const mon = addDays(anchor, -((new Date(toMs(anchor)).getUTCDay() + 6) % 7));
    const buckets = WEEKDAYS.map((label, i) => {
      const d = addDays(mon, i);
      return { key: d, label, from: d, to: d };
    });
    return { from: mon, to: addDays(mon, 6), buckets };
  }
  if (period === 'month') {
    const last = daysInMonth(y, m);
    const ym = `${y}-${pad(m)}`;
    const buckets = [1, 8, 15, 22, 29].map((start, i) => {
      const end = i === 4 ? last : start + 6;
      // W5 is empty in a 28-day February.
      return start > last
        ? { key: `${ym}-W5`, label: 'W5', from: null, to: null }
        : {
            key: `${ym}-W${i + 1}`,
            label: `W${i + 1}`,
            from: `${ym}-${pad(start)}`,
            to: `${ym}-${pad(end)}`,
          };
    });
    return { from: `${ym}-01`, to: `${ym}-${pad(last)}`, buckets };
  }
  const buckets = MONTHS.map((label, i) => ({
    key: `${y}-${pad(i + 1)}`,
    label,
    from: `${y}-${pad(i + 1)}-01`,
    to: `${y}-${pad(i + 1)}-${pad(daysInMonth(y, i + 1))}`,
  }));
  return { from: `${y}-01-01`, to: `${y}-12-31`, buckets };
}

/** Anchor inside the period before the one containing `anchor`. */
export function previousAnchor(period: Period, anchor: string) {
  const [y, m] = anchor.split('-').map(Number) as [number, number];
  if (period === 'week') return addDays(anchor, -7);
  if (period === 'month') return m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
  return `${y - 1}-01-01`;
}

/** Sums per-day rows into buckets. Days compare as ISO strings. */
export function fillBuckets(
  buckets: Bucket[],
  days: { day: string; salesCentavos: number; orders: number }[],
) {
  return buckets.map((b) => {
    const inB = days.filter((d) => b.from !== null && d.day >= b.from && d.day <= b.to!);
    return {
      key: b.key,
      label: b.label,
      salesCentavos: inB.reduce((s, d) => s + d.salesCentavos, 0),
      orders: inB.reduce((s, d) => s + d.orders, 0),
    };
  });
}

/** Percent change to one decimal; null when the previous period had no sales. */
export const deltaPercent = (current: number, previous: number) =>
  previous === 0 ? null : Math.round(((current - previous) * 1000) / previous) / 10;
