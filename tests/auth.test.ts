import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD } from './helpers';

let t: Awaited<ReturnType<typeof setupApp>>;
let clock = Date.now();
beforeEach(async () => {
  clock = Date.now();
  t = await setupApp({ now: () => clock });
});
afterEach(() => t.cleanup());

describe('TEST-1 login success and session cookie', () => {
  it('sets an httpOnly SameSite=Lax cookie and stores only the token hash', async () => {
    const res = await t.request('POST', '/auth/login', {
      username: '  ADMIN ',
      password: OWNER_PASSWORD,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.user).toMatchObject({ id: 1, username: 'admin', role: 'owner' });
    expect(body.data.user.permissions['analytics.view']).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/argon2|password/i);

    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^lt_session=[\w-]{43};/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=604800/);
    expect(cookie).not.toMatch(/Secure/);

    const token = cookie.split(';')[0]!.split('=')[1]!;
    const row = t.db.prepare('SELECT id, expires_at FROM sessions').get() as {
      id: string;
      expires_at: string;
    };
    expect(row.id).toMatch(/^[0-9a-f]{64}$/);
    expect(row.id).not.toContain(token);
    const days = (Date.parse(row.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(t.db.prepare('SELECT last_login_at FROM users WHERE id = 1').get()).not.toEqual({
      last_login_at: null,
    });
  });

  it('me returns the user; logout deletes the session', async () => {
    const cookie = await t.login('admin', OWNER_PASSWORD);
    const me = await t.request('GET', '/auth/me', undefined, cookie);
    expect(me.status).toBe(200);
    expect((await me.json()).data.user.username).toBe('admin');

    const out = await t.request('POST', '/auth/logout', undefined, cookie);
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toMatch(/lt_session=;.*Max-Age=0/);
    expect(t.db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 0 });
    expect((await t.request('GET', '/auth/me', undefined, cookie)).status).toBe(401);
  });

  it('rotates the session on a second login from the same browser', async () => {
    const first = await t.login('admin', OWNER_PASSWORD);
    const res = await t.request(
      'POST',
      '/auth/login',
      { username: 'admin', password: OWNER_PASSWORD },
      first,
    );
    expect(res.status).toBe(200);
    expect(t.db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 1 });
    expect((await t.request('GET', '/auth/me', undefined, first)).status).toBe(401);
  });

  it('updates last_seen_at at most once per 5 minutes', async () => {
    const cookie = await t.login('admin', OWNER_PASSWORD);
    const seen = () =>
      (t.db.prepare('SELECT last_seen_at AS s FROM sessions').get() as { s: string }).s;
    const backdate = (min: number) => {
      const iso = new Date(Date.now() - min * 60_000).toISOString();
      t.db.prepare('UPDATE sessions SET last_seen_at = ?').run(iso);
      return iso;
    };
    const recent = backdate(4);
    await t.request('GET', '/auth/me', undefined, cookie);
    expect(seen()).toBe(recent);
    const stale = backdate(6);
    const before = Date.now();
    await t.request('GET', '/auth/me', undefined, cookie);
    expect(Date.parse(seen())).toBeGreaterThanOrEqual(before);
    expect(seen()).not.toBe(stale);
  });

  it('rejects an expired session', async () => {
    const cookie = await t.login('admin', OWNER_PASSWORD);
    t.db.prepare(`UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'`).run();
    expect((await t.request('GET', '/auth/me', undefined, cookie)).status).toBe(401);
    expect(t.db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });
});

