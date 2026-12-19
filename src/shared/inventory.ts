// Soap ratio (owner, 2026-12-19): 1 pc = 10 L = 15 loads, so 1/15 pc ≈ 67 milli-units per load.
export const DEFAULT_MILLI_PER_LOAD = 67;

/** Loads the stock still covers, rounded to the nearest whole load (1 pc at 67 → 15); 0 when
 *  empty or negative. Integer math only. */
export const estimatedLoads = (quantityMilli: number, milliPerLoad = DEFAULT_MILLI_PER_LOAD) =>
  quantityMilli > 0 && milliPerLoad > 0
    ? Math.floor((2 * quantityMilli + milliPerLoad) / (2 * milliPerLoad))
    : 0;
