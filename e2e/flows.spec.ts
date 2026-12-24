// FLOW-1 to FLOW-7 (Doc 3 Part A §4) against the temp-DB server in e2e/server.ts.
// Serial: later flows use the item, mapping and order created by earlier ones.
import { expect, test, type Locator, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 } });

const OWNER = ['admin', 'owner-pass-1'] as const;
const STAFF = ['maria', 'staff-pass-1'] as const;

async function signIn(page: Page, [user, pass]: readonly [string, string]) {
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Custom <Select />: open the combobox, click the option. */
async function pick(scope: Page | Locator, label: string, option: string | RegExp) {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  const page = 'page' in scope ? scope.page() : scope;
  await page.getByRole('option', { name: option }).click();
}

async function login(page: Page, creds: readonly [string, string], path = '/login') {
  await page.goto(path);
  await signIn(page, creds);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('FLOW-1 login: error, deep link return, role landing, 403, 404', async ({ page, browser }) => {
  await page.goto('/orders');
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, ['admin', 'wrong-password']);
  await expect(page.getByRole('alert')).toHaveText('Username or password is incorrect.');
  await expect(page.getByLabel('Username')).toHaveValue('admin');
  await page.getByLabel('Password', { exact: true }).fill(OWNER[1]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/orders$/); // back to the deep link
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText('No sales yet. Create the first order.')).toBeVisible();

  const staff = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(staff, STAFF);
  await expect(staff).toHaveURL(/\/orders$/);
  await expect(staff.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
    'Orders',
    'Inventory',
  ]);
  await staff.goto('/settings');
  await expect(
    staff.getByRole('heading', { name: "You don't have access to this page." }),
  ).toBeVisible();
  await staff.goto('/nope');
  await expect(staff.getByRole('heading', { name: 'Page not found.' })).toBeVisible();
  await staff.close();
});

test('sign-in animation: logo flies from the login card to the sidebar', async ({ page }) => {
  await page.goto('/login');
  const from = (await page.locator('.app-logo').boundingBox())!;
  await signIn(page, OWNER);
  // The browser's own keyframes for the logo hold its start position and size.
  const start = await page.waitForFunction(() => {
    const fly = document
      .getAnimations()
      .find(
        (a) => (a.effect as KeyframeEffect).pseudoElement === '::view-transition-group(app-logo)',
      );
    return fly && (fly.effect as KeyframeEffect).getKeyframes()[0]!.transform;
  });
  expect(await start.jsonValue()).toBe(
    `matrix(1, 0, 0, 1, ${Math.round(from.x)}, ${Math.round(from.y)})`,
  );
  await expect(page.locator('html')).not.toHaveClass(/entering/);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Orders' })
    .click();
  await expect(page).toHaveURL(/\/orders$/);
});

test('sign-in works with reduced motion (no animation)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page, OWNER);
  await expect(page.locator('html')).not.toHaveClass(/entering/);
});

