import { describe, expect, it } from 'vitest';
import {
  addonFitsService,
  basePriceCentavos,
  canTransition,
  chargedWeightG,
  loadWeightG,
  paymentState,
} from '../src/shared/pricing';
import { manilaDayStartUtc, manilaNextDayStartUtc } from '../src/server/lib/time';

describe('pricing (FR-4)', () => {
  it('TEST-5: price per load × loads', () => {
    expect(basePriceCentavos(8000, 1)).toBe(8000);
    expect(basePriceCentavos(22000, 3)).toBe(66000);
  });

  it('TEST-6: add-ons add price × qty', () => {
    const addons = [
      { priceCentavos: 1500, qty: 2 },
      { priceCentavos: 3500, qty: 1 },
    ];
    expect(basePriceCentavos(16000, 2, addons)).toBe(32000 + 3000 + 3500);
    expect(basePriceCentavos(23500, 1, [])).toBe(23500);
  });

  it('keeps the legacy charged weight (7 kg minimum)', () => {
    expect(chargedWeightG(10)).toBe(7000);
    expect(chargedWeightG(7350)).toBe(7350);
  });

  it('stores 8 kg per load, capped at the 200 kg column limit', () => {
    expect(loadWeightG(1)).toBe(8000);
    expect(loadWeightG(25)).toBe(200_000);
    expect(loadWeightG(50)).toBe(200_000);
  });

  it('drop-off hides liquid detergent and fabcon; self-service shows every add-on', () => {
    for (const name of ['Liquid detergent', 'fabcon ']) {
      expect(addonFitsService(name, true)).toBe(false);
      expect(addonFitsService(name, false)).toBe(true);
    }
    for (const name of ['Zonrox', 'Dryer extension', 'Wash extension'])
      expect(addonFitsService(name, true)).toBe(true);
  });

  it('derives payment state', () => {
    expect(paymentState(50000, 0)).toBe('unpaid');
    expect(paymentState(50000, 20000)).toBe('partial');
    expect(paymentState(50000, 50000)).toBe('paid');
    expect(paymentState(0, 0)).toBe('paid');
  });

  it('allows forward transitions and skips only', () => {
    expect(canTransition('received', 'washing')).toBe(true);
    expect(canTransition('received', 'ready')).toBe(true);
    expect(canTransition('ready', 'claimed')).toBe(true);
    expect(canTransition('washing', 'received')).toBe(false);
    expect(canTransition('washing', 'washing')).toBe(false);
    expect(canTransition('claimed', 'claimed')).toBe(false);
  });

  it('maps Manila dates to UTC bounds', () => {
    expect(manilaDayStartUtc('2026-12-14')).toBe('2026-12-13T16:00:00.000Z');
    expect(manilaNextDayStartUtc('2026-12-14')).toBe('2026-12-14T16:00:00.000Z');
    expect(manilaNextDayStartUtc('2026-12-31')).toBe('2026-12-31T16:00:00.000Z');
  });
});
