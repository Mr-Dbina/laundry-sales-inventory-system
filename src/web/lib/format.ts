import { DEFAULT_MILLI_PER_LOAD, estimatedLoads } from '../../shared/inventory';
// Integer-only money and weight helpers (ADR-4). The API sends centavos, grams and
// milli-units; floats are never used for money.

const group = (n: number) => n.toLocaleString('en-PH');

/** 123450 → "₱1,234.50"; negative → "-₱50.00". */
export function peso(centavos: number): string {
  const sign = centavos < 0 ? '-' : '';
  const abs = Math.abs(centavos);
  return `${sign}₱${group(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
}

/** Milli-units to a short decimal: 2500 → "2.5", -1000 → "-1". */
export function qty(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const abs = Math.abs(milli);
  const frac = String(abs % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return `${sign}${group(Math.trunc(abs / 1000))}${frac ? `.${frac}` : ''}`;
}

/** Parses a decimal string into an integer at `scale` decimals, or null when invalid.
 *  parseScaled("1,234.5", 2) → 123450. Never touches floats. */
/** Stock with the loads it still covers: "12.5 L · ~125 loads". */
export const stockWithLoads = (i: {
  quantityMilli: number;
  unit: string;
  perLoadMilli?: number | null;
}) => {
  const n = estimatedLoads(i.quantityMilli, i.perLoadMilli ?? DEFAULT_MILLI_PER_LOAD);
  const unit = i.unit === 'pcs' && i.quantityMilli === 1000 ? 'pc' : i.unit; // "1 pc", not "1 pcs"
  return `${qty(i.quantityMilli)} ${unit} · ~${group(n)} ${n === 1 ? 'load' : 'loads'}`;
};

export function parseScaled(
  input: string,
  scale: number,
  opts: { allowNegative?: boolean } = {},
): number | null {
  const s = input.trim().replace(/,/g, '');
  const re = new RegExp(`^(${opts.allowNegative ? '-?' : ''})(\\d{1,9})(?:\\.(\\d{0,${scale}}))?$`);
  const m = re.exec(s);
  if (!m) return null;
  const value = Number(m[2]) * 10 ** scale + Number((m[3] ?? '').padEnd(scale, '0') || 0);
  return m[1] ? -value : value;
}

export const parseCentavos = (s: string, allowNegative = false) =>
  parseScaled(s, 2, { allowNegative });
export const parseMilli = (s: string, allowNegative = false) =>
  parseScaled(s, 3, { allowNegative });

/** Centavos → editable input value: 84000 → "840.00". */
export const centavosInput = (c: number) => peso(c).replace(/[₱,]/g, '');
/** Milli → editable input value. */
export const milliInput = (m: number) => qty(m).replace(/,/g, '');

const manila = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
const dateFmt = manila({ month: 'short', day: 'numeric', year: 'numeric' });
const dateTimeFmt = manila({
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export const shortDate = (iso: string) => dateFmt.format(new Date(iso));
export const dateTime = (iso: string) => dateTimeFmt.format(new Date(iso));

/** Today's date in Manila as YYYY-MM-DD, optionally shifted by whole days. */
export function manilaToday(offsetDays = 0): string {
  const d = new Date(Date.now() + 8 * 3_600_000 + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Monday-start week, month and year ranges in Manila dates. */
export function presets() {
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

export const orderNo = (id: number) => `#${String(id).padStart(5, '0')}`;
