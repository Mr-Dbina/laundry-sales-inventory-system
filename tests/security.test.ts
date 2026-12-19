// Phase 7: SEC-5 to SEC-12 hardening checks (TRD Section 4).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { THEME_SCRIPT_HASH } from '../src/server/middleware/security';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD } from './helpers';

type T = Awaited<ReturnType<typeof setupApp>>;
let t: T;
afterEach(() => t?.cleanup());

const HOST = 'localhost:3000';
const raw = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  t.app.request(`/api/v1${path}`, init);

describe('SEC-6 security headers, CSP, CORS', () => {
  it('sends CSP default-src self with the theme script hash and standard headers', async () => {
    t = await setupApp();
    const res = await raw('/health');
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(`script-src 'self' ${THEME_SCRIPT_HASH}`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('theme script hash matches the inline script in index.html', () => {
    const html = readFileSync('src/web/index.html', 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts).toHaveLength(1);
    const hash = createHash('sha256').update(scripts[0]!).digest('base64');
    expect(THEME_SCRIPT_HASH).toBe(`'sha256-${hash}'`);
  });

  it('never sends CORS allow headers, even for a foreign Origin or preflight', async () => {
    t = await setupApp();
    const get = await raw('/health', { headers: { Origin: 'https://evil.example', Host: HOST } });
    expect(get.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await raw('/orders', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
    expect(pre.headers.get('access-control-allow-credentials')).toBeNull();
  });
});

describe('SEC-7 CSRF', () => {
  const settingsPatch = (cookie: string, headers: Record<string, string>) =>
    raw('/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, Host: HOST, ...headers },
      body: JSON.stringify({ 'shop.name': 'Hacked' }),
    });

  it('rejects writes with a foreign or null Origin, allows same-origin and no Origin', async () => {
    t = await setupApp();
    const owner = await t.login('admin', OWNER_PASSWORD);
    for (const origin of ['https://evil.example', 'http://localhost:3001', 'null', 'garbage']) {
      const res = await settingsPatch(owner, { Origin: origin });
      expect(res.status, origin).toBe(403);
      expect((await res.json()).error.code).toBe('FORBIDDEN_ORIGIN');
    }
    expect(
      (await (await t.request('GET', '/settings', undefined, owner)).json()).data,
    ).toMatchObject({ 'shop.name': expect.not.stringMatching('Hacked') });
    expect((await settingsPatch(owner, { Origin: `http://${HOST}` })).status).toBe(200);
    expect((await settingsPatch(owner, { Origin: `https://${HOST}` })).status).toBe(200);
    expect((await settingsPatch(owner, {})).status).toBe(200); // curl / scripts
  });

  it('blocks cross-site login (login CSRF) but not cross-site reads', async () => {
    t = await setupApp();
    const res = await raw('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Host: HOST },
      body: JSON.stringify({ username: 'admin', password: OWNER_PASSWORD }),
    });
    expect(res.status).toBe(403);
    expect(res.headers.get('set-cookie')).toBeNull();
    const get = await raw('/health', { headers: { Origin: 'https://evil.example', Host: HOST } });
    expect(get.status).toBe(200);
  });

  it('rejects non-JSON bodies (form-style text/plain) with 400', async () => {
    t = await setupApp();
    const owner = await t.login('admin', OWNER_PASSWORD);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', '']) {
      const res = await raw('/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': type, Cookie: owner },
        body: JSON.stringify({ 'shop.name': 'X' }),
      });
      expect(res.status, type).toBe(400);
    }
  });
});

describe('TRD 3.2 write rate limit: 60 per minute per user', () => {
  it('returns 429 with Retry-After on the 61st write; reads, other users, and later writes pass', async () => {
    let now = 1_000_000;
    t = await setupApp({ now: () => now });
    const owner = await t.login('admin', OWNER_PASSWORD);
    const staff = await t.login('maria', STAFF_PASSWORD);
    const patch = () => t.request('PATCH', '/settings', { 'shop.address': 'A' }, owner);
    for (let i = 0; i < 60; i++) expect((await patch()).status).toBe(200);
    const blocked = await patch();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect((await blocked.json()).error.code).toBe('RATE_LIMITED');
    expect((await t.request('GET', '/settings', undefined, owner)).status).toBe(200);
    const staffWrite = await t.request(
      'POST',
      '/orders',
      { customerName: 'Ana', serviceId: 13, weightG: 3000 },
      staff,
    );
    expect(staffWrite.status).not.toBe(429);
    now += 60_000;
    expect((await patch()).status).toBe(200);
  });
});

