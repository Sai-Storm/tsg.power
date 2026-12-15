// New features through the real screens:
//   settings tabs (company & lists / numbering & rules / banks, no duplicates),
//   adding a bank, the cash board Excel downloads (master data + advance sheets
//   inside "Excel · month" and "Excel · year"), recording leave and overtime as
//   admin and seeing them on the team schedule, removing them again, the
//   short name field when creating an account, and the staff read-only views.
// Runs only when the test accounts are set (see e2e/README.md). It creates real
// records, so point it at a TEST Supabase project.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const env = name => process.env[name] || '';
const accounts = {
  admin: { email: env('E2E_ADMIN_EMAIL'), password: env('E2E_ADMIN_PASSWORD') },
  staff: { email: env('E2E_STAFF_EMAIL'), password: env('E2E_STAFF_PASSWORD') },
};
const ready = accounts.admin.email && accounts.admin.password;
const stamp = Date.now();
const reason = `E2E leave ${stamp}`;
const otReason = `E2E overtime ${stamp}`;
const bank = `E2E Bank ${stamp}`;
const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const today = iso(new Date());

test.describe.configure({ mode: 'serial' });
test.skip(!ready, 'Set E2E_ADMIN_* (E2E_STAFF_* optional) to run the HR, settings and Excel tests.');

async function signIn(browser, who) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('Email').fill(accounts[who].email);
  await page.getByLabel('Password').fill(accounts[who].password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
  return { page, close: () => context.close() };
}

// The .xlsx is a store-only ZIP, so the workbook XML is readable in the raw bytes.
async function sheetNamesOf(download) {
  const raw = (await readFile(await download.path())).toString('utf8');
  return [...raw.matchAll(/<sheet name="([^"]*)"/g)].map(m => m[1].replaceAll('&amp;', '&'));
}

test('settings has one place for each thing', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/settings');
  const tabs = page.getByRole('tablist', { name: 'Settings sections' });
  await expect(tabs.getByRole('tab')).toHaveText(['Company & lists', 'Numbering & rules', 'Banks']);
  await tabs.getByRole('tab', { name: 'Numbering & rules' }).click();
  await expect(page.getByRole('heading', { name: 'Document numbering' })).toBeVisible();
  await expect(page.getByText(/-NP-[A-Z][a-z]{2}-001/).first()).toBeVisible();
  await expect(page.getByLabel('Default payment period (days after invoice date)')).toHaveValue(/\d+/);
  // the old page redirects here
  await page.goto('/company-setup');
  await expect(page).toHaveURL(/\/settings$/);
  await close();
});

test('admin adds a bank once; a duplicate is refused', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/settings');
  await page.getByRole('tab', { name: 'Banks' }).click();
  await page.getByPlaceholder(/^Bank name/).fill(bank);
  await page.getByRole('button', { name: 'Add bank' }).click();
  await expect(page.getByText(`${bank} added.`)).toBeVisible();
  await expect(page.locator('tr', { hasText: bank })).toBeVisible();
  await page.getByPlaceholder(/^Bank name/).fill(bank.toUpperCase());
  await page.getByRole('button', { name: 'Add bank' }).click();
  await expect(page.getByText('That bank is already in the list.')).toBeVisible();
  await page.locator('tr', { hasText: bank }).getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.locator('tr', { hasText: bank }).getByRole('button', { name: 'Reactivate' })).toBeVisible();
  await close();
});

test('cash board Excel month and year include master data and advance sheets', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/cash-board');
  const monthButton = page.getByRole('button', { name: 'Excel · month' });
  await expect(monthButton).toBeEnabled();
  const [monthFile] = await Promise.all([page.waitForEvent('download'), monthButton.click()]);
  expect(monthFile.suggestedFilename()).toMatch(/^TSG-income-expense-\d{4}-\d{2}\.xlsx$/);
  expect(await sheetNamesOf(monthFile)).toEqual(['Summary', 'Income', 'Expense', 'Cash book', 'By job order', 'Master data', 'By type', 'By method & bank', 'Advance sheet', 'Receivables']);
  const yearButton = page.getByRole('button', { name: /^Excel · \d{4}$/ });
  const [yearFile] = await Promise.all([page.waitForEvent('download'), yearButton.click()]);
  expect(await sheetNamesOf(yearFile)).toEqual(['Summary', 'Income', 'Expense', 'Cash book', 'By job order', 'Master data', 'By type', 'By method & bank', 'Advance summary', 'Advances by staff', 'Advance sheet', 'Receivables']);
  // no separate export panel any more
  await expect(page.getByText(/Master data & advance/i)).toHaveCount(0);
  await close();
});

