import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY, COMPANY_DEFAULTS, applyCompany, companyFromSettings, companyToSettings } from '../../src/lib/company.js';

test('company details keep the printed defaults until the admin saves them', () => {
  assert.deepEqual(companyFromSettings({}), COMPANY_DEFAULTS);
});

test('saved company details replace the letterhead, and empty lines are left off', () => {
  const company = companyFromSettings({
    company_header_name: 'TSG POWER', company_phone: ' 09 111 222 ', company_email: '', company_address: 'Yangon',
    company_bank_accounts: '[{"bank":"KBZ","type":"Special","account":"123","name":"TSG"},{"bank":"","account":""}]',
  });
  assert.equal(company.phones, '09 111 222');
  assert.equal(company.email, '');
  assert.equal(company.address, 'Yangon');
  assert.deepEqual(company.bankAccounts, [{ bank: 'KBZ', type: 'Special', account: '123', name: 'TSG' }]);
  assert.equal(company.signatory.name, COMPANY_DEFAULTS.signatory.name);
});

test('a blank letterhead name or legal name falls back instead of printing nothing', () => {
  const company = companyFromSettings({ company_header_name: '', company_name: ' ' });
  assert.equal(company.legalName, COMPANY_DEFAULTS.legalName);
  assert.equal(company.name, COMPANY_DEFAULTS.legalName);
});

test('company details save and load back the same, and apply to the PDFs', () => {
  const custom = { ...COMPANY_DEFAULTS, phones: '09 999', email: 'a@b.co', signatory: { name: 'Aye', title: 'Manager' }, bankAccounts: [] };
  assert.deepEqual(companyFromSettings(companyToSettings(custom)), custom);
  applyCompany(custom);
  assert.equal(COMPANY.phones, '09 999');
  applyCompany(COMPANY_DEFAULTS);
});

test('a bank payment QR code is kept as a picture and printed under the bank details', async () => {
  const qr = 'data:image/png;base64,iVBORw0KGgo=';
  const saved = companyFromSettings(companyToSettings({ ...COMPANY_DEFAULTS, bankAccounts: [
    { bank: 'KBZ', type: 'K PAY', account: '09 1', name: 'TSG', qr },
    { bank: 'AYA', type: 'Special', account: '2', name: 'TSG', qr: 'javascript:alert(1)' },
  ] }));
  assert.equal(saved.bankAccounts[0].qr, qr);
  assert.equal('qr' in saved.bankAccounts[1], false, 'only pictures are kept');
  globalThis.window ??= { location: { href: 'http://localhost/' } };
  const { bankDetails } = await import('../../src/pdfTemplate.js');
  const html = bankDetails(saved);
  assert.match(html, /class="bank-qr"/);
  assert.match(html, /Scan to pay · KBZ K PAY/);
  assert.equal((html.match(/<img /g) || []).length, 1);
  assert.equal(bankDetails({ ...saved, bankAccounts: [{ bank: 'AYA', account: '2' }] }).includes('bank-qr'), false);
});
