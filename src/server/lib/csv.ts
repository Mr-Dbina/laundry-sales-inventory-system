// API-30/31: Excel-friendly CSV. UTF-8 BOM, CRLF, RFC 4180 quoting, and FAIL-12 formula
// neutralization (cells starting with = + - @ get a leading ').
export function csvCell(value: string | number | null): string {
  let s = value === null ? '' : String(value);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: (string | number | null)[][]) =>
  '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** Integer minor units to a fixed decimal string without float math: 88200, 2 -> "882.00". */
export function fixed(n: number, decimals: number): string {
  const scale = 10 ** decimals;
  const abs = Math.abs(n);
  const frac = String(abs % scale).padStart(decimals, '0');
  return `${n < 0 ? '-' : ''}${Math.floor(abs / scale)}.${frac}`;
}

/** UTC ISO instant to "YYYY-MM-DD HH:mm" Manila time. */
export const manilaStamp = (iso: string | null) =>
  iso === null
    ? null
    : new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
