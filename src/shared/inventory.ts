// Soap ratio (owner, 2026-12-19): 65 milli-units (0.065 pc, 65 mL of a 1,000 mL pc) per load or
// add-on, so 1 pc covers 1000 / 65 ≈ 15.38 → ~15 loads. Supersedes the earlier 1/15 pc (67).
export const DEFAULT_MILLI_PER_LOAD = 65;

/** Loads the stock still covers, rounded to the nearest whole load (1 pc at 65 → 15); 0 when
 *  empty or negative. Integer math only. */
export const estimatedLoads = (quantityMilli: number, milliPerLoad = DEFAULT_MILLI_PER_LOAD) =>
  quantityMilli > 0 && milliPerLoad > 0
    ? Math.floor((2 * quantityMilli + milliPerLoad) / (2 * milliPerLoad))
    : 0;
