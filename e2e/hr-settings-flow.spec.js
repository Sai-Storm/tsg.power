// New features through the real screens:
//   settings tabs (company & lists / numbering & rules / banks, no duplicates),
//   adding a bank, the cash board Excel downloads (master data + advance sheets
//   inside "Excel · month" and "Excel · year"), recording leave and overtime as
//   admin and seeing them on the team schedule, removing them again, the
//   short name field when creating an account, editing an existing account,
//   staff registering overtime and the admin confirming it, the admin generating
//   a staff ID card from Staff management (staff can only download it), the advance settlement date options, and the staff views.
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
  const [monthFile] = await Promise.all([page.waitForEvent('download'), monthButton.click().then(() => page.getByRole('button', { name: 'Download', exact: true }).click())]);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  expect(monthFile.suggestedFilename()).toMatch(/^TSG-income-expense-\d{4}-\d{2}\.xlsx$/);
  expect(await sheetNamesOf(monthFile)).toEqual(['Summary', 'Income', 'Expense', 'Cash book', 'By job order', 'Master data', 'By type', 'Advance sheet', 'Receivables']);
  // payment method is a column, not its own sheet
  expect((await readFile(await monthFile.path())).toString('utf8')).toContain('Payment method');
  const yearButton = page.getByRole('button', { name: /^Excel · \d{4}$/ });
  const [yearFile] = await Promise.all([page.waitForEvent('download'), yearButton.click().then(() => page.getByRole('button', { name: 'Download', exact: true }).click())]);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await sheetNamesOf(yearFile)).toEqual(['Summary', 'Income', 'Expense', 'Cash book', 'By job order', 'Master data', 'By type', 'Advance summary', 'Advances by staff', 'Advance sheet', 'Receivables']);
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
  await expect(row).toContainText('Confirmed');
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
  await expect(page.locator('tr', { hasText: otReason })).toContainText('Entered by mistake');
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

test('staff register overtime; admin confirms it with a corrected time', async ({ browser }) => {
  test.skip(!accounts.staff.email, 'Set E2E_STAFF_* to check staff overtime.');
  const staffOt = `E2E staff OT ${stamp}`;
  const staffSession = await signIn(browser, 'staff');
  let page = staffSession.page;
  await page.goto('/leave-overtime');
  await page.getByRole('tab', { name: 'Overtime' }).click();
  await page.getByRole('button', { name: 'Register overtime' }).click();
  await page.locator('label', { hasText: 'OT date' }).locator('input').fill(today);
  await page.locator('label', { hasText: 'Start time' }).locator('input').fill('06:00');
  await page.locator('label', { hasText: 'End time' }).locator('input').fill('08:30');
  await page.locator('label', { hasText: 'What was the overtime for?' }).locator('input').fill(staffOt);
  await page.locator('form').getByRole('button', { name: 'Register overtime' }).click();
  await expect(page.getByText(/registered: 2\.5 h, waiting for the admin to confirm/)).toBeVisible();
  await expect(page.locator('tr', { hasText: staffOt })).toContainText('Waiting for confirmation');
  await staffSession.close();

  const adminSession = await signIn(browser, 'admin');
  page = adminSession.page;
  await page.goto('/leave-overtime');
  await page.getByRole('tab', { name: /Overtime/ }).click();
  const row = page.locator('tr', { hasText: staffOt });
  await row.getByRole('button', { name: 'Confirm' }).click();
  await row.getByLabel('End time').fill('08:00');
  await row.getByPlaceholder(/Note to the staff member/).fill('Finished at 8');
  await row.getByRole('button', { name: 'Confirm 2 h' }).click();
  await expect(page.getByText(/confirmed: 2 h counts for the bonus/)).toBeVisible();
  await expect(page.locator('tr', { hasText: staffOt })).toContainText('Confirmed');
  await expect(page.locator('tr', { hasText: staffOt })).toContainText('registered 2.5');
  await adminSession.close();
});

