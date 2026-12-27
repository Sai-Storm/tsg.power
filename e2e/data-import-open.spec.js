// Opens "Old data files" as Admin and Finance with the database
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

// The stored files and their storage, kept in this test only.
async function withFiles(page, docs = []) {
  const state = { docs, stored: new Map(), removed: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (route, value) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(value) });
  await page.route(/\/rest\/v1\/archived_documents/, route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const row = { id: `d${state.docs.length + 1}`, created_at: '2026-12-27T00:00:00Z', ...[request.postDataJSON()].flat()[0] };
      state.docs.unshift(row);
      return json(route, { id: row.id });
    }
    if (request.method() === 'DELETE') {
      const id = new URL(request.url()).searchParams.get('id').replace('eq.', '');
      state.docs = state.docs.filter(doc => doc.id !== id);
      return json(route, [{ id }]);
    }
    return request.method() === 'OPTIONS' ? route.fallback() : json(route, state.docs);
  });
  await page.route(/\/storage\/v1\/object\//, route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    if (request.method() === 'DELETE') { state.removed.push(...request.postDataJSON().prefixes); return json(route, []); }
    if (request.method() === 'POST') { state.stored.set(decodeURIComponent(new URL(request.url()).pathname.split('/archive/')[1]), true); return json(route, { Key: 'x' }); }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/octet-stream', body: WORKBOOK });
  });
  return state;
}
const WORKBOOK = Buffer.from(await buildXlsx([
  { name: 'Income 2023', columns: [{ header: 'Date', type: 'date' }, { header: 'Customer' }, { header: 'Amount', type: 'number' }], rows: [['2023-02-05', 'ACME', 1250000], ['2023-03-01', 'ရွှေ', 90000]] },
  { name: 'Notes', columns: [{ header: 'Text' }], rows: [['second sheet']] },
]).arrayBuffer());
const stored = (id, name, more = {}) => ({ id, title: name, file_name: name, file_url: `me/${name}`, storage_bucket: 'archive', file_size: 2048, module: 'income', category: 'Excel file', created_at: '2026-12-01T00:00:00Z', ...more });

for (const role of ['Admin', 'Finance']) {
  test(`${role} can open Old data files and both tabs`, async ({ page }) => {
    const errors = await openAs(page, role, '/data-import');
    await expect(page.getByRole('heading', { name: 'Old data files' })).toBeVisible();
    await page.getByRole('tab', { name: 'Opening cash' }).click();
    await expect(page.getByRole('heading', { name: /Opening cash and bank/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Files' }).click();
    // Records of earlier imports can still be taken out.
    await expect(page.getByRole('heading', { name: 'Old records already in the ERP' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeVisible();
    expect(errors, 'no JavaScript errors').toEqual([]);
  });
}

test('Old data files opens from the side menu; the old address leads there too', async ({ page }) => {
  await openAs(page, 'Finance', '/');
  await page.getByRole('button', { name: 'System' }).click();
  await page.getByRole('link', { name: 'Old data files' }).click();
  await expect(page).toHaveURL(/\/data-import$/);
  await page.goto('/historical-records/income');
  await expect(page).toHaveURL(/\/data-import$/);
});

test('store an Excel file, view it, download the same file, delete it', async ({ page }) => {
  const state = await openAs(page, 'Admin', '/').then(() => withFiles(page));
  await page.goto('/data-import');
  await expect(page.getByText('No files stored yet.')).toBeVisible();
  await page.getByLabel('Choose files').setInputFiles([{ name: 'Income 2023 ဝင်ငွေ.xlsx', mimeType: '', buffer: WORKBOOK }, { name: 'virus.exe', mimeType: '', buffer: Buffer.from('x') }]);
  await expect(page.getByText('1 file chosen')).toBeVisible();
  await page.getByLabel('What is in it?').selectOption('Income');
  await page.getByLabel('Year or period (optional)').fill('2023');
  await page.getByRole('button', { name: 'Store file' }).click();
  await expect(page.getByRole('button', { name: /^View Income 2023/ })).toBeVisible();
  expect(state.docs[0]).toMatchObject({ module: 'income', reference: '2023', storage_bucket: 'archive', file_name: 'Income 2023 ဝင်ငွေ.xlsx' });
  expect(state.stored.has(state.docs[0].file_url)).toBe(true);

  await page.getByRole('button', { name: /^View Income 2023/ }).click();
  const view = page.getByRole('dialog', { name: /Income 2023/ });
  await expect(view.getByText('05-Feb-2023')).toBeVisible();
  await expect(view.getByText('1,250,000')).toBeVisible();
  await expect(view.getByText('ရွှေ')).toBeVisible();
  await view.getByRole('tab', { name: 'Notes' }).click();
  await expect(view.getByText('second sheet')).toBeVisible();
  await view.getByRole('button', { name: 'Close' }).click();

  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Download Income 2023/ }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('Income 2023 ဝင်ငွေ.xlsx');
  expect(readFileSync(await download.path()).equals(WORKBOOK), 'the file is not changed').toBe(true);

  const path = state.docs[0].file_url;
  await page.getByRole('button', { name: /^Delete Income 2023/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByText('No files stored yet.')).toBeVisible();
  expect(state.removed, 'the file itself is deleted too').toEqual([path]);
});

test('search and type find files; old .xls has no View; Finance cannot delete', async ({ page }) => {
  await openAs(page, 'Finance', '/');
  await withFiles(page, [stored('1', 'Income 2022.xlsx', { reference: '2022' }), stored('2', 'Staff.xls', { module: 'staff' })]);
  await page.goto('/data-import');
  await expect(page.getByRole('button', { name: 'Download Staff.xls' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View Staff.xls' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  await page.getByPlaceholder('File name, year, note…').fill('2022');
  await expect(page.getByText('Staff.xls')).toHaveCount(0);
  await page.getByPlaceholder('File name, year, note…').fill('');
  await page.getByLabel('Type', { exact: true }).selectOption('Staff');
  await expect(page.getByText('Income 2022.xlsx')).toHaveCount(0);
  await expect(page.getByText('Staff.xls').first()).toBeVisible();
});

test('phone and desktop: nothing wider than the screen', async ({ page }) => {
  await openAs(page, 'Admin', '/');
  await withFiles(page, [stored('1', 'Income and expenses of the whole year 2022 final version.xlsx', { reference: '2022', notes: 'From the old computer' }), stored('2', 'Staff.xls', { module: 'staff' })]);
  for (const [name, width, height] of [['desk', 1280, 900], ['phone', 390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/data-import');
    await expect(page.getByRole('button', { name: /^View Income/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/of-${name}.png`, fullPage: true });
    await page.getByRole('button', { name: /^View Income/ }).click();
    await expect(page.getByRole('dialog').getByText('05-Feb-2023')).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/of-${name}-view.png` });
  }
});
