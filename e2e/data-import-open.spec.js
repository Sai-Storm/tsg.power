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
    for (const tab of ['Opening balances', 'Document archive', 'Historical records']) {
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

// Answers for the lists that old records link to, and the saves the page sends.
async function withErp(page) {
  const sent = [];
  const json = value => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(value) });
  const answer = (part, value) => page.route(url => url.href.includes(part), route => (route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill(json(value))));
  await answer('/rest/v1/jobs', [{ number: 'TSG-1' }]);
  await answer('/rest/v1/customers', [{ id: 'c1', name: 'ACME' }]);
  await answer('/rpc/schema_version', '20261231960000');
  await page.route(/rpc\/save_historical_records/, route => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    const body = route.request().postDataJSON(); sent.push(body);
    return route.fulfill(json({ ok: true, issues: [], saved: body.p_payload.rows.length }));
  });
  return sent;
}
const cell = (page, label) => page.getByLabel(label, { exact: true });

test('income: make a table, fill it by hand, link, review and save', async ({ page }) => {
  const errors = await openAs(page, 'Finance', '/data-import');
  const sent = await withErp(page);
  await page.getByRole('link', { name: 'Income', exact: true }).click();
  await expect(page.getByText(/paste|blank excel/i)).toHaveCount(0);
  await cell(page, 'Number of rows').fill('4');
  for (const column of ['Reference', 'Category', 'Payment method', 'Bank', 'Bank / slip ref.', 'Description']) await page.getByRole('button', { name: `Remove column ${column}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove column Amount' }), 'a needed column stays').toHaveCount(0);
  await page.getByRole('button', { name: 'Move Amount earlier' }).click();
  await cell(page, 'Name of your own column').fill('Truck no.');
  await cell(page, 'Name of your own column').press('Enter');
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page.locator('.hist-grid tbody tr')).toHaveCount(4);
  await expect(page.locator('.hist-grid thead th')).toHaveText(['#', 'Date*', 'Job order', 'Amount*', 'Party', 'Truck no.', 'Running total', '']);

  await cell(page, 'Period from').fill('2024-01-01'); await cell(page, 'Period to').fill('2024-01-31');
  await cell(page, 'Date row 1').fill('2024-01-15'); await cell(page, 'Job order row 1').fill('tsg-1'); await cell(page, 'Amount row 1').fill('1,250,000');
  await cell(page, 'Truck no. row 1').fill('7K-1');
  await expect(cell(page, 'Job order row 1')).toHaveClass(/hist-linked/);
  await cell(page, 'Amount row 1').press('Enter');
  await expect(cell(page, 'Amount row 2')).toBeFocused();
  await cell(page, 'Amount row 2').fill('500'); await cell(page, 'Date row 2').fill('2024-01-20'); await cell(page, 'Job order row 2').fill('TSG-9');
  await expect(cell(page, 'Job order row 2')).toHaveClass(/hist-missing/);
  await cell(page, 'Job order row 2').fill('');

  // A reload keeps the table and what is typed; changing columns keeps the rest.
  await page.reload();
  await expect(cell(page, 'Amount row 1')).toHaveValue('1,250,000');
  await expect(cell(page, 'Period from')).toHaveValue('2024-01-01');
  await page.getByRole('button', { name: 'Change columns' }).click();
  await page.getByRole('button', { name: 'Add column Bank', exact: true }).click();
  await page.getByRole('button', { name: 'Remove column Party', exact: true }).click();
  await page.getByRole('button', { name: 'Use these columns' }).click();
  await expect(cell(page, 'Amount row 2')).toHaveValue('500');
  await page.getByRole('button', { name: 'Add row', exact: true }).click();
  await expect(page.locator('.hist-grid tbody tr')).toHaveCount(5);

  await page.getByRole('button', { name: 'Review the records' }).click();
  await expect(page.getByText('All 2 row(s) are ready to save.')).toBeVisible();
  await page.getByRole('button', { name: 'Save historical records' }).click();
  await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Save historical records' }).click();
  await expect(page.getByRole('tab', { name: 'Saved records' })).toHaveAttribute('aria-selected', 'true');
  expect(sent.at(-1).p_check_only).toBe(false);
  expect(sent.at(-1).p_payload.rows).toEqual([{ date: '2024-01-15', job: 'tsg-1', amount: 1250000, description: 'Truck no.: 7K-1' }, { date: '2024-01-20', amount: 500 }]);
  // The saved rows are not offered a second time.
  await page.getByRole('tab', { name: 'Add historical records' }).click();
  await expect(page.getByRole('button', { name: 'Create table' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove column Truck no.' }), 'the columns are remembered').toBeVisible();
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('job orders: a customer links by name, and removing a filled column asks first', async ({ page }) => {
  const errors = await openAs(page, 'Admin', '/data-import');
  await withErp(page);
  await page.getByRole('link', { name: 'Job orders', exact: true }).click();
  await page.getByRole('button', { name: 'Create table' }).click();
  await cell(page, 'Job date row 1').fill('2024-01-15'); await cell(page, 'Customer row 1').fill('Nobody'); await cell(page, 'Job title row 1').fill('Overhaul');
  await expect(cell(page, 'Customer row 1')).toHaveClass(/hist-missing/);
  await expect(page.locator('.hist-grid tbody tr').first()).toContainText('Fix');
  await cell(page, 'Customer row 1').fill('acme');
  await expect(cell(page, 'Customer row 1')).toHaveClass(/hist-linked/);
  await expect(page.locator('.hist-grid tbody tr').first()).toContainText('Ready');
  await cell(page, 'Site location row 1').fill('Yangon');
  await page.getByRole('button', { name: 'Change columns' }).click();
  await page.getByRole('button', { name: 'Remove column Site location' }).click();
  await page.getByRole('button', { name: 'Use these columns' }).click();
  await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(cell(page, 'Site location row 1')).toHaveCount(0);
  await expect(cell(page, 'Customer row 1')).toHaveValue('acme');
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('every module can make its table', async ({ page }) => {
  const errors = await openAs(page, 'Admin', '/data-import');
  const links = await page.locator('a.hist-card').evaluateAll(cards => cards.map(card => card.getAttribute('href')));
  expect(links).toHaveLength(14);
  for (const link of links) {
    await page.locator(`a.hist-card[href="${link}"], .hist-modules a[href="${link}"]`).first().click();
    await page.getByRole('button', { name: 'Create table' }).click();
    await expect(page.locator('.hist-grid tbody tr').first(), link).toBeVisible();
  }
  expect(errors, 'no JavaScript errors').toEqual([]);
});
