import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/server/config';

const base = { DATABASE_PATH: './data/x.db', SESSION_SECRET: 'x'.repeat(32) };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(3000);
    expect(c.COOKIE_SECURE).toBe(false);
    expect(c.TRUST_PROXY).toBe(false);
    expect(c.SHOP_TZ).toBe('Asia/Manila');
  });

  it('reads TRUST_PROXY', () => {
    expect(loadConfig({ ...base, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
  });

  it('names a missing SESSION_SECRET', () => {
    expect(() => loadConfig({ DATABASE_PATH: './x.db' })).toThrow(/SESSION_SECRET/);
  });

  it('treats empty strings as missing', () => {
    expect(() => loadConfig({ ...base, DATABASE_PATH: '' })).toThrow(/DATABASE_PATH/);
  });
});
