// Floating labels for every labelled input, dropdown and text box in the app.
//
// Forms are written as <label>Text <input/></label> (or with the text in a
// <span>). This marks such labels with data-fl and copies their text into
// data-fl-text; CSS (float-labels in ux.css) hides the original text and draws
// it with ::before inside the box, floating it to the top border on focus or
// once the field has a value. Nothing React renders is moved or removed, only
// data-* attributes (and an empty placeholder where none exists) are added, so
// React keeps working normally.

const CONTROL = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]):not([type=color]):not([type=button]):not([type=submit]), select:not([multiple]), textarea';
const ALWAYS_UP = /^(date|time|datetime-local|month|week)$/;
const TEXT_TAGS = new Set(['SPAN', 'B', 'STRONG', 'EM', 'I', 'ABBR', 'SMALL']);
// Compact bars and tables keep their own small labels.
const SKIP = '.filter-panel, .list-toolbar, table, .search-box, .side-search, [data-no-float], .hr-filters, .ins-filters, .cb-filters, .line-item-row';

/** Works out how one label should float, or null when it should not. Exported for tests. */
export function floatSpec(label) {
  if (label.closest(SKIP)) return null;
  if (label.querySelector('input[type=checkbox], input[type=radio]')) return null;
  const control = [...label.children].find(child => child.matches(CONTROL));
  if (!control) return null;
  let text = '';
  for (const node of label.childNodes) {
    if (node === control) break;
    if (node.nodeType === 3) text += node.textContent;
    else if (node.nodeType === 1 && TEXT_TAGS.has(node.tagName) && !node.querySelector('svg, img, input, select, textarea, button')) text += node.textContent;
    else return null;   // an icon or button before the box: leave it as it is
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const type = (control.getAttribute('type') || '').toLowerCase();
  const fixed = control.tagName === 'SELECT' || ALWAYS_UP.test(type);
  return { control, text, fixed, area: control.tagName === 'TEXTAREA' };
}

function apply(label) {
  const spec = floatSpec(label);
  if (!spec) {
    if (label.hasAttribute('data-fl')) ['data-fl', 'data-fl-text', 'data-fl-up', 'data-fl-area'].forEach(name => label.removeAttribute(name));
    return;
  }
  if (label.getAttribute('data-fl-text') !== spec.text) label.setAttribute('data-fl-text', spec.text);
  if (!label.hasAttribute('data-fl')) label.setAttribute('data-fl', '');
  label.toggleAttribute('data-fl-up', spec.fixed);
  label.toggleAttribute('data-fl-area', spec.area);
  // :placeholder-shown (how CSS knows the box is empty) needs a placeholder.
  if (!spec.fixed && !spec.control.hasAttribute('placeholder')) spec.control.setAttribute('placeholder', ' ');
}

export function startFloatLabels(root = document.body) {
  if (!root || typeof MutationObserver === 'undefined') return () => {};
  let frame = 0;
  const scan = () => { frame = 0; root.querySelectorAll('label').forEach(apply); };
  scan();
  const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(scan); });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
}
