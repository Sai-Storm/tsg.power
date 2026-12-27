// The working Excel files have the same columns as the pages of "Import old data".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_COLUMNS, listColumns } from '../../src/lib/exportColumns.js';
import { cashBookSheets, pettyCashBookSheet, receivablesSheet } from '../../src/lib/financeSheets.js';
import { HISTORY_FIELDS } from '../../src/lib/historyFields.js';
import { IMPORT_TARGETS } from '../../src/lib/importSchemas.js';

const labels = fields => fields.map(field => field.label);
const headers = sheet => sheet.columns.map(column => column.header);
const book = { opening: 1000, rows: [
  { date: '2026-12-02', reference: 'RV-1', type: 'Service income', party: 'ACME', job_order: 'TSG-1', description: 'Repair', method: 'Bank Transfer', bank: 'KBZ', bank_reference: 'SLIP-7', debit: 500, credit: 0 },
  { date: '2026-12-03', reference: 'PV-1', type: 'Expense · Fuel', party: 'Shell', job_order: 'TSG-1', description: 'Diesel', method: 'Company cash', bank: 'AYA', bank_reference: 'T-9', debit: 0, credit: 200 },
] };
const [income, expense, cash] = cashBookSheets(book, 'December 2026');
const petty = pettyCashBookSheet(
  [{ id: 'f1', number: 'PC-1', issue_date: '2026-12-01', staff_name: 'Ko Aung', purpose: 'Site', job_number: 'TSG-1', approved_amount: 300, method: 'Bank Transfer', bank_name: 'KBZ', status: 'Closed', returned_on: '2026-12-05', returned_amount: 100, return_method: 'Cash', close_note: 'Done' }],
  [{ petty_cash_id: 'f1', number: 'PCC-1', claim_date: '2026-12-02', staff_name: 'Ko Aung', expense_type: 'Fuel', description: 'Diesel', job_number: 'TSG-1', amount: 200, status: 'Repaid' }, { claim_date: '2026-12-02', amount: 9, status: 'Rejected' }],
  '2026-12-01', '2026-12-31', 'December 2026');
test('cash board: Income, Expense and Petty cash book have exactly the old-data columns', () => {
  assert.deepEqual(headers(income), labels(HISTORY_FIELDS.income.fields));
  assert.deepEqual(headers(expense), labels(HISTORY_FIELDS.expenses.fields));
  assert.deepEqual(headers(petty), labels(HISTORY_FIELDS['petty-cash'].fields));
});

test('Cash book and Receivables start with the old-data columns; what the ERP works out comes after', () => {
  const cashFields = labels(HISTORY_FIELDS['cash-bank'].fields);
  assert.deepEqual(headers(cash), [...cashFields, 'Balance', 'Type', 'Nature']);
  assert.deepEqual([...headers(receivablesSheet([])).slice(0, -1), 'Payment terms', 'Status', 'PO number', 'Attention', 'Note'], labels(IMPORT_TARGETS.receivables.fields));
});

test('every list export starts with its old-data columns', () => {
  for (const [resource, { fields, from = {} }] of Object.entries(LIST_COLUMNS)) {
    const known = fields.filter(field => from[field.key] !== null);
    assert.deepEqual(listColumns(resource, [{}]).map(column => column.header), labels(known), resource);
    assert.equal(new Set(listColumns(resource, [Object.fromEntries((LIST_COLUMNS[resource].extra || []).map(item => [[item].flat()[0], 'x']))]).map(column => column.header)).size,
      known.length + (LIST_COLUMNS[resource].extra || []).length, `${resource}: no column twice`);
  }
  for (const module of Object.keys(IMPORT_TARGETS).filter(key => !['opening-stock', 'receivables'].includes(key))) assert.ok(LIST_COLUMNS[module], `${module} has an export`);
});

test('lists show the names that the old-data page looks up', () => {
  const [row] = [{ number: 'TSG-1', customer_name: 'ACME', team_leader_name: 'Unassigned', assigned_to_name: 'Ko Aung', machine_code: 'M-1', status: 'Completed' }];
  const values = Object.fromEntries(listColumns('jobs', [row]).map(column => [column.header, column.value(row)]));
  assert.deepEqual([values['Job order'], values.Customer, values['Team leader'], values['Lead technician'], values.Machine], ['TSG-1', 'ACME', '', 'Ko Aung', 'M-1']);
  const receipt = { type: 'Receipt', amount: 'MMK 5', number: 'CR-1', old_reference: 'RV-9' };
  const cells = Object.fromEntries(listColumns('cash-entries', [receipt]).map(column => [column.header, column.value(receipt)]));
  assert.deepEqual([cells.Reference, cells['Cash in'], cells['Cash out']], ['RV-9', 'MMK 5', '']);
});