test('FLOW-6 stock: add item, invalid quantity, add and deduct in Edit, low badge', async ({
  page,
}) => {
  await login(page, OWNER, '/inventory');
  await expect(page.getByText('No items yet. Add the soaps you use.')).toBeVisible();
  await page.getByRole('button', { name: 'Add item' }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Item name').fill('Ariel powder');
  await expect(dialog.getByText('Unit', { exact: true })).toHaveCount(0);
  await dialog.getByLabel('Low-stock threshold').fill('');
  await dialog.getByLabel('Low-stock threshold').pressSequentially('2.5x');
  await expect(dialog.getByLabel('Low-stock threshold')).toHaveValue('25'); // digits only
  await dialog.getByLabel('Low-stock threshold').fill('2');
  await dialog.getByRole('button', { name: 'Save item' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row', { name: /Ariel powder/ });
  await expect(row).toContainText('Low');

  // Only Edit and Delete are left on a row; Edit also moves stock.
  await expect(row.getByRole('button')).toHaveCount(2);
  const save = page.getByRole('dialog').getByRole('button', { name: 'Save item' });
  const quantity = page.getByRole('dialog').getByLabel('Quantity (pcs)');
  const edit = () => page.getByRole('button', { name: 'Edit Ariel powder' }).click();
  await edit();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Unit', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('Add', { exact: true })).toBeChecked();
  await quantity.fill('0');
  await save.click();
  await expect(
    dialog.getByText('Enter a quantity more than zero, or leave it blank.'),
  ).toBeVisible();
  await quantity.fill('');
  await quantity.pressSequentially('-5a');
  await expect(quantity).toHaveValue('5'); // numbers only, positive
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('5 pcs');
  await expect(row).toContainText('OK');

  await edit();
  await dialog.getByLabel('Deduct').check();
  await quantity.fill('6');
  await save.click();
  await expect(dialog.getByText('Only 5 pcs in stock.')).toBeVisible();
  await quantity.fill('1');
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('4 pcs');

  // Blank quantity: the threshold changes, the stock does not.
  await edit();
  await dialog.getByLabel('Low-stock threshold').fill('4');
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('4 pcs');
  await expect(row).toContainText('Low');
  await edit();
  await dialog.getByLabel('Low-stock threshold').fill('2');
  await quantity.fill('1');
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('5 pcs');
});

test('FLOW-7 configure service price and soap mapping', async ({ page }) => {
  await login(page, OWNER, '/settings');
  const price = page.getByLabel('Price per load for Drop-off: superwash');
  await price.fill('');
  await price.pressSequentially('a2-3e5.5x09');
  await expect(price).toHaveValue('235.50'); // digits and one point, 2 decimals
  await price.fill('240');
  await page.getByRole('button', { name: 'Save price for Drop-off: superwash' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByLabel('Price per load for Drop-off: superwash')).toHaveValue('240.00');
  await expect(
    page.getByLabel('Price per load for Self-service: dry', { exact: true }),
  ).toHaveValue('80.00');
  await expect(page.getByLabel('Price for Dryer extension', { exact: true })).toHaveValue('25.00');
  await expect(page.getByLabel('Price for Wash extension', { exact: true })).toHaveValue('25.00');

  await expect(page.getByText('Wash, dry, fold + soap')).toHaveCount(0); // old examples hidden
  await expect(page.getByRole('switch')).toHaveCount(0); // no Active switch on services
  await expect(page.getByRole('tab')).toHaveText([
    'Services',
    'Contracts',
    'Soap mapping',
    'Backup',
    'Account',
  ]);

  await page.getByRole('tab', { name: 'Soap mapping' }).click();
  await pick(page, 'Service or add-on', 'Drop-off: standard wash');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Loads per unit').fill('');
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Choose an item.')).toBeVisible();
  await expect(page.getByText('Enter a whole number from 1 to 1000.')).toBeVisible();
  await pick(page, 'Item', 'Ariel powder');
  await page.getByLabel('Loads per pcs').pressSequentially('2.x');
  await expect(page.getByLabel('Loads per pcs')).toHaveValue('2'); // digits only
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Soap mapping saved.')).toBeVisible();
  await expect(page.getByText('0.500 pcs each')).toBeVisible();

  // Add-on: each Zonrox sold uses 0.1 pcs (10 per pcs).
  await pick(page, 'Service or add-on', 'Zonrox');
  await page.getByRole('button', { name: 'Add item' }).click();
  await pick(page, 'Item', 'Ariel powder');
  await page.getByLabel('Add-ons per pcs').fill('10');
  await expect(page.getByText('0.100 pcs each')).toBeVisible();
  await expect(page.getByText('Soap mapping saved.')).toBeHidden(); // first toast gone (4 s)
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Soap mapping saved.')).toBeVisible();
});

test('FLOW-2 create order: validation, live per-load preview, soap deducted', async ({ page }) => {
  await login(page, OWNER, '/orders');
  await expect(page.getByText('No orders match these filters.')).toBeVisible();
  await expect(page.getByLabel('From')).toHaveCount(0); // no date range on Orders
  await page.getByRole('button', { name: 'New order' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await expect(drawer.getByLabel('Note (optional)')).toHaveCount(0);
  await expect(drawer.getByLabel('Customer name')).toBeFocused();
  await drawer.getByRole('combobox', { name: 'Service', exact: true }).click();
  await expect(page.getByRole('option')).toHaveCount(7); // all shop services, none clipped
  await page.keyboard.press('Escape');
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(drawer.getByText('Customer name is required.')).toBeVisible();
  await expect(drawer.getByLabel('Customer name')).toBeFocused();

  await drawer.getByLabel('Customer name').fill('Maria Santos');
  await drawer.getByLabel('Phone (optional)').fill('09171234567');
  await pick(drawer, 'Service', 'Drop-off: standard wash · ₱220.00/load');
  await expect(
    drawer.getByText('Soap is deducted automatically for this service.', { exact: false }),
  ).toBeVisible();
  await expect(drawer.getByLabel('Weight (kg)')).toHaveCount(0);
  // Drop-off already includes liquid detergent and fabcon.
  await expect(drawer.getByLabel('Liquid detergent · ₱15.00')).toHaveCount(0);
  await expect(drawer.getByLabel('Fabcon · ₱15.00')).toHaveCount(0);
  await expect(drawer.getByLabel('Wash extension · ₱25.00')).toBeVisible();
  await drawer.getByLabel('Loads', { exact: true }).fill('0');
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(drawer.getByText('Enter loads from 1 to 50.')).toBeVisible();
  await drawer.getByLabel('Loads', { exact: true }).fill('3');
  await drawer.getByLabel('Zonrox · ₱15.00').fill('2');
  await expect(drawer.getByTestId('price-preview')).toHaveText(
    '3 × ₱220.00 + 2 × Zonrox = ₱690.00',
  );
  await drawer.getByRole('button', { name: 'Save order' }).click();

  await expect(page).toHaveURL(/\/orders\/1$/);
  await expect(page.getByRole('heading', { name: '#00001' })).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveText('₱690.00');
  await expect(page.getByText('2 × ₱15.00')).toBeVisible();

  // 5 pcs - 3 loads × 0.5 - 2 Zonrox × 0.1 = 3.3 pcs; at 0.5 per load that is ~7 (6.6) loads.
  await page.goto('/inventory');
  await expect(page.getByRole('row', { name: /Ariel powder/ })).toContainText('3.3 pcs · ~7 loads');
});

test('FLOW-2 self-service order with add-ons', async ({ page }) => {
  await login(page, STAFF, '/orders?new=1');
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await drawer.getByLabel('Customer name').fill('Jun Cruz');
  await pick(drawer, 'Service', 'Self-service: wash + dry · ₱160.00/load');
  await drawer.getByLabel('Liquid detergent · ₱15.00').fill('1');
  // Switching to drop-off hides and clears it, so it is not billed.
  await pick(drawer, 'Service', 'Drop-off: standard wash · ₱220.00/load');
  await expect(drawer.getByLabel('Liquid detergent · ₱15.00')).toHaveCount(0);
  await pick(drawer, 'Service', 'Self-service: wash + dry · ₱160.00/load');
  await expect(drawer.getByLabel('Liquid detergent · ₱15.00')).toHaveValue('');
  await drawer.getByLabel('Liquid detergent · ₱15.00').fill('1');
  await drawer.getByLabel('Fabcon · ₱15.00').fill('1');
  await drawer.getByLabel('Dryer extension · ₱25.00').fill('1');
  await expect(drawer.getByTestId('price-preview')).toHaveText(
    '1 × ₱160.00 + 1 × Liquid detergent + 1 × Fabcon + 1 × Dryer extension = ₱215.00',
  );
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(page).toHaveURL(/\/orders\/2$/);
  await expect(page.getByTestId('balance')).toHaveText('₱215.00');
});

test('FLOW-3 record payment: overpayment blocked, partial saved', async ({ page }) => {
  await login(page, STAFF, '/orders/1');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add payment' });
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('690.00');
  await dialog.getByLabel('Amount (₱)').fill('900');
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(
    dialog.getByText('Amount is more than the remaining balance of ₱690.00.'),
  ).toBeVisible();
  await dialog.getByLabel('Amount (₱)').fill('500');
  await dialog.getByLabel('GCash').check();
  await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Payment recorded.')).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveText('₱190.00');
  await expect(page.getByText('Partial').first()).toBeVisible();
  // Staff cannot adjust or edit.
  await expect(page.getByRole('button', { name: 'Adjust price' })).toHaveCount(0);
});

test('FLOW-5 owner adjustment: below-paid blocked, discount saved, edit locked', async ({
  page,
}) => {
  await login(page, OWNER, '/orders/1');
  await expect(page.getByRole('button', { name: 'Edit order' })).toBeDisabled();
  await page.getByRole('button', { name: 'Adjust price' }).click();
  const dialog = page.getByRole('dialog', { name: 'Adjust price' });
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(dialog.getByText('Enter an amount more than zero.')).toBeVisible();
  await expect(dialog.getByLabel('Deduct')).toBeChecked();
  await dialog.getByLabel('Amount (₱)').pressSequentially('-400');
  await expect(dialog.getByLabel('Amount (₱)')).toHaveValue('400'); // no minus sign
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(
    dialog.getByText('This would make the total lower than the amount already paid.'),
  ).toBeVisible();
  await dialog.getByLabel('Reason (optional)').fill('Fold not done');
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(
    dialog.getByText('This would make the total lower than the amount already paid.'),
  ).toBeVisible();
  await dialog.getByLabel('Amount (₱)').fill('50');
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('balance')).toHaveText('₱140.00');
});

test('FLOW-4 claim an order; claimed hides actions; stale status shows 409', async ({
  page,
  browser,
}) => {
  await login(page, STAFF, '/orders/1');
  await expect(page.getByRole('list', { name: 'Order status' }).getByRole('listitem')).toHaveText([
    /Received/,
    /Claimed/,
  ]);
  await expect(page.getByRole('button', { name: /^Mark / })).toHaveText(['Mark Claimed']);
  await expect(page.getByText('History')).toHaveCount(0);

  // Another tab claims it first; this tab's button is now stale.
  const other = await browser.newPage();
  await login(other, OWNER, '/orders/1');
  await other.getByRole('button', { name: 'Mark Claimed' }).click();
  await expect(other.getByText('Marked as Claimed.')).toBeVisible();
  await other.close();

  await page.getByRole('button', { name: 'Mark Claimed' }).click();
  await expect(page.getByText('This order is already claimed.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Mark / })).toHaveCount(0);
  await expect(page.getByTestId('balance')).toHaveText('₱140.00'); // claimed with utang is allowed
});

test('FLOW-1 session expiry keeps the drawer input and returns after login', async ({
  page,
  context,
}) => {
  await login(page, STAFF, '/orders');
  await expect(page.getByTestId('signed-in-as')).toHaveText('staff:Maria');
  await page.getByRole('button', { name: 'New order' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await drawer.getByLabel('Customer name').fill('Kept Name');
  // Keyboard: open, first option, Enter.
  await drawer.getByRole('combobox', { name: 'Service', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(drawer.getByRole('combobox', { name: 'Service', exact: true })).toContainText('₱');
  await context.clearCookies();
  await drawer.getByRole('button', { name: 'Save order' }).click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Session expired. Please sign in again.').first()).toBeVisible();
  await signIn(page, STAFF);
  await expect(page).toHaveURL(/\/orders\?new=1$/);
  await expect(
    page.getByRole('dialog', { name: 'New order' }).getByLabel('Customer name'),
  ).toHaveValue('Kept Name');
});

test('Dashboard and reports render with data', async ({ page }) => {
  await login(page, OWNER, '/dashboard');
  await expect(page.getByText('Sales today')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New order' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Month' }).click();
  await page.getByText('Show as table').click();
  await expect(page.getByRole('table', { name: 'Sales by period' })).toBeVisible();

  // Two services ordered once each today.
  const category = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Sales by Category' }) });
  await expect(category.getByRole('listitem')).toHaveText([/50%/, /50%/, /% of orders/]);
  await pick(page, 'Category date range', 'Today');
  await expect(category.getByRole('listitem')).toHaveCount(3);
  await expect(category.getByText('₱855.00')).toBeAttached();
  await expect(page.locator('.kpi').filter({ hasText: 'Customers today' })).toContainText('2');

  // Order 1 is partly paid, so it is listed as unpaid with its balance.
  const card = (name: string) =>
    page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const pay = card('Customer Payments');
  await expect(pay.getByRole('tab', { name: 'Unpaid' })).toHaveAttribute('aria-selected', 'true');
  await expect(pay.getByRole('link', { name: /#00001/ })).toContainText('₱140.00 • Partial');
  await pay.getByRole('tab', { name: 'Paid', exact: true }).click();
  await expect(pay.getByText('No paid orders.')).toBeVisible();
  await pay.getByRole('tab', { name: 'Unpaid' }).click();
  await pay.getByRole('link', { name: 'View all unpaid customers (2)' }).click();
  await expect(page.getByRole('row', { name: /Maria Santos/ })).toContainText('₱140.00');

  // Order 1 was claimed, order 2 was not.
  await page.goto('/dashboard');
  const recent = card('Recent orders');
  await expect(recent.getByRole('link', { name: /#0000/ })).toHaveText([/#00002.*Unclaimed/]);
  await recent.getByRole('tab', { name: 'Claimed', exact: true }).click();
  await expect(recent.getByRole('link', { name: /#0000/ })).toHaveText([/#00001.*Claimed/]);
  await recent.getByRole('link', { name: 'View all claimed (1)' }).click();
  await expect(page).toHaveURL(/\/orders\?status=claimed$/);
  await expect(page.getByRole('row', { name: /#00001/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /#00002/ })).toHaveCount(0);

  await page.goto('/reports');
  await pick(page, 'Date range', 'This year');
  await expect(page).toHaveURL(/from=\d{4}-01-01/);
  // Custom date picker: Escape closes; arrow + Enter picks; Clear falls back to This month.
  const fromBtn = page.getByRole('button', { name: /^From / });
  const cal = page.getByRole('dialog', { name: 'From: choose date' });
  await fromBtn.click();
  await expect(cal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cal).toHaveCount(0);
  await expect(fromBtn).toBeFocused();
  await fromBtn.click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/from=\d{4}-01-02/);
  await expect(fromBtn).toContainText('Jan 2,');
  await fromBtn.click();
  await cal.getByRole('button', { name: 'Clear' }).click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(page.getByRole('combobox', { name: 'Date range' })).toContainText('This month');
  await page.getByRole('tab', { name: 'Not paid' }).click();
  await expect(page.getByRole('row', { name: /Maria Santos/ })).toContainText('₱140.00');
  await expect(page.getByRole('columnheader', { name: 'Age' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'General' }).click();
  await expect(page.getByRole('columnheader')).toHaveText([
    'Name',
    'Date',
    'Service',
    'Payment Method',
    'Total Service Payment',
  ]);
  await expect(page.getByRole('row', { name: /Maria Santos/ })).toContainText('Cash');
  await page.screenshot({ path: 'test-results/screens/reports-general.png' });
  for (const [tab, file] of [
    ['General', 'general'],
    ['Not paid', 'not-paid'],
    ['Payments by method', 'payments'],
    ['Sales by service', 'orders'],
  ]) {
    await page.getByRole('tab', { name: tab }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export file' }).click();
    const d = await download;
    expect(d.suggestedFilename()).toMatch(new RegExp(`^${file}-.*\\.pdf$`));
    await d.saveAs(`test-results/exports/${file}.pdf`);
  }

  // Staff management is gone, also for the owner.
  await expect(page.getByRole('link', { name: 'Staff' })).toHaveCount(0);
  await page.goto('/staff');
  await expect(page.getByRole('heading', { name: 'Page not found.' })).toBeVisible();
});

test('Sidebar theme toggle and inventory delete', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lt-theme', 'dark'));
  await login(page, OWNER, '/inventory');
  await expect(page.getByRole('button', { name: /Collapse sidebar/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Dark mode/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: /^Light mode/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Footer order, top to bottom: mode toggle, Sign out, signed-in user.
  const who = page.getByTestId('signed-in-as');
  await expect(who).toHaveText('owner');
  const top = async (l: Locator) => (await l.boundingBox())!.y;
  const mode = await top(page.getByRole('button', { name: /^Dark mode/ }));
  const out = await top(page.getByRole('button', { name: 'Sign out' }));
  expect(mode).toBeLessThan(out);
  expect(out).toBeLessThan(await top(who));

  await expect(page.getByLabel('Show archived')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete Ariel powder' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete item?' });
  await expect(dialog.getByText('Ariel powder')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.screenshot({ path: 'test-results/screens/delete-item.png' });
  await dialog.getByRole('button', { name: 'Delete item' }).click();
  await expect(page.getByText('Item deleted.')).toBeVisible();
  await expect(page.getByText('No items yet. Add the soaps you use.')).toBeVisible();
});

test('Owner changes their password in Settings', async ({ page }) => {
  const NEW = 'owner-pass-2';
  const change = async (current: string, next: string, repeat = next) => {
    await page.getByLabel('Current password', { exact: true }).fill(current);
    await page.getByLabel('New password', { exact: true }).fill(next);
    await page.getByLabel('Repeat new password', { exact: true }).fill(repeat);
    await page.getByRole('button', { name: 'Change password' }).click();
  };
  await login(page, OWNER, '/settings?tab=account');
  await change(OWNER[1], NEW, 'different-1');
  await expect(page.getByText('The new passwords do not match.')).toBeVisible();
  await change('wrong-password', NEW);
  await expect(page.getByText('Current password is incorrect.')).toBeVisible();
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `test-results/screens/account-${width}.png` });
  }
  await change(OWNER[1], NEW);
  await expect(page.getByText('Password changed.')).toBeVisible();
  await expect(page.getByLabel('Current password', { exact: true })).toHaveValue('');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, [OWNER[0], NEW], '/settings?tab=account');
  await change(NEW, OWNER[1]); // later spec files sign in with the original
  await expect(page.getByText('Password changed.')).toBeVisible();
});
