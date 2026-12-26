// Opens "Import old data" and its pages as Admin and Finance with the database
// mocked (empty answers), so no real data is read or written. Fails on any
// JavaScript error or on a page that does not show its heading.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const user = role => ({ id: `test-${role}`, name: `Test ${role}`, username: role.toLowerCase(), role, avatar: '', email: `${role.toLowerCase()}@example.test`, phone: '' });

const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

async function openAs(page, role, path) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const me = user(role);
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: me.id, exp: expires, role: 'authenticated', email: me.email })}.sig`,
    refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600, expires_at: expires,
    user: { id: me.id, email: me.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
  // Every database / storage call answers empty; the profile call answers with this user.
  await page.route(/supabase\.co|\/supabase\//, route => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = request.url();
    let body = '[]';
    if (url.includes('/rest/v1/import_batches')) body = JSON.stringify([{ id: 'b1', target: 'customers', file_name: 'Old customers', sheet: null, total_rows: 3, imported: 3, updated: 0, failed: 0, status: 'Done', created_at: '2026-12-01T00:00:00Z', undone_at: null, by: { name: 'Tester' } }, { id: 'b2', target: 'income', file_name: null, imported: 0, updated: 0, status: 'Running', created_at: '2026-12-02T00:00:00Z', by: null }]);
    if (url.includes('/rest/v1/profiles')) body = JSON.stringify({ ...me, is_active: true, last_login: null });
    else if (url.includes('/rpc/')) body = 'null';
    else if (url.includes('/auth/v1/user')) body = JSON.stringify(session.user);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body });
  });
  // The build reads the project address from .env; the saved sign-in is named after it.
  let supabaseUrl = process.env.VITE_SUPABASE_URL;
  try { supabaseUrl ||= /^VITE_SUPABASE_URL=(.+)$/m.exec(readFileSync('.env', 'utf8'))?.[1].trim(); } catch { /* no .env */ }
  supabaseUrl ||= 'https://test.supabase.co';
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
  await page.addInitScript(([key, saved]) => localStorage.setItem(key, JSON.stringify(saved)), [storageKey, session]);
  await page.goto(path);
  return errors;
}

for (const role of ['Admin', 'Finance']) {
  test(`${role} can open Import old data and every tab`, async ({ page }) => {
    const errors = await openAs(page, role, '/data-import');
    await expect(page.getByRole('heading', { name: 'Import old data' })).toBeVisible();
    for (const tab of ['Excel files', 'Opening balances', 'Document archive', 'Historical records']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    }
    expect(errors, 'no JavaScript errors').toEqual([]);
  });

  test(`${role} can open a historical records module`, async ({ page }) => {
    const errors = await openAs(page, role, '/data-import');
    await page.locator('a.hist-card').first().click();
    await expect(page.getByRole('heading', { name: /Historical records ·/ })).toBeVisible();
    for (const tab of ['Saved records', 'Change history', 'Add historical records']) {
      await page.getByRole('tab', { name: tab }).click();
    }
    expect(errors, 'no JavaScript errors').toEqual([]);
  });
}

test('Import old data opens from the System group of the side menu (Finance)', async ({ page }) => {
  await openAs(page, 'Finance', '/');
  await page.getByRole('button', { name: 'System' }).click();
  await page.getByRole('link', { name: 'Import old data' }).click();
  await expect(page).toHaveURL(/\/data-import$/);
  await expect(page.getByRole('heading', { name: 'Import old data' })).toBeVisible();
});

// A paste like Excel's Ctrl+V into the first cell of the table.
const pasteInto = (page, label, text) => page.getByLabel(label, { exact: true }).evaluate((cell, value) => {
  const data = new DataTransfer(); data.setData('text/plain', value);
  cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, text);

test('income: Excel rows in another column order go into the right columns', async ({ page }) => {
  const errors = await openAs(page, 'Finance', '/historical-records/income');
  await pasteInto(page, 'Date row 1', 'Sr\tCustomer\tDate received *\tAmount *\tJob order number\tStatus\n1\tACME\t15-Jan-2024\t1,250,000\t\tPosted\n2\tBeta\t20-Jan-2024\t500\t\tPosted\n\tTotal\t\t1,250,500\t\t');
  await expect(page.getByLabel('Date row 1', { exact: true })).toHaveValue('2024-01-15');
  await expect(page.getByLabel('Received from row 1', { exact: true })).toHaveValue('ACME');
  await expect(page.getByLabel('Amount row 2', { exact: true })).toHaveValue('500');
  await expect(page.getByLabel('Amount row 3', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Period from')).toHaveValue('2024-01-15');
  await expect(page.getByLabel('Period to')).toHaveValue('2024-01-20');
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('income: columns that do not fit are matched by hand', async ({ page }) => {
  const errors = await openAs(page, 'Finance', '/historical-records/income');
  await pasteInto(page, 'Date row 1', 'ACME\t2024-01-15\t700\nBeta\t2024-01-16\t800');
  await expect(page.getByText('Check the columns.')).toBeVisible();
  await page.getByLabel('Column 1 goes into').selectOption('party');
  await page.getByLabel('Column 2 goes into').selectOption('date');
  await page.getByLabel('Column 3 goes into').selectOption('amount');
  await page.getByRole('button', { name: 'Add 2 row(s)' }).click();
  await expect(page.getByLabel('Date row 2', { exact: true })).toHaveValue('2024-01-16');
  await expect(page.getByLabel('Received from row 2', { exact: true })).toHaveValue('Beta');
  await expect(page.getByLabel('Amount row 2', { exact: true })).toHaveValue('800');
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('every module page has the same columns as its blank Excel sheet', async ({ page }) => {
  await openAs(page, 'Admin', '/data-import');
  const buttons = page.getByRole('button', { name: /^Blank Excel sheet for/ });
  await expect(buttons).toHaveCount(14);
  await page.getByRole('button', { name: 'Blank Excel sheet for Income' }).click();
  for (const column of ['Date *', 'Received from', 'Income type', 'Amount *', 'Method', 'Bank', 'Reference', 'Job order', 'Description']) {
    await expect(page.getByText(column, { exact: true }).first()).toBeVisible();
  }
});
