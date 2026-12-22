// Company details printed on every PDF (letterhead, signatory, bank details,
// footers, ID cards). The admin edits them in Settings > Company & lists; the
// app loads them after sign-in and again before every document (refreshCompany),
// so a change made on one computer is printed everywhere straight away.

export const COMPANY_DEFAULTS = {
  name: 'TSG POWER',
  subtitle: 'Engineering Co.,Ltd.',
  legalName: 'TSG Power Engineering Co.,Ltd.',
  address: 'No(1956B), Aung Thukha St, 14/Na Gyi Qtr, Shwe Pyi Thar Tsp, Yangon.',
  phones: '09 420164696, 09 448001713, 09 457187767, 09 760999972',
  email: 'tsgpower3@gmail.com',
  signatory: { name: '', title: '' },   // PDFs: typed in the preview, or written by hand
  bankAccounts: [
    { bank: 'AYA', type: 'Special', account: '40041890909', name: 'TSG Power Engineering Co.,Ltd.' },
    { bank: 'KBZ', type: 'Special', account: '219 511 999 020 13501', name: 'Daw Aye Nandar Tun' },
    { bank: 'KBZ', type: 'K PAY', account: '09 420164696', name: 'U Ngwe Phyo' },
  ],
};

export const COMPANY_KEYS = {
  name: 'company_header_name',
  subtitle: 'company_header_subtitle',
  legalName: 'company_name',
  address: 'company_address',
  phones: 'company_phone',
  email: 'company_email',
  signatoryName: 'company_signatory_name',
  signatoryTitle: 'company_signatory_title',
  bankAccounts: 'company_bank_accounts',
};
export const COMPANY_SETTING_KEYS = Object.values(COMPANY_KEYS);

const clone = value => JSON.parse(JSON.stringify(value));
/** The live company details used by the PDF templates. */
export const COMPANY = clone(COMPANY_DEFAULTS);

const BANK_FIELDS = ['bank', 'type', 'account', 'name', 'qr'];
// A bank's payment QR code is kept as a picture (data:image/...) inside the
// setting, so every PDF can print it without a download or a sign-in.
export function parseBankAccounts(value) {
  if (Array.isArray(value)) return value;
  try {
    const list = JSON.parse(String(value || '[]'));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
export const cleanBankAccounts = list => parseBankAccounts(list)
  .map(item => Object.fromEntries(BANK_FIELDS.map(field => [field, String(item?.[field] ?? '').trim()])))
  .map(({ qr, ...item }) => (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(qr) ? { ...item, qr } : item))
  .filter(item => item.bank || item.account);

/**
 * Settings rows ({ company_phone: '...' }) -> company details.
 * A setting that does not exist yet keeps the default; one saved empty is left
 * out of the documents (e.g. no email line).
 */
export function companyFromSettings(values = {}) {
  const has = key => Object.prototype.hasOwnProperty.call(values, COMPANY_KEYS[key]) && values[COMPANY_KEYS[key]] != null;
  const pick = (key, fallback) => (has(key) ? String(values[COMPANY_KEYS[key]]).trim() : fallback);
  const legalName = pick('legalName', COMPANY_DEFAULTS.legalName) || COMPANY_DEFAULTS.legalName;
  return {
    name: pick('name', COMPANY_DEFAULTS.name) || legalName,
    subtitle: pick('subtitle', COMPANY_DEFAULTS.subtitle),
    legalName,
    address: pick('address', COMPANY_DEFAULTS.address),
    phones: pick('phones', COMPANY_DEFAULTS.phones),
    email: pick('email', COMPANY_DEFAULTS.email),
    signatory: {
      name: pick('signatoryName', COMPANY_DEFAULTS.signatory.name),
      title: pick('signatoryTitle', COMPANY_DEFAULTS.signatory.title),
    },
    bankAccounts: has('bankAccounts') ? cleanBankAccounts(values[COMPANY_KEYS.bankAccounts]) : clone(COMPANY_DEFAULTS.bankAccounts),
  };
}

/** Company details -> settings rows, ready to save. */
export function companyToSettings(company) {
  return {
    [COMPANY_KEYS.name]: String(company.name ?? '').trim(),
    [COMPANY_KEYS.subtitle]: String(company.subtitle ?? '').trim(),
    [COMPANY_KEYS.legalName]: String(company.legalName ?? '').trim(),
    [COMPANY_KEYS.address]: String(company.address ?? '').trim(),
    [COMPANY_KEYS.phones]: String(company.phones ?? '').trim(),
    [COMPANY_KEYS.email]: String(company.email ?? '').trim(),
    [COMPANY_KEYS.signatoryName]: String(company.signatory?.name ?? '').trim(),
    [COMPANY_KEYS.signatoryTitle]: String(company.signatory?.title ?? '').trim(),
    [COMPANY_KEYS.bankAccounts]: JSON.stringify(cleanBankAccounts(company.bankAccounts)),
  };
}

/** Puts the saved details into COMPANY (used by every PDF). */
export function applyCompany(details) {
  Object.assign(COMPANY, clone(details));
  loaded = true;
  return COMPANY;
}

let loader = null;
let loaded = false;
let pending = null;
const WAIT_MS = 6000;

/** load: reads the saved details and applies them (api companyDetails). */
export function setCompanyLoader(load) {
  loader = load;
  loaded = false;
  pending = null;
}

/**
 * Reads the latest saved details; await it before building a document. Without a
 * connection the last details read are used, but never the built-in ones: an
 * invoice must not show an old bank account.
 */
export async function refreshCompany() {
  if (!loader) return COMPANY;
  if (!pending) {
    const current = Promise.resolve().then(loader).finally(() => { if (pending === current) pending = null; });
    pending = current;
  }
  let timer;
  try {
    await Promise.race([pending, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out')), WAIT_MS); })]);
  } catch {
    if (!loaded) throw new Error('Could not load the company and bank details. Check your connection and try again.');
  } finally { clearTimeout(timer); }
  return COMPANY;
}