describe('TEST-2 wrong password and lockout', () => {
  it('uses the same 401 message for unknown user and wrong password', async () => {
    const a = await t.request('POST', '/auth/login', { username: 'admin', password: 'nope' });
    const b = await t.request('POST', '/auth/login', { username: 'ghost', password: 'nope' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    const [ja, jb] = [await a.json(), await b.json()];
    expect(ja.error).toEqual(jb.error);
    expect(ja.error).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'Username or password is incorrect.',
    });
  });

  it('rejects empty fields with 400', async () => {
    const res = await t.request('POST', '/auth/login', { username: ' ', password: '' });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks the 6th attempt for 60 s after 5 failures in a minute, even with the right password', async () => {
    for (let i = 0; i < 5; i++) {
      clock += 5_000;
      await t.request('POST', '/auth/login', { username: 'admin', password: 'wrong' });
    }
    const blocked = await t.request('POST', '/auth/login', {
      username: 'admin',
      password: OWNER_PASSWORD,
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect((await blocked.json()).error.code).toBe('TOO_MANY_ATTEMPTS');

    clock += 59_000;
    expect(
      (await t.request('POST', '/auth/login', { username: 'admin', password: OWNER_PASSWORD }))
        .status,
    ).toBe(429);
    clock += 1_000;
    expect(
      (await t.request('POST', '/auth/login', { username: 'admin', password: OWNER_PASSWORD }))
        .status,
    ).toBe(200);
  });

  it('does not lock out when failures are spread over more than a minute', async () => {
    for (let i = 0; i < 6; i++) {
      clock += 20_000;
      await t.request('POST', '/auth/login', { username: 'admin', password: 'wrong' });
    }
    expect(
      (await t.request('POST', '/auth/login', { username: 'admin', password: OWNER_PASSWORD }))
        .status,
    ).toBe(200);
  });
});

describe('TEST-3 deactivated user', () => {
  it('kills the existing session and blocks new logins', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const staff = await t.login('maria', STAFF_PASSWORD);
    expect((await t.request('GET', '/auth/me', undefined, staff)).status).toBe(200);

    const res = await t.request('PATCH', '/users/2', { isActive: false }, owner);
    expect(res.status).toBe(200);
    expect((await t.request('GET', '/auth/me', undefined, staff)).status).toBe(401);

    const again = await t.request('POST', '/auth/login', {
      username: 'maria',
      password: STAFF_PASSWORD,
    });
    expect(again.status).toBe(403);
    expect((await again.json()).error.code).toBe('ACCOUNT_DISABLED');
  });

  it('blocks deactivating the last owner', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const res = await t.request('PATCH', '/users/1', { isActive: false }, owner);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('LAST_OWNER');
    expect((await t.request('GET', '/auth/me', undefined, owner)).status).toBe(200);
  });
});

describe('staff removal (soft delete)', () => {
  it('signs out, hides, frees the username, keeps history; owner is protected', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const staff = await t.login('maria', STAFF_PASSWORD);
    const res = await t.request('DELETE', '/users/2', undefined, owner);
    expect(res.status).toBe(200);
    expect((await t.request('GET', '/auth/me', undefined, staff)).status).toBe(401);
    const list = (await (await t.request('GET', '/users', undefined, owner)).json()).data;
    expect(list.map((u: { id: number }) => u.id)).toEqual([1]);
    expect(
      (await t.request('POST', '/auth/login', { username: 'maria', password: STAFF_PASSWORD }))
        .status,
    ).toBe(401);
    expect(t.db.prepare(`SELECT username, is_active AS a FROM users WHERE id = 2`).get()).toEqual({
      username: 'maria#2',
      a: 0,
    });
    // Gone for every other user route; the username can be reused.
    expect((await t.request('DELETE', '/users/2', undefined, owner)).status).toBe(404);
    expect((await t.request('PATCH', '/users/2', { isActive: true }, owner)).status).toBe(404);
    expect(
      (await t.request('POST', '/users', { username: 'maria', displayName: 'Maria' }, owner))
        .status,
    ).toBe(201);

    const own = await t.request('DELETE', '/users/1', undefined, owner);
    expect(own.status).toBe(409);
    expect((await own.json()).error.code).toBe('OWNER_PROTECTED');
  });
});

describe('TEST-4 role and permission enforcement', () => {
  it('rejects staff and anonymous requests on owner routes', async () => {
    const staff = await t.login('maria', STAFF_PASSWORD);
    for (const [method, path, body] of [
      ['GET', '/users', undefined],
      ['POST', '/users', { username: 'joe', displayName: 'Joe' }],
      ['PATCH', '/users/2', { displayName: 'X' }],
      ['POST', '/users/1/reset-password', undefined],
      ['DELETE', '/users/2', undefined],
    ] as const) {
      expect((await t.request(method, path, body, staff)).status, `${method} ${path}`).toBe(403);
      expect((await t.request(method, path, body)).status, `anon ${method} ${path}`).toBe(401);
    }
  });

  it('staff see their default permissions; permission changes apply on the next request', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const staff = await t.login('maria', STAFF_PASSWORD);
    const perms = async () =>
      (await (await t.request('GET', '/auth/me', undefined, staff)).json()).data.user.permissions;
    expect(await perms()).toEqual({
      'orders.create': true,
      'orders.update_status': true,
      'payments.record': true,
      'inventory.view': true,
      'inventory.manage': false,
      'analytics.view': false,
    });
    await t.request('PATCH', '/users/2', { permissions: { 'analytics.view': true } }, owner);
    expect((await perms())['analytics.view']).toBe(true);
    expect((await perms())['orders.create']).toBe(true);
  });
});