test('admin records leave; it shows on the team schedule', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/leave-overtime');
  await page.getByRole('tab', { name: 'Leave' }).click();
  await page.getByRole('button', { name: 'Record leave' }).click();
  const staff = page.locator('label', { hasText: 'Staff member' }).locator('select');
  await staff.selectOption({ index: 1 });
  const staffName = (await staff.locator('option:checked').textContent()).replace(/\s*\(.*\)$/, '');
  await page.locator('label', { hasText: 'Leave type' }).locator('select').selectOption({ index: 1 });
  await page.locator('label', { hasText: 'Start date' }).locator('input').fill(today);
  await page.locator('label', { hasText: 'End date' }).locator('input').fill(today);
  await page.locator('label', { hasText: 'Reason' }).locator('input').fill(reason);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/LV-[A-Z0-9]+-[A-Z][a-z]{2}-\d{3} recorded and shown on the team schedule\./)).toBeVisible();
  const row = page.locator('tr', { hasText: reason });
  await expect(row).toBeVisible();
  await expect(page.locator('th', { hasText: /^Status$/ })).toHaveCount(0);
  // the same day again is refused
  await page.getByRole('button', { name: 'Record leave' }).click();
  await page.locator('label', { hasText: 'Staff member' }).locator('select').selectOption({ label: await staff.locator('option:checked').textContent() });
  await page.locator('label', { hasText: 'Leave type' }).locator('select').selectOption({ index: 1 });
  await page.locator('label', { hasText: 'Start date' }).locator('input').fill(today);
  await page.locator('label', { hasText: 'End date' }).locator('input').fill(today);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/already/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.goto('/schedule');
  await expect(page.locator('.ts-legend')).toContainText('On leave');
  await expect(page.getByText(staffName).first()).toBeVisible();
  await expect(page.locator('.away, .leave').first()).toBeVisible();
  await close();
});

test('admin records overtime and removes it with a reason', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/leave-overtime');
  await page.getByRole('tab', { name: 'Overtime' }).click();
  await page.getByRole('button', { name: 'Record overtime' }).click();
  await page.locator('label', { hasText: 'Staff member' }).locator('select').selectOption({ index: 1 });
  await page.locator('label', { hasText: 'OT date' }).locator('input').fill(today);
  await page.locator('label', { hasText: 'Start time' }).locator('input').fill('18:00');
  await page.locator('label', { hasText: 'End time' }).locator('input').fill('21:30');
  await expect(page.getByText('Total 3.5 hour(s).')).toBeVisible();
  await page.locator('label', { hasText: 'Reason' }).locator('input').fill(otReason);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/OT-[A-Z0-9]+-[A-Z][a-z]{2}-\d{3} recorded\./)).toBeVisible();
  const row = page.locator('tr', { hasText: otReason });
  await expect(row).toContainText('3.5');

  await row.getByRole('button', { name: 'Remove' }).click();
  const ask = page.getByRole('alertdialog');
  await ask.locator('input, textarea').fill('Entered by mistake');
  await ask.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText(/OT-.* removed\./)).toBeVisible();
  await expect(page.locator('tr', { hasText: otReason })).toHaveCount(0);
  await page.getByLabel('Show removed').check();
  await expect(page.locator('tr', { hasText: otReason })).toContainText('Removed: Entered by mistake');
  await close();
});

test('bonus tab previews OT and attendance bonus', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/leave-overtime');
  await page.getByRole('tab', { name: 'Bonus' }).click();
  await expect(page.getByRole('button', { name: /Add to salary/ })).toBeVisible();
  await expect(page.locator('th', { hasText: 'OT bonus' })).toBeVisible();
  await close();
});

test('creating an account asks for a unique short name', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/accounts');
  await page.getByRole('button', { name: /^(New|Add|Create)/ }).first().click();
  const modal = page.locator('.modal');
  await modal.locator('label', { hasText: 'Full name' }).locator('input').fill('Ngwe Phyo Test');
  const short = modal.locator('label', { hasText: 'Short name' }).locator('input');
  await expect(short).toHaveValue('NPT', { timeout: 5000 });
  await short.fill('np-1');
  await expect(short).toHaveValue('NP1');
  await expect(modal.getByText(/TSG-NP1-[A-Z][a-z]{2}-001/)).toBeVisible();
  await page.keyboard.press('Escape');
  await close();
});

test('staff see their own leave read-only and their salary', async ({ browser }) => {
  test.skip(!accounts.staff.email, 'Set E2E_STAFF_* to check the staff views.');
  const { page, close } = await signIn(browser, 'staff');
  await page.goto('/leave-overtime');
  await expect(page.getByRole('button', { name: 'Record leave' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Bonus' })).toHaveCount(0);
  await page.goto('/my-salary');
  await expect(page.getByRole('heading', { name: 'My salary' })).toBeVisible();
  await expect(page.getByText(/Read only/)).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('tablist', { name: 'Settings sections' })).toHaveCount(0);
  await close();
});
