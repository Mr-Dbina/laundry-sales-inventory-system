// Doc 3 Part B §9–10: widths 360–1440 in dark and light; no horizontal page scroll; theme set
// before paint; 44 px touch targets and labelled fields on mobile. Runs after flows.spec.ts
// (same server), so pages have data.
import { expect, test, type Page } from '@playwright/test';

const WIDTHS = [360, 390, 768, 1024, 1440];
const PAGES = [
  '/dashboard',
  '/orders',
  '/orders/1',
  '/inventory',
  '/reports',
  '/settings',
  '/nope',
];

async function loginOwner(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill('owner-pass-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

for (const theme of ['dark', 'light'] as const) {
  test(`all pages fit 360–1440 px in ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript((t) => localStorage.setItem('lt-theme', t), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginOwner(page);
    // Phase 8: zero console errors (includes SEC-6 CSP violations) and no uncaught page errors.
    // Attached after sign-in: the login page's session probe (GET /auth/me) returns 401 by design.
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        expect(await page.locator('html').getAttribute('data-theme'), `${path} theme`).toBe(theme);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${path} @ ${width}px horizontal overflow`).toBeLessThanOrEqual(0);
        if (width === 360 || width === 1440)
          await page.screenshot({
            path: `test-results/screens/${theme}-${width}${path.replace(/\//g, '_')}.png`,
            fullPage: true,
          });
      }
    }
    expect(errors).toEqual([]);
  });
}

test('theme is set before first paint (no flash)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('lt-theme', 'light');
    // Record the attribute as soon as <body> starts, before React mounts.
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive')
        (window as unknown as { firstTheme: string | null }).firstTheme =
          document.documentElement.getAttribute('data-theme');
    });
  });
  await page.goto('/login');
  expect(await page.evaluate(() => (window as unknown as { firstTheme: string }).firstTheme)).toBe(
    'light',
  );
});

test('mobile: touch targets ≥ 44 px, every field labelled, drawer nav works', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginOwner(page);
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ['/orders', '/orders/1', '/inventory', '/settings', '/orders?new=1']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const problems = await page.evaluate(() => {
      const out: string[] = [];
      const els = document.querySelectorAll<HTMLElement>(
        'button, input:not([type=radio]):not([type=checkbox]), select, textarea, [role=combobox]',
      );
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue; // hidden
        if (r.height < 44)
          out.push(
            `${el.tagName} "${el.textContent || el.getAttribute('aria-label') || ''}" ${r.height}px`,
          );
        if (el.matches('input, select, textarea')) {
          const f = el as HTMLInputElement;
          if (!f.labels?.length && !f.getAttribute('aria-label'))
            out.push(`unlabelled ${el.tagName}`);
        }
      }
      return out;
    });
    expect(problems, path).toEqual([]);
  }
  await page.goto('/orders');
  const tabs = page.getByRole('navigation', { name: 'Tabs' });
  await expect(tabs.getByRole('link')).toHaveCount(5);
  for (const link of await tabs.getByRole('link').all())
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const action = (await page.getByRole('button', { name: 'New order' }).boundingBox())!;
  expect(action.y + action.height).toBeLessThanOrEqual((await tabs.boundingBox())!.y);
  const color = (name: string) =>
    tabs.getByRole('link', { name }).evaluate((el) => getComputedStyle(el).color);
  expect(await color('Orders'), 'open tab is highlighted').not.toBe(await color('Reports'));
  await tabs.getByRole('link', { name: 'Reports' }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await page.goto('/orders');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('complementary', { name: 'Menu' });
  await menu.getByRole('link', { name: 'Inventory' }).click();
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('mobile: staff see only the tabs they may open', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/login');
  await page.getByLabel('Username').fill('maria');
  await page.getByLabel('Password', { exact: true }).fill('staff-pass-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const tabs = page.getByRole('navigation', { name: 'Tabs' });
  await expect(tabs.getByRole('link', { name: 'Orders' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(tabs.getByRole('link', { name: 'Reports' })).toHaveCount(0);
});

test('installable: manifest and its icons load', async ({ page, request }) => {
  await page.goto('/login');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const res = await request.get(href!);
  expect(res.ok()).toBe(true);
  const manifest = (await res.json()) as { display: string; icons: { src: string }[] };
  expect(manifest.display).toBe('standalone');
  for (const { src } of [...manifest.icons, { src: '/icon-180.png' }])
    expect((await request.get(src)).headers()['content-type'], src).toBe('image/png');
});