describe('SEC-8 access control', () => {
  const OWNER_ONLY: [string, string, unknown?][] = [
    ['GET', '/users'],
    ['POST', '/users', { username: 'eve', displayName: 'Eve' }],
    ['PATCH', '/users/1', { isActive: false }],
    ['POST', '/users/1/reset-password'],
    ['GET', '/settings'],
    ['PATCH', '/settings', { 'shop.name': 'X' }],
    ['POST', '/services', { name: 'X', pricePerLoadCentavos: 100 }],
    ['PATCH', '/services/13', { pricePerLoadCentavos: 1 }],
    ['PUT', '/services/13/consumables', { items: [] }],
    ['PUT', '/addons/1/consumables', { items: [] }],
    ['PATCH', '/orders/1', { weightG: 1000 }],
    ['POST', '/orders/1/adjustments', { amountCentavos: -100, reason: 'x' }],
  ];

  it('staff calling owner endpoints directly (curl-like, no Origin) get 403; anonymous get 401', async () => {
    t = await setupApp();
    const staff = await t.login('maria', STAFF_PASSWORD);
    for (const [method, path, body] of OWNER_ONLY) {
      expect((await t.request(method, path, body, staff)).status, `${method} ${path}`).toBe(403);
      expect((await t.request(method, path, body)).status, `anon ${method} ${path}`).toBe(401);
    }
  });

  it('every non-public API route rejects anonymous requests', async () => {
    t = await setupApp();
    const routes: [string, string][] = [
      ['GET', '/auth/me'],
      ['POST', '/auth/logout'],
      ['GET', '/orders'],
      ['GET', '/orders/1'],
      ['POST', '/orders'],
      ['PATCH', '/orders/1/status'],
      ['POST', '/orders/1/payments'],
      ['GET', '/services'],
      ['GET', '/inventory-items'],
      ['POST', '/inventory-items'],
      ['PATCH', '/inventory-items/1'],
      ['POST', '/inventory-items/1/restock'],
      ['POST', '/inventory-items/1/adjust'],
      ['GET', '/analytics/summary'],
      ['GET', '/analytics/series'],
      ['GET', '/reports/utang'],
      ['GET', '/reports/export/orders.csv'],
      ['GET', '/reports/export/payments.csv'],
    ];
    for (const [method, path] of routes)
      expect(
        (await t.request(method, path, method === 'GET' ? undefined : {})).status,
        `${method} ${path}`,
      ).toBe(401);
  });

  it('guessed or malformed IDs give 404 / 400, not data or 500', async () => {
    t = await setupApp();
    const owner = await t.login('admin', OWNER_PASSWORD);
    expect((await t.request('GET', '/orders/999999', undefined, owner)).status).toBe(404);
    expect((await t.request('PATCH', '/users/999999', { isActive: false }, owner)).status).toBe(
      404,
    );
    for (const id of ['abc', '-1', '0', '1.5', '1;DROP TABLE orders'])
      expect(
        (await t.request('GET', `/orders/${encodeURIComponent(id)}`, undefined, owner)).status,
        id,
      ).toBe(400);
  });
});

describe('malformed and oversized bodies', () => {
  it('malformed JSON is 400; a body over 64 KB is 413', async () => {
    t = await setupApp();
    const owner = await t.login('admin', OWNER_PASSWORD);
    const send = (body: string) =>
      raw('/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: owner },
        body,
      });
    const bad = await send('{"shop.name": ');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe('VALIDATION_ERROR');
    const big = await send(JSON.stringify({ 'shop.address': 'x'.repeat(70_000) }));
    expect(big.status).toBe(413);
    expect((await big.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('SEC-2 / SEC-11 sessions and login', () => {
  it('tampered or random session cookies are rejected', async () => {
    t = await setupApp();
    const cookie = await t.login('admin', OWNER_PASSWORD);
    const [name, token] = cookie.split('=') as [string, string];
    const flipped = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    for (const c of [
      `${name}=${flipped}`,
      `${name}=`,
      `${name}=${'a'.repeat(43)}`,
      `${name}=' OR 1=1 --`,
    ])
      expect((await t.request('GET', '/auth/me', undefined, c)).status, c).toBe(401);
    expect((await t.request('GET', '/auth/me', undefined, cookie)).status).toBe(200);
  });

  it('username case and whitespace tricks map to the same account', async () => {
    t = await setupApp();
    for (const u of ['ADMIN', ' Admin ', 'aDmIn']) await t.login(u, OWNER_PASSWORD);
    const owner = await t.login('admin', OWNER_PASSWORD);
    const dup = await t.request('POST', '/users', { username: 'MARIA', displayName: 'X' }, owner);
    expect(dup.status).toBe(409);
    const wrong = await t.request('POST', '/auth/login', { username: 'ADMIN', password: 'nope' });
    const unknown = await t.request('POST', '/auth/login', { username: 'ADM1N', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error).toEqual((await unknown.json()).error);
  });
});

describe('SEC-9 sensitive data', () => {
  it('responses never contain password hashes or session ids; logs never contain passwords or tokens', async () => {
    const lines: string[] = [];
    t = await setupApp({
      log: (level, action, fields) => lines.push(JSON.stringify({ level, action, fields })),
    });
    const owner = await t.login('admin', OWNER_PASSWORD);
    await t.request('POST', '/auth/login', { username: 'admin', password: 'wrong-secret-pw' });
    const sessionHash = (t.db.prepare('SELECT id FROM sessions').get() as { id: string }).id;
    const bodies = [
      await (await t.request('GET', '/auth/me', undefined, owner)).text(),
      await (await t.request('GET', '/users', undefined, owner)).text(),
    ];
    const created = await (
      await t.request('POST', '/users', { username: 'joy', displayName: 'Joy' }, owner)
    ).text();
    for (const text of [...bodies, created]) {
      expect(text).not.toMatch(/password_?hash|\$argon2/i);
      expect(text).not.toContain(sessionHash);
    }
    const logs = lines.join('\n');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [OWNER_PASSWORD, 'wrong-secret-pw', owner.split('=')[1]!, sessionHash])
      expect(logs).not.toContain(secret);
  });
});
