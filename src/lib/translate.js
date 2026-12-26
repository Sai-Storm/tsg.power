// Turns English screen text into another language with a dictionary of
// 'English' -> 'Translation' (see src/i18n/my.js). No DOM here, so it is easy to test.

const PLACE = /\{(\d)\}/g;
const lettersIn = text => (text.match(/[A-Za-z]/g) || []).length;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 'Loan {0} saved' -> a pattern that finds the changing parts, or null when there are none. */
function toPattern(english, translated) {
  const literals = english.split(/\{\d\}/);
  if (literals.length === 1) return null;
  const letters = lettersIn(literals.join(''));
  if (letters < 2) return null;
  const order = [...english.matchAll(PLACE)].map(match => match[1]);
  return {
    regex: new RegExp(`^${literals.map(escape).join('(.*?)')}$`),
    order,
    translated,
    letters,
    // Quick check before the slower pattern match.
    longest: literals.reduce((a, b) => (b.length > a.length ? b : a)),
    // "Open {0}" or "{0} free" could also be somebody's company name.
    loose: letters < 12,
  };
}

/**
 * Returns translate(text, { data }) -> translated text, or null when there is no
 * translation. data: the text may be a record from the database (table cells,
 * links), so only whole known words and long sentences are translated.
 */
export function createTranslator(dictionary) {
  const exact = new Map(Object.entries(dictionary));
  const patterns = Object.entries(dictionary).map(([english, translated]) => toPattern(english, translated)).filter(Boolean)
    .sort((a, b) => b.letters - a.letters);
  // Table headings are written in capitals: 'UNIT PRICE' uses 'Unit price'.
  const capitals = new Map(Object.entries(dictionary).filter(([english]) => !/\{\d\}/.test(english)).map(([english, translated]) => [english.toUpperCase(), translated]));
  capitals.delete('DELETE');   // the word people type to confirm must stay as it is
  const cache = new Map();

  const known = text => {
    if (exact.has(text)) return exact.get(text);
    if (text.length > 2 && text === text.toUpperCase() && capitals.has(text)) return capitals.get(text);
    const tail = text.match(/^(.+?)(\s*[*:])$/);   // "Name *", "Total:"
    return tail && exact.has(tail[1]) ? exact.get(tail[1]) + tail[2] : null;
  };
  const find = (text, data) => {
    const whole = known(text);
    if (whole != null) return whole;
    for (const pattern of patterns) {
      if ((data && pattern.loose) || !text.includes(pattern.longest)) continue;
      const match = pattern.regex.exec(text);
      if (!match) continue;
      const values = {};
      pattern.order.forEach((place, index) => { values[place] = known(match[index + 1]) ?? match[index + 1]; });
      return pattern.translated.replace(PLACE, (_all, place) => values[place] ?? '');
    }
    if (text.includes(' · ')) {
      const parts = text.split(' · ');
      const translated = parts.map(known);
      if (translated.some(part => part != null)) return translated.map((part, index) => part ?? parts[index]).join(' · ');
    }
    return null;
  };

  return (text, { data = false } = {}) => {
    const raw = String(text ?? '');
    const core = raw.replace(/\s+/g, ' ').trim();
    if (lettersIn(core) < 2) return null;
    const key = `${data ? 1 : 0}${core}`;
    if (!cache.has(key)) {
      if (cache.size > 5000) cache.clear();
      cache.set(key, find(core, data));
    }
    const found = cache.get(key);
    return found == null ? null : raw.match(/^\s*/)[0] + found + raw.match(/\s*$/)[0];
  };
}
