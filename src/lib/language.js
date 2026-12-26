// English / Burmese switch for the whole app.
//
// The screens are written in English. When Burmese is chosen, this watches the
// page and swaps the text people see, using src/i18n/my.js. It only changes
// what is shown: form values, dropdown values and everything saved to the
// database stay in English, and so do printed PDFs and Excel files. The
// original text is remembered, so switching works at once and keeps
// half-filled forms. Mark an element translate="no" to leave it alone.

import { createTranslator } from './translate.js';

const STORE_KEY = 'tsg-lang';
const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt', 'data-label'];
const SKIP = 'script, style, code, svg, [translate="no"]';
// Text here may be a record from the database (see createTranslator).
const DATA = 'td, a, li, dd';
// CSS picks table cells by data-label, so its translation goes in its own attribute.
const targetOf = name => (name === 'data-label' ? 'data-label-my' : name);

let language = 'en';
let translate = null;      // loaded the first time Burmese is used
let observer = null;
const listeners = new Set();
const texts = new WeakMap();       // text node -> its English text
const attributes = new WeakMap();  // element -> { attribute: its English text }

export const getLanguage = () => language;
export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** The text as shown now (for example to search a menu in either language). */
export const shownText = text => (language === 'my' && translate?.(text)) || text;

const put = (node, value) => { if (node.nodeValue !== value) node.nodeValue = value; };

/** Text split over several neighbours ("Page ", "3") is translated as one sentence. */
function applyRun(first) {
  const parent = first.parentElement;
  const nodes = [];
  for (let node = first; node?.nodeType === 3; node = node.nextSibling) nodes.push(node);
  nodes.forEach(node => { if (!texts.has(node)) texts.set(node, node.nodeValue); });
  if (!parent || parent.tagName === 'TEXTAREA') return;
  const english = nodes.map(node => texts.get(node)).join('');
  const options = { data: Boolean(parent.closest(DATA)) };
  const translated = language === 'my' ? translate(english, options) : null;
  if (parent.tagName === 'OPTION') {
    // The text of an option can be its value, so only the label changes.
    if (translated) parent.setAttribute('label', translated.trim()); else parent.removeAttribute('label');
    return;
  }
  nodes.forEach((node, index) => {
    if (translated != null) put(node, index ? '' : translated);
    else put(node, (language === 'my' && nodes.length > 1 && translate(texts.get(node), options)) || texts.get(node));
  });
}

function applyTexts(element) {
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 3 && node.previousSibling?.nodeType !== 3) applyRun(node);
  }
}

function applyAttribute(element, name) {
  const saved = attributes.get(element) || {};
  if (!(name in saved)) {
    if (!element.hasAttribute(name)) return;
    saved[name] = element.getAttribute(name);
    attributes.set(element, saved);
  }
  const translated = language === 'my' ? translate(saved[name]) : null;
  const target = targetOf(name);
  if (target !== name) {
    if (translated) element.setAttribute(target, translated); else element.removeAttribute(target);
  } else if (element.getAttribute(name) !== (translated ?? saved[name])) element.setAttribute(name, translated ?? saved[name]);
}

function applyTree(root) {
  if (root.parentElement?.closest(SKIP)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, node => (node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  if (root.matches(SKIP)) return;
  for (let element = root; element; element = walker.nextNode()) {
    applyTexts(element);
    for (const name of ATTRIBUTES) applyAttribute(element, name);
  }
}

// Every record here is a change made by the app: our own are dropped below.
function onChanges(records) {
  const trees = new Set();
  const parents = new Set();
  const changed = new Map();
  for (const record of records) {
    const { target } = record;
    if (record.type === 'characterData') {
      texts.set(target, target.nodeValue);
      if (target.parentElement) parents.add(target.parentElement);
    } else if (record.type === 'attributes') {
      const saved = attributes.get(target);
      if (saved) delete saved[record.attributeName];
      if (!changed.has(target)) changed.set(target, new Set());
      changed.get(target).add(record.attributeName);
    } else {
      parents.add(target);
      record.addedNodes.forEach(node => { if (node.nodeType === 1) trees.add(node); });
    }
  }
  trees.forEach(node => { if (node.isConnected) applyTree(node); });
  parents.forEach(element => { if (element.isConnected && !element.closest(SKIP)) applyTexts(element); });
  changed.forEach((names, element) => { if (element.isConnected && !element.closest(SKIP)) names.forEach(name => applyAttribute(element, name)); });
  observer.takeRecords();
}

function show(next) {
  if (observer) onChanges(observer.takeRecords());
  language = next;
  document.documentElement.lang = next;
  if (next === 'my' && !observer) {
    observer = new MutationObserver(onChanges);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  }
  if (observer) { applyTree(document.body); observer.takeRecords(); }
  if (next === 'en' && observer) { observer.disconnect(); observer = null; }
  listeners.forEach(listener => listener());
}

/** next: 'en' or 'my'. Remembered on this device. Rejects when the Burmese text cannot be loaded. */
export async function setLanguage(next) {
  if (next === 'my' && !translate) translate = createTranslator((await import('../i18n/my.js')).default);
  show(next);
  try { localStorage.setItem(STORE_KEY, next); } catch { /* private mode: this visit only */ }
}

/** Uses the language chosen last time. Falls back to English. */
export async function startLanguage() {
  let saved = 'en';
  try { saved = localStorage.getItem(STORE_KEY); } catch { /* private mode */ }
  if (saved === 'my') await setLanguage('my').catch(() => { document.documentElement.lang = 'en'; });
}
