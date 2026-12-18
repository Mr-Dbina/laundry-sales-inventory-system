import { describe, expect, it } from 'vitest';
import {
  basePriceCentavos,
  canTransition,
  chargedWeightG,
  paymentState,
} from '../src/shared/pricing';
import { manilaDayStartUtc, manilaNextDayStartUtc } from '../src/server/lib/time';

describe('pricing (FR-4)', () => {
  it('TEST-5: 7.35 kg × ₱120.00/kg = ₱882.00', () => {
    expect(chargedWeightG(7350)).toBe(7350);
    expect(basePriceCentavos(12000, 7350)).toBe(88200);
  });

  it('TEST-6: below 7 kg charges 7 kg', () => {
    expect(chargedWeightG(10)).toBe(7000);
    expect(chargedWeightG(6999)).toBe(7000);
    expect(basePriceCentavos(12000, 5000)).toBe(84000);
    expect(basePriceCentavos(7000, 7000)).toBe(49000);
  });

  it('rounds to the nearest centavo, half up, with integers only', () => {
    expect(basePriceCentavos(12345, 7351)).toBe(90748); // 90748.095
    expect(basePriceCentavos(1001, 7500)).toBe(7508); // 7507.5
    expect(basePriceCentavos(1001, 7499)).toBe(7506); // 7506.499
    expect(basePriceCentavos(99_999_999, 200_000)).toBe(19_999_999_800);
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