describe('owner user management (API-4 to API-7)', () => {
  it('creates staff with a one-time password that works, stored hashed', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const res = await t.request('POST', '/users', { username: 'Joe', displayName: 'Joe' }, owner);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.temporaryPassword).toMatch(/^[A-Za-z2-9]{16}$/);
    expect(data.user).toMatchObject({ username: 'Joe', role: 'staff', isActive: true });
    expect(data.user.permissions['inventory.manage']).toBe(false);

    const stored = t.db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(data.user.id) as {
      password_hash: string;
    };
    expect(stored.password_hash).toMatch(/^\$argon2id\$/);
    expect(stored.password_hash).not.toContain(data.temporaryPassword);
    await expect(t.login('joe', data.temporaryPassword)).resolves.toMatch(/^lt_session=/);

    const list = await (await t.request('GET', '/users', undefined, owner)).json();
    expect(list.data).toHaveLength(3);
    expect(JSON.stringify(list)).not.toMatch(/argon2|password_hash|passwordHash/);

    const audit = t.db.prepare(`SELECT action, entity_id FROM audit_log`).all();
    expect(audit).toEqual([{ action: 'user.created', entity_id: data.user.id }]);
  });

  it('rejects a duplicate username in another case, bad input, and owner role', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const dup = await t.request('POST', '/users', { username: 'MARIA', displayName: 'M' }, owner);
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.code).toBe('USERNAME_TAKEN');
    const bad = [
      { username: 'ab', displayName: 'Too short' },
      { username: 'has space', displayName: 'X' },
      { username: 'boss', displayName: 'Boss', role: 'owner' },
      { username: 'joe', displayName: 'Joe', permissions: { 'orders.delete': true } },
    ];
    for (const body of bad)
      expect((await t.request('POST', '/users', body, owner)).status, JSON.stringify(body)).toBe(
        400,
      );
    expect((await t.request('PATCH', '/users/99', { displayName: 'X' }, owner)).status).toBe(404);
    expect((await t.request('PATCH', '/users/2', {}, owner)).status).toBe(400);
  });

  it('reset-password signs the user out and the new password works', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const staff = await t.login('maria', STAFF_PASSWORD);
    const res = await t.request('POST', '/users/2/reset-password', undefined, owner);
    expect(res.status).toBe(200);
    const { temporaryPassword } = (await res.json()).data;
    expect((await t.request('GET', '/auth/me', undefined, staff)).status).toBe(401);
    await expect(t.login('maria', STAFF_PASSWORD)).rejects.toThrow();
    await expect(t.login('maria', temporaryPassword)).resolves.toMatch(/^lt_session=/);
  });

  it('resetting your own password keeps your current session', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const other = await t.login('admin', OWNER_PASSWORD);
    expect((await t.request('POST', '/users/1/reset-password', undefined, owner)).status).toBe(200);
    expect((await t.request('GET', '/auth/me', undefined, owner)).status).toBe(200);
    expect((await t.request('GET', '/auth/me', undefined, other)).status).toBe(401);
  });
});

describe('owner changes their own password', () => {
  const change = (currentPassword: string, newPassword: string, cookie?: string) =>
    t.request('POST', '/auth/change-password', { currentPassword, newPassword }, cookie);

  it('rejects a wrong current password (400, still signed in) and a short new one', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const wrong = await change('not-it-at-all', 'brand-new-pass', owner);
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.code).toBe('WRONG_PASSWORD');
    expect((await change(OWNER_PASSWORD, 'short12', owner)).status).toBe(400);
    expect((await t.request('GET', '/auth/me', undefined, owner)).status).toBe(200);
    await expect(t.login('admin', OWNER_PASSWORD)).resolves.toMatch(/^lt_session=/);
  });

  it('swaps the password, keeps this session, signs out other devices', async () => {
    const owner = await t.login('admin', OWNER_PASSWORD);
    const other = await t.login('admin', OWNER_PASSWORD);
    expect((await change(OWNER_PASSWORD, 'brand-new-pass', owner)).status).toBe(204);
    expect((await t.request('GET', '/auth/me', undefined, owner)).status).toBe(200);
    expect((await t.request('GET', '/auth/me', undefined, other)).status).toBe(401);
    await expect(t.login('admin', OWNER_PASSWORD)).rejects.toThrow();
    await expect(t.login('admin', 'brand-new-pass')).resolves.toMatch(/^lt_session=/);
  });

  it('is owner only', async () => {
    const staff = await t.login('maria', STAFF_PASSWORD);
    expect((await change(STAFF_PASSWORD, 'brand-new-pass', staff)).status).toBe(403);
    expect((await change(OWNER_PASSWORD, 'brand-new-pass')).status).toBe(401);
  });
});
