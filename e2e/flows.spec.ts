// FLOW-1 to FLOW-7 (Doc 3 Part A §4) against the temp-DB server in e2e/server.ts.
// Serial: later flows use the item, mapping and order created by earlier ones.
import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 } });

const OWNER = ['admin', 'owner-pass-1'] as const;
const STAFF = ['maria', 'staff-pass-1'] as const;

async function signIn(page: Page, [user, pass]: readonly [string, string]) {
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await page.getByRole('button', { name: 'Sign in' }).click();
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
  await staff.goto('/staff');
  await expect(
    staff.getByRole('heading', { name: "You don't have access to this page." }),
  ).toBeVisible();
  await staff.goto('/nope');
  await expect(staff.getByRole('heading', { name: 'Page not found.' })).toBeVisible();
  await staff.close();
});

test('FLOW-6 restock: add item, invalid quantity, restock, low badge', async ({ page }) => {
  await login(page, OWNER, '/inventory');
  await expect(page.getByText('No items yet. Add the soaps you use.')).toBeVisible();
  await page.getByRole('button', { name: 'Add item' }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Item name').fill('Ariel powder');
  await dialog.getByLabel('Unit (kg, L, pcs)').fill('kg');
  await dialog.getByLabel('Low-stock threshold').fill('2');
  await dialog.getByRole('button', { name: 'Save item' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row', { name: /Ariel powder/ });
  await expect(row).toContainText('Low');

  await page.getByRole('button', { name: 'Restock Ariel powder' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quantity (kg)').fill('0');
  await dialog.getByRole('button', { name: 'Add stock' }).click();
  await expect(dialog.getByText('Enter a quantity more than zero.')).toBeVisible();
  await dialog.getByLabel('Quantity (kg)').fill('5');
  await dialog.getByRole('button', { name: 'Add stock' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('5');
  await expect(row).toContainText('OK');
});

test('FLOW-7 configure service price and soap mapping', async ({ page }) => {
  await login(page, OWNER, '/settings');
  const price = page.getByLabel('Price per load for Drop-off: superwash');
  await price.fill('240');
  await page.getByRole('button', { name: 'Save price for Drop-off: superwash' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByLabel('Price per load for Drop-off: superwash')).toHaveValue('240.00');
  await expect(
    page.getByLabel('Price per load for Self-service: dry', { exact: true }),
  ).toHaveValue('80.00');
  await expect(page.getByLabel('Price for Dryer extension (drop-off)')).toHaveValue('25.00');

  await page.getByRole('tab', { name: 'Soap mapping' }).click();
  const target = page.getByLabel('Service or add-on');
  await target.selectOption({ label: 'Drop-off: standard wash' });
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Choose an item.')).toBeVisible();
  await expect(page.getByText('Quantity must be more than zero.')).toBeVisible();
  await page.getByLabel('Item', { exact: true }).selectOption({ label: 'Ariel powder' });
  await page.getByLabel('Per load (kg)').fill('0.5');
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Soap mapping saved.')).toBeVisible();
  await expect(page.getByText('0.500 unit/load = 2 loads per unit')).toBeVisible();

  // Add-on: each Zonrox sold uses 0.1 (1:10).
  await target.selectOption({ label: 'Zonrox' });
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Item', { exact: true }).selectOption({ label: 'Ariel powder' });
  await page.getByLabel('Per add-on (kg)').fill('0.1');
  await expect(page.getByText('0.100 unit/add-on = 10 add-ons per unit')).toBeVisible();
  await expect(page.getByText('Soap mapping saved.')).toBeHidden(); // first toast gone (4 s)
  await page.getByRole('button', { name: 'Save mapping' }).click();
  await expect(page.getByText('Soap mapping saved.')).toBeVisible();
});

test('FLOW-2 create order: validation, live per-load preview, soap deducted', async ({ page }) => {
  await login(page, OWNER, '/orders');
  await expect(page.getByText('No orders match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'New order' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await expect(drawer.getByLabel('Customer name')).toBeFocused();
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(drawer.getByText('Customer name is required.')).toBeVisible();
  await expect(drawer.getByLabel('Customer name')).toBeFocused();

  await drawer.getByLabel('Customer name').fill('Maria Santos');
  await drawer.getByLabel('Phone (optional)').fill('09171234567');
  await drawer
    .getByLabel('Service', { exact: true })
    .selectOption({ label: 'Drop-off: standard wash · ₱220.00/load' });
  await expect(
    drawer.getByText('Soap is deducted automatically for this service.', { exact: false }),
  ).toBeVisible();
  await drawer.getByLabel('Weight (kg)').fill('250');
  await drawer.getByRole('button', { name: 'Save order' }).click();
  await expect(drawer.getByText('Enter a weight from 0.01 to 200 kg.')).toBeVisible();
  await drawer.getByLabel('Weight (kg)').fill('5');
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

  // 5 kg - 3 loads × 0.5 - 2 Zonrox × 0.1 = 3.3 kg; at 0.5 per load that covers 6 loads.
  await page.goto('/inventory');
  await expect(page.getByRole('row', { name: /Ariel powder/ })).toContainText('3.3 kg · ~6 loads');
});

test('FLOW-2 self-service order with add-ons', async ({ page }) => {
  await login(page, STAFF, '/orders?new=1');
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await drawer.getByLabel('Customer name').fill('Jun Cruz');
  await drawer
    .getByLabel('Service', { exact: true })
    .selectOption({ label: 'Self-service: wash + dry · ₱160.00/load' });
  await drawer.getByLabel('Weight (kg)').fill('7.5');
  await drawer.getByLabel('Liquid detergent · ₱15.00').fill('1');
  await drawer.getByLabel('Fabcon · ₱15.00').fill('1');
  await drawer.getByLabel('Dryer extension (self-service) · ₱25.00').fill('1');
  await expect(drawer.getByTestId('price-preview')).toHaveText(
    '1 × ₱160.00 + 1 × Liquid detergent + 1 × Fabcon + 1 × Dryer extension (self-service) = ₱215.00',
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
  await expect(dialog.getByText('Reason is required.')).toBeVisible();
  await dialog.getByLabel('Amount (₱)').fill('-400');
  await dialog.getByLabel('Reason').fill('Fold not done');
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(
    dialog.getByText('This would make the total lower than the amount already paid.'),
  ).toBeVisible();
  await dialog.getByLabel('Amount (₱)').fill('-50');
  await dialog.getByRole('button', { name: 'Save adjustment' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('balance')).toHaveText('₱140.00');
});

test('FLOW-4 update status forward; claimed hides actions; stale status shows 409', async ({
  page,
  browser,
}) => {
  await login(page, STAFF, '/orders/1');
  await page.getByRole('button', { name: 'Mark Washing' }).click();
  await expect(page.getByText('Marked as Washing.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark Washing' })).toHaveCount(0);

  // Another tab claims it first; this tab's "Mark Ready" is now stale.
  const other = await browser.newPage();
  await login(other, OWNER, '/orders/1');
  await other.getByRole('button', { name: 'Mark Claimed' }).click();
  await expect(other.getByText('Marked as Claimed.')).toBeVisible();
  await other.close();

  await page.getByRole('button', { name: 'Mark Ready' }).click();
  await expect(page.getByText('Cannot change status from claimed to ready.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Mark / })).toHaveCount(0);
  await expect(page.getByTestId('balance')).toHaveText('₱140.00'); // claimed with utang is allowed
});

test('FLOW-1 session expiry keeps the drawer input and returns after login', async ({
  page,
  context,
}) => {
  await login(page, STAFF, '/orders');
  await page.getByRole('button', { name: 'New order' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New order' });
  await drawer.getByLabel('Customer name').fill('Kept Name');
  await drawer.getByLabel('Service', { exact: true }).selectOption({ index: 1 });
  await drawer.getByLabel('Weight (kg)').fill('3');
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

test('Dashboard, reports and staff render with data', async ({ page }) => {
  await login(page, OWNER, '/dashboard');
  await expect(page.getByText('Sales today')).toBeVisible();
  await page.getByRole('tab', { name: 'Month' }).click();
  await page.getByText('Show as table').click();
  await expect(page.getByRole('table', { name: 'Sales by period' })).toBeVisible();

  await page.goto('/reports?tab=utang');
  await expect(page.getByRole('row', { name: /Maria Santos/ })).toContainText('₱140.00');

  await page.goto('/staff');
  await page.getByRole('button', { name: 'Add staff' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add staff' });
  await dialog.getByLabel('Username').fill('jose');
  await dialog.getByLabel('Display name').fill('Jose');
  await dialog.getByRole('button', { name: 'Add staff' }).click();
  await expect(page.getByTestId('temp-password')).toHaveText(/^[A-Za-z0-9]{16}$/);
});
