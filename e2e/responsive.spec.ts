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

test('contract price on New order, then void and delete the order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginOwner(page);
  await page.goto('/settings?tab=contracts');
  await page.getByRole('button', { name: 'Add contract' }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/^Self-service/)).toHaveCount(0); // drop-off only
  await dialog.getByRole('button', { name: 'Save contract' }).click();
  await expect(dialog.getByText('Enter at least one contract price.')).toBeVisible();
  await dialog.getByLabel('Customer name').fill('Acme Office');
  await dialog.getByLabel('Drop-off: standard wash (₱ per load)').fill('190');
  await dialog.getByRole('button', { name: 'Save contract' }).click();
  await expect(page.getByRole('list', { name: 'Contracts' })).toContainText('₱190.00');
  await page.getByRole('button', { name: 'Edit contract Acme Office' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Drop-off: standard wash (₱ per load)').fill('180');
  await dialog.getByRole('button', { name: 'Save contract' }).click();
  await expect(page.getByRole('list', { name: 'Contracts' })).toContainText('₱180.00');
  await page.screenshot({ path: 'test-results/screens/contracts-1440.png' });

  await page.goto('/orders?new=1');
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await drawer.getByLabel('Customer name').fill('acme office');
  await expect(drawer.getByText(/^Contract customer/)).toBeVisible();
  const service = drawer.getByRole('combobox', { name: 'Service', exact: true });
  await service.click();
  await page.getByRole('option', { name: 'Self-service: wash + dry · ₱160.00/load' }).click();
  await expect(drawer.getByTestId('price-preview')).toHaveText('1 × ₱160.00 = ₱160.00');
  await service.click();
  await page.getByRole('option', { name: 'Drop-off: standard wash · ₱180.00/load' }).click();
  await expect(drawer.getByTestId('price-preview')).toHaveText('1 × ₱180.00 = ₱180.00');
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(page.getByTestId('balance')).toHaveText('₱180.00');
  const url = page.url();
  const no = (await page.getByRole('heading', { level: 1 }).textContent())!;

  await page.getByRole('button', { name: 'Add payment' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Amount (₱)').fill('100');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByTestId('balance')).toHaveText('₱80.00');
  await page.screenshot({ path: 'test-results/screens/order-actions-1440.png' });
  await page.getByRole('button', { name: 'Void', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Void order' }).click();
  await expect(page.getByTestId('balance')).toHaveText('₱0.00');
  await expect(page.getByText('Voided', { exact: true }).first()).toBeVisible();
  for (const name of ['Add payment', 'Adjust price', 'Edit order', 'Void'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/screens/order-voided-1440.png' });

  await page.goto('/reports');
  await expect(page.getByRole('row', { name: /Owner — ₱0\.00/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/reports-owner-1440.png' });
  await page.goto('/orders?payment=voided');
  const row = page.getByRole('row', { name: new RegExp(no) });
  await expect(row).toContainText('Voided');

  // Delete from the table: cancel keeps it. Then delete from the detail header.
  await page.getByRole('button', { name: `Delete order ${no}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeVisible();
  await page.goto(url);
  const del = page.getByRole('button', { name: 'Delete', exact: true });
  const [h, b] = [
    await page.getByRole('heading', { level: 1 }).boundingBox(),
    await del.boundingBox(),
  ];
  expect(b!.x).toBeGreaterThan(h!.x + 600); // upper right, same line as the order number
  expect(Math.abs(b!.y - h!.y)).toBeLessThan(20);
  await del.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete order' }).click();
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByText('Order deleted.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Maria Santos/ })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(no) })).toHaveCount(0);

  // And straight from the table.
  await page.getByRole('button', { name: 'Delete order #00002' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete order' }).click();
  await expect(page.getByRole('row', { name: /#00002/ })).toHaveCount(0);

  await page.goto('/settings?tab=contracts');
  await page.getByRole('button', { name: 'Remove contract Acme Office' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove contract' }).click();
  await expect(page.getByText('No contracts yet.')).toBeVisible();
});
