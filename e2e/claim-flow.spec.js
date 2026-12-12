// The expense claim workflow through the real screens:
//   staff opens a claim, records an expense with a receipt and submits ->
//   admin approves -> admin (or finance) pays and closes it.
// Runs only when the test accounts are set (see e2e/README.md). It creates real
// records, so point it at a TEST Supabase project.
import { expect, test } from '@playwright/test';

const env = name => process.env[name] || '';
const accounts = {
  staff: { email: env('E2E_STAFF_EMAIL'), password: env('E2E_STAFF_PASSWORD') },
  admin: { email: env('E2E_ADMIN_EMAIL'), password: env('E2E_ADMIN_PASSWORD') },
  finance: { email: env('E2E_FINANCE_EMAIL'), password: env('E2E_FINANCE_PASSWORD') },
};
// Finance work is done by Admin unless a separate finance account is given.
if (!accounts.finance.email) accounts.finance = accounts.admin;
const ready = Object.values(accounts).every(a => a.email && a.password);
const purpose = `E2E claim ${Date.now()}`;
const AMOUNT = '2500';
// 1x1 PNG used as the receipt photo.
const RECEIPT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.describe.configure({ mode: 'serial' });
test.skip(!ready, 'Set E2E_STAFF_* and E2E_ADMIN_* (E2E_FINANCE_* optional) to run the claim workflow.');

async function signIn(browser, who) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('Email').fill(accounts[who].email);
  await page.getByLabel('Password', { exact: true }).fill(accounts[who].password);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeHidden();
  return { page, close: () => context.close() };
}

async function rowAction(page, path, action) {
  await page.goto(path);
  await page.getByPlaceholder(/^Search/).fill(purpose);
  const row = page.locator('tr', { hasText: purpose }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

const confirmAsk = (page, label) => page.getByRole('button', { name: label, exact: true }).last().click();

test('staff opens a claim, records an expense with a receipt and submits', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'staff');
  await page.goto('/my-claims');
  await page.getByRole('button', { name: 'Claim expenses' }).click();
  const modal = page.locator('.modal');
  await modal.locator('label', { hasText: 'What is this claim for?' }).locator('textarea').fill(purpose);
  await modal.getByRole('button', { name: 'Claim expenses you paid' }).click();
  await expect(page.getByText(/Claim CLM-\d{4}-\d+ opened/)).toBeVisible();

  // The claim window opens straight away.
  const win = page.locator('.advx-modal');
  await win.getByLabel('What was it for?').fill('E2E taxi to site');
  await win.getByLabel('Amount (MMK)').fill(AMOUNT);
  await win.locator('input[type=file][multiple]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: RECEIPT });
  await win.getByRole('button', { name: 'Save draft' }).click();
  await expect(win.getByText('E2E taxi to site')).toBeVisible();
  await win.getByRole('button', { name: /Submit to manager/ }).click();
  await confirmAsk(page, 'Submit');
  await expect(win.getByText(/manager is reviewing/i)).toBeVisible();
  await close();
});

test('the claim shows in My expense claims with the claimed amount', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'staff');
  await page.goto('/my-claims');
  await page.getByPlaceholder(/^Search/).fill(purpose);
  const row = page.locator('tr', { hasText: purpose }).first();
  await expect(row).toContainText('2,500');
  await expect(row).toContainText(/Under Review/i);
  await close();
});

test('admin approves the claim', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await rowAction(page, '/staff-claims', 'Review settlement');
  await page.locator('.advx-modal').getByRole('button', { name: 'Approve settlement' }).click();
  await confirmAsk(page, 'Approve');
  await expect(page.getByText('Settlement approved.')).toBeVisible();
  await close();
});

test('the approved claim shows the amount to pay', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/staff-claims');
  await page.getByPlaceholder(/^Search/).fill(purpose);
  await expect(page.locator('tr', { hasText: purpose }).first()).toContainText('2,500');
  await close();
});

test('the claim is paid and closed', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'finance');
  await rowAction(page, '/staff-claims', 'Reconcile & close');
  await page.locator('.advx-modal').getByRole('button', { name: 'Close claim' }).last().click();
  await confirmAsk(page, 'Close claim');
  await expect(page.getByText('Claim paid and closed.')).toBeVisible();
  await close();
});
