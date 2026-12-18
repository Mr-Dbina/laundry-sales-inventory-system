import { describe, expect, it } from 'vitest';
import {
  deltaPercent,
  fillBuckets,
  manilaToday,
  periodRange,
  previousAnchor,
} from '../src/server/lib/periods';

describe('periodRange (API-25)', () => {
  it('TEST-18: week is 7 buckets Mon to Sun around the anchor', () => {
    const r = periodRange('week', '2026-12-17'); // Thursday
    expect(r.from).toBe('2026-12-14');
    expect(r.to).toBe('2026-12-20');
    expect(r.buckets.map((b) => b.label)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(r.buckets[0]).toMatchObject({ key: '2026-12-14', from: '2026-12-14', to: '2026-12-14' });
    // Sunday anchors stay in the week that started the Monday before; weeks cross years.
    expect(periodRange('week', '2026-12-20').from).toBe('2026-12-14');
    expect(periodRange('week', '2027-01-01').from).toBe('2026-12-28');
    expect(previousAnchor('week', '2026-12-17')).toBe('2026-12-10');
  });

  it('TEST-19: month is 5 buckets, W5 partial or empty', () => {
    const dec = periodRange('month', '2026-12-05');
    expect(dec.buckets.map((b) => [b.label, b.from, b.to])).toEqual([
      ['W1', '2026-12-01', '2026-12-07'],
      ['W2', '2026-12-08', '2026-12-14'],
      ['W3', '2026-12-15', '2026-12-21'],
      ['W4', '2026-12-22', '2026-12-28'],
      ['W5', '2026-12-29', '2026-12-31'],
    ]);
    const feb = periodRange('month', '2027-02-10'); // 28 days
    expect(feb.to).toBe('2027-02-28');
    expect(feb.buckets).toHaveLength(5);
    expect(feb.buckets[4]).toMatchObject({ label: 'W5', from: null, to: null });
    expect(periodRange('month', '2028-02-10').buckets[4]).toMatchObject({
      from: '2028-02-29',
      to: '2028-02-29',
    });
    expect(previousAnchor('month', '2027-01-15')).toBe('2026-12-01');

    const filled = fillBuckets(feb.buckets, [
      { day: '2027-02-28', salesCentavos: 500, orders: 1 },
      { day: '2027-02-01', salesCentavos: 100, orders: 1 },
    ]);
    expect(filled.map((b) => b.salesCentavos)).toEqual([100, 0, 0, 500, 0]);
  });

  it('TEST-20: year is 12 buckets Jan to Dec', () => {
    const r = periodRange('year', '2026-06-30');
    expect(r.buckets.map((b) => b.label)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
    expect(r.buckets[1]).toMatchObject({ key: '2026-02', from: '2026-02-01', to: '2026-02-28' });
    expect(r.buckets[11]).toMatchObject({ key: '2026-12', to: '2026-12-31' });
    expect(previousAnchor('year', '2026-06-30')).toBe('2025-01-01');
  });

  it('computes delta and Manila today', () => {
    expect(deltaPercent(15000, 10000)).toBe(50);
    expect(deltaPercent(0, 10000)).toBe(-100);
    expect(deltaPercent(1000, 3000)).toBe(-66.7);
    expect(deltaPercent(5000, 0)).toBeNull();
    expect(manilaToday(Date.parse('2026-12-14T16:30:00.000Z'))).toBe('2026-12-15');
    expect(manilaToday(Date.parse('2026-12-14T15:59:59.999Z'))).toBe('2026-12-14');
  });
});
