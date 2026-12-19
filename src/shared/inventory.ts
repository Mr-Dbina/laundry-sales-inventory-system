// Soap ratio (owner, 2026-12-19): 1 unit = 10 loads, so 100 milli-units per load by default.
export const DEFAULT_MILLI_PER_LOAD = 100;

/** Whole loads the stock still covers; 0 when empty or negative. Integer math only. */
export const estimatedLoads = (quantityMilli: number, milliPerLoad = DEFAULT_MILLI_PER_LOAD) =>
  quantityMilli > 0 && milliPerLoad > 0 ? Math.floor(quantityMilli / milliPerLoad) : 0;
