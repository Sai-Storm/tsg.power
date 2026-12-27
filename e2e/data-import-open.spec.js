// Opens "Import old data" and its pages as Admin and Finance with the database
// mocked (empty answers), so no real data is read or written. Fails on any
// JavaScript error or on a page that does not show its heading.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { buildXlsx } from '../src/excel.js';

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
  await answer('/rpc/schema_version', '20261231980000');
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
  await page.getByRole('button', { name: 'Create table', exact: true }).click();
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
  await expect(page.getByRole('button', { name: 'Create table', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove column Truck no.' }), 'the columns are remembered').toBeVisible();
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('job orders: a customer links by name, and removing a filled column asks first', async ({ page }) => {
  const errors = await openAs(page, 'Admin', '/data-import');
  await withErp(page);
  await page.getByRole('link', { name: 'Job orders', exact: true }).click();
  await page.getByRole('button', { name: 'Create table', exact: true }).click();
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
  const { startLayout } = await import('../src/lib/oldTable.js');
  const { HISTORY_FIELDS } = await import('../src/lib/historyFields.js');
  const { IMPORT_TARGETS } = await import('../src/lib/importSchemas.js');
  for (const link of links) {
    const { fields } = { ...IMPORT_TARGETS, ...HISTORY_FIELDS }[link.split('/').pop()];
    await page.locator(`a.hist-card[href="${link}"], .hist-modules a[href="${link}"]`).first().click();
    await page.getByRole('button', { name: 'Create table', exact: true }).click();
    await expect(page.locator('.hist-grid tbody tr').first(), link).toBeVisible();
    await expect(page.locator('.hist-grid thead th'), `${link}: every Excel column`).toHaveCount(startLayout(fields).length + 3);
  }
  expect(errors, 'no JavaScript errors').toEqual([]);
});

const workbook = sheets => { const file = buildXlsx(sheets); return { name: 'old-income.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: file }; };
async function choose(page, sheets) {
  const { bytes, ...file } = workbook(sheets);
  const buffer = Buffer.from(bytes instanceof Blob ? await bytes.arrayBuffer() : bytes);
  await page.getByLabel('Excel file').setInputFiles({ ...file, buffer });
}

test('income: the table is made exactly from an Excel file, then saved', async ({ page }) => {
  const errors = await openAs(page, 'Finance', '/data-import');
  const sent = await withErp(page);
  await page.getByRole('link', { name: 'Income', exact: true }).click();
  await choose(page, [
    { name: 'Notes', columns: [{ header: 'About' }], rows: [['x']] },
    { name: 'January', title: 'TSG POWER ENGINEERING', columns: [{ header: 'Received on', type: 'date' }, { header: 'Customer' }, { header: 'Truck no.' }, { header: 'Amount', type: 'number' }, { header: 'Job order' }],
      rows: [['2024-01-15', 'ACME', '7K-1', 1250000, 'TSG-1'], ['2024-01-20', 'Beta', '', 500, '']] }]);
  await cell(page, 'Sheet').selectOption({ label: 'January' });
  await expect(page.getByText('The ERP needs: Date')).toBeVisible();
  await cell(page, 'Received on goes to').selectOption({ label: 'Date *' });
  await cell(page, 'Customer goes to').selectOption({ label: 'Party' });
  await expect(page.getByText('The ERP needs:')).toHaveCount(0);
  await page.getByRole('button', { name: /^Create table with/ }).click();
  await expect(page.locator('.hist-grid thead th')).toHaveText(['#', 'Date*', 'Party', 'Truck no.', 'Amount*', 'Job order', 'Running total', '']);
  await expect(cell(page, 'Date row 1')).toHaveValue('2024-01-15');
  await expect(cell(page, 'Amount row 1')).toHaveValue('1250000');
  await expect(cell(page, 'Job order row 1')).toHaveClass(/hist-linked/);
  await expect(cell(page, 'Period to')).toHaveValue('2024-01-20');
  // A total line comes in as a row and is taken out by hand.
  const lines = await page.locator('.hist-grid tbody tr').count();
  if (lines === 3) await page.getByRole('button', { name: 'Delete row 3' }).click();
  await page.getByRole('button', { name: 'Review the records' }).click();
  await page.getByRole('button', { name: 'Save historical records' }).click();
  await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Save historical records' }).click();
  await expect(page.getByRole('tab', { name: 'Saved records' })).toHaveAttribute('aria-selected', 'true');
  expect(sent.at(-1).p_payload.rows).toEqual([{ date: '2024-01-15', party: 'ACME', amount: 1250000, job: 'TSG-1', description: 'Truck no.: 7K-1' }, { date: '2024-01-20', party: 'Beta', amount: 500 }]);
  await page.getByRole('tab', { name: 'Add historical records' }).click();
  await expect(page.getByRole('button', { name: 'Create table from Excel' }), 'saved rows are not offered again').toBeVisible();
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('a big Excel file is shown in pages, and rows to fix are found', async ({ page }) => {
  const errors = await openAs(page, 'Admin', '/data-import');
  await withErp(page);
  await page.getByRole('link', { name: 'Suppliers', exact: true }).click();
  const rows = Array.from({ length: 1500 }, (_, i) => [i === 1234 ? '' : `Supplier ${i + 1}`, '0' + (9000000 + i), `old ${i}`]);
  await choose(page, [{ name: 'S', columns: [{ header: 'Supplier name' }, { header: 'Phone' }, { header: 'Old code' }], rows }]);
  await page.getByRole('button', { name: 'Create table with 1,500 row(s)' }).click();
  await expect(page.getByText('Rows 1–100 of 1,500').first()).toBeVisible();
  await expect(cell(page, 'Phone row 1')).toHaveValue('09000000');
  await page.getByRole('button', { name: 'Next row to fix (1)' }).click();
  await expect(cell(page, 'Supplier name row 1235')).toBeFocused();
  const started = Date.now();
  await cell(page, 'Supplier name row 1235').pressSequentially('Fixed name');
  console.log('ms per key, 1500 rows:', Math.round((Date.now() - started) / 10));
  await expect(page.getByRole('button', { name: /Next row to fix/ })).toHaveCount(0);
  expect(errors, 'no JavaScript errors').toEqual([]);
});

test('a file that is not a workbook gives a clear message', async ({ page }) => {
  await openAs(page, 'Admin', '/historical-records/income');
  await page.getByLabel('Excel file').setInputFiles({ name: 'x.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a workbook at all, only words') });
  await expect(page.getByText(/not a valid .xlsx workbook/)).toBeVisible();
});

test('phone: a long table is still visible after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAs(page, 'Admin', '/historical-records/income');
  await cell(page, 'Number of rows').fill('100');
  await page.getByRole('button', { name: 'Create table', exact: true }).click();
  await cell(page, 'Party row 50').fill('ACME');
  await page.reload();
  await cell(page, 'Party row 50').scrollIntoViewIfNeeded();
  await expect(cell(page, 'Party row 50')).toHaveValue('ACME');
  await expect.poll(() => page.locator('#hist-step-3').evaluate(panel => getComputedStyle(panel).opacity)).toBe('1');
});

test("the ERP's own Invoice Excel becomes the same table; the paid invoice is skipped", async ({ page }) => {
  const errors = await openAs(page, 'Finance', '/historical-records/receivables');
  await withErp(page);
  await page.reload();
  const { listColumns } = await import('../src/lib/exportColumns.js');
  const list = [
    { number: 'INV-1', job_order: 'TSG-1', customer: 'ACME', date: '2024-01-05', due_date: '2024-01-19', invoice_amount: 1000, received: 400, outstanding: 600, payment_terms: '14 days', status: 'Partially paid', po_number: 'PO-7', attention: 'Ko Aung' },
    { number: 'INV-2', customer: 'ACME', date: '2024-01-06', invoice_amount: 500, received: 500, outstanding: 0, status: 'Paid' }];
  const columns = listColumns('invoices', list);
  await choose(page, [{ name: 'Invoices', title: 'TSG Power Engineering · Invoices', subtitle: 'Exported', columns: columns.map(({ header, type }) => ({ header, type })), rows: list.map(row => columns.map(column => column.value(row) ?? '')) }]);
  await page.getByRole('button', { name: 'Create table with 2 row(s)' }).click();
  await expect(page.locator('.hist-grid thead th')).toHaveText(['#', ...['Customer', 'Invoice date'].reduce((heads, name) => heads.map(head => (head === name ? `${name}*` : head)), columns.map(column => column.header)), 'Check', '']);
  await expect(cell(page, 'PO number row 1')).toHaveValue('PO-7');
  await expect(page.locator('.hist-grid tbody tr').first()).toContainText('Ready');
  await expect(page.locator('.hist-grid tbody tr').nth(1)).toContainText('Skip');
  await expect(page.getByText('Fully paid: enter the money under Income')).toBeVisible();
  expect(errors, 'no JavaScript errors').toEqual([]);
});