test('admin edits an existing account and its short name', async ({ browser }) => {
  test.skip(!accounts.staff.email, 'Set E2E_STAFF_* to edit a staff account.');
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/accounts');
  await page.getByPlaceholder(/^Search/).fill(accounts.staff.email.split('@')[0]);
  const row = page.locator('tbody tr').first();
  await row.getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: /Edit account/ }).click();
  const modal = page.getByRole('dialog', { name: 'Edit account' });
  const short = modal.getByLabel('Short name');
  const before = await short.inputValue();
  const next = `E${String(stamp).slice(-4)}`;
  await short.fill(next);
  await expect(modal.getByText(new RegExp(`TSG-${next}-[A-Z][a-z]{2}-001`))).toBeVisible();
  await modal.getByRole('button', { name: 'Save account' }).click();
  await expect(page.getByText('Account updated.')).toBeVisible();
  await expect(page.locator('tbody tr').first()).toContainText(next);
  // put the original short name back
  if (before) {
    await page.locator('tbody tr').first().getByRole('button', { name: /More actions/ }).click();
    await page.getByRole('menuitem', { name: /Edit account/ }).click();
    await page.getByRole('dialog', { name: 'Edit account' }).getByLabel('Short name').fill(before);
    await page.getByRole('dialog', { name: 'Edit account' }).getByRole('button', { name: 'Save account' }).click();
    await expect(page.getByText('Account updated.')).toBeVisible();
  }
  await close();
});

test('admin generates a staff ID card from Staff management', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  // admins generate cards here; the sidebar download button is for staff only
  await expect(page.getByRole('button', { name: 'Download ID card' })).toHaveCount(0);
  await page.goto('/staff');
  const row = page.locator('tbody tr').first();
  await row.getByRole('button', { name: /More actions/ }).click();
  await page.getByRole('menuitem', { name: 'Generate ID card' }).click();
  const modal = page.getByRole('dialog', { name: 'Generate ID card' });
  await expect(modal.getByText(/profile picture/)).toBeVisible();
  const employeeId = modal.getByLabel('Employee ID');
  if (!(await employeeId.inputValue())) await employeeId.fill(`E2E-${String(stamp).slice(-5)}`);
  await modal.getByLabel('Designation').fill('Technician');
  await modal.getByLabel('Blood group').selectOption('O+');
  await modal.getByLabel('Emergency contact').fill('Daw Test · 09 000');
  await expect(modal.frameLocator('iframe[title="ID card preview"]').getByText('Daw Test · 09 000')).toBeVisible();
  await modal.getByRole('button', { name: 'Save & preview ID card' }).click();
  const preview = page.getByRole('dialog', { name: 'ID Card Preview' });
  await expect(preview.frameLocator('iframe').getByText('STAFF ID CARD')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), preview.getByRole('button', { name: 'Download' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^ID card - .*\.pdf$/);
  await expect(page.getByText(/ID card for .* saved/)).toBeVisible();
  await close();
});

test('advance settlement date: automatic +14 days or a manual date, never before the request date', async ({ browser }) => {
  const { page, close } = await signIn(browser, 'admin');
  await page.goto('/advances');
  await page.getByRole('button', { name: 'New advance' }).click();
  const modal = page.locator('.modal');
  await modal.locator('label', { hasText: 'Request date' }).locator('input').fill('2026-12-15');
  await expect(modal.locator('label', { hasText: 'Expected settlement date' }).locator('select')).toHaveValue(/Auto \(request date \+ \d+ days\)/);
  await expect(modal.locator('label', { hasText: 'Settle by' }).locator('input')).toHaveValue('2026-12-29');
  await modal.locator('label', { hasText: 'Settle by' }).locator('input').fill('2026-11-22');
  await expect(modal.locator('label', { hasText: 'Expected settlement date' }).locator('select')).toHaveValue('Manual date');
  await expect(modal.getByText('The expected settlement date cannot be before the request date.')).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Issue staff advance' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await close();
});

test('staff can register leave, and see their salary', async ({ browser }) => {
  test.skip(!accounts.staff.email, 'Set E2E_STAFF_* to check the staff views.');
  const { page, close } = await signIn(browser, 'staff');
  await page.goto('/leave-overtime');
  await expect(page.getByRole('button', { name: 'Record leave' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Register leave' }).first().click();
  await expect(page.locator('label', { hasText: 'Leave type' })).toBeVisible();
  await expect(page.locator('label', { hasText: 'Staff member' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Bonus' })).toHaveCount(0);
  // sidebar button above the module search: own card, download only
  await page.getByRole('button', { name: 'Download ID card' }).click();
  const dialog = page.getByRole('dialog', { name: 'ID Card Preview' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input, select, textarea')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  // the card is only in the sidebar, not on My profile
  await page.goto('/profile');
  await expect(page.getByRole('dialog', { name: 'ID Card Preview' })).toHaveCount(0);
  await page.goto('/my-salary');
  await expect(page.getByRole('heading', { name: 'My salary' })).toBeVisible();
  await expect(page.getByText(/Read only/)).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('tablist', { name: 'Settings sections' })).toHaveCount(0);
  await close();
});
