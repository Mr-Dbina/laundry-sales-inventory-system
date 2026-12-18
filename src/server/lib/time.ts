// A3: day boundaries follow Asia/Manila (UTC+8, no DST). Timestamps are stored as UTC ISO.
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** UTC ISO instant of 00:00 Manila time on a YYYY-MM-DD date. */
export const manilaDayStartUtc = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) - MANILA_OFFSET_MS).toISOString();

/** UTC ISO instant of 00:00 Manila time on the day after `date` (exclusive upper bound). */
export const manilaNextDayStartUtc = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) - MANILA_OFFSET_MS + 86_400_000).toISOString();
