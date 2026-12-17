// Birthday card wording and look, set by the admin in Settings > Birthday card.
// Stored as plain settings rows; anything left empty uses the default.

export const BIRTHDAY_DEFAULTS = {
  header: 'TSG POWER ENGINEERING',
  greeting: '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။',
  wishes: [
    'ကျန်းမာချမ်းသာပြီး စိတ်၏ချမ်းသာခြင်း၊ ကိုယ်၏ကျန်းမာခြင်းနှင့် ပြည့်စုံပါစေ။ လုပ်ငန်းဆောင်တာများ အောင်မြင်တိုးတက်ပြီး ရည်မှန်းချက်များအားလုံး ပြည့်ဝပါစေ။',
    'ပျော်ရွှင်စရာကောင်းတဲ့ မွေးနေ့လေး ဖြစ်ပါစေလို့ ဆုမွန်ကောင်းတောင်းပေးလိုက်ပါတယ်။',
  ],
  signOff: 'With Best Wishes,',
  signature: 'TSG Power Family ❤️',
  theme: 'navy',
  showPhoto: true,
  showDesignation: true,
  showDecorations: true,
};

export const BIRTHDAY_THEMES = [
  ['navy', 'Navy & gold'],
  ['rose', 'Rose pink'],
  ['emerald', 'Emerald green'],
  ['sunset', 'Sunset orange'],
  ['purple', 'Royal purple'],
  ['cream', 'Light cream'],
];

/** Setting key for each option. */
export const BIRTHDAY_KEYS = {
  header: 'birthday_header',
  greeting: 'birthday_greeting',
  wishes: 'birthday_wishes',
  signOff: 'birthday_sign_off',
  signature: 'birthday_signature',
  theme: 'birthday_theme',
  showPhoto: 'birthday_show_photo',
  showDesignation: 'birthday_show_designation',
  showDecorations: 'birthday_show_decorations',
};
export const BIRTHDAY_SETTING_KEYS = Object.values(BIRTHDAY_KEYS);

const FLAGS = ['showPhoto', 'showDesignation', 'showDecorations'];
const text = value => String(value ?? '').trim();
const flag = (value, fallback) => {
  const v = text(value).toLowerCase();
  if (!v) return fallback;
  return !['no', 'false', 'off', '0'].includes(v);
};
const paragraphs = value => String(value ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);

/** Settings rows ({ birthday_greeting: '...' }) -> card options. */
export function birthdaySettingsFrom(values = {}) {
  const pick = key => text(values[BIRTHDAY_KEYS[key]]);
  const wishes = paragraphs(values[BIRTHDAY_KEYS.wishes]);
  const theme = pick('theme');
  return {
    header: pick('header') || BIRTHDAY_DEFAULTS.header,
    greeting: pick('greeting') || BIRTHDAY_DEFAULTS.greeting,
    wishes: wishes.length ? wishes : BIRTHDAY_DEFAULTS.wishes,
    signOff: pick('signOff') || BIRTHDAY_DEFAULTS.signOff,
    signature: pick('signature') || BIRTHDAY_DEFAULTS.signature,
    theme: BIRTHDAY_THEMES.some(([key]) => key === theme) ? theme : BIRTHDAY_DEFAULTS.theme,
    ...Object.fromEntries(FLAGS.map(key => [key, flag(values[BIRTHDAY_KEYS[key]], BIRTHDAY_DEFAULTS[key])])),
  };
}

/** Card options -> settings rows, ready to save. */
export function birthdaySettingsToValues(settings) {
  return {
    [BIRTHDAY_KEYS.header]: text(settings.header),
    [BIRTHDAY_KEYS.greeting]: text(settings.greeting),
    [BIRTHDAY_KEYS.wishes]: Array.isArray(settings.wishes) ? settings.wishes.join('\n') : paragraphs(settings.wishes).join('\n'),
    [BIRTHDAY_KEYS.signOff]: text(settings.signOff),
    [BIRTHDAY_KEYS.signature]: text(settings.signature),
    [BIRTHDAY_KEYS.theme]: settings.theme || BIRTHDAY_DEFAULTS.theme,
    ...Object.fromEntries(FLAGS.map(key => [BIRTHDAY_KEYS[key], settings[key] === false ? 'no' : 'yes'])),
  };
}

/** The title used in the popup and banner, e.g. "🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ Ngwe Phyo 🎂". */
export const birthdayTitle = (settings, name) => `${(settings || BIRTHDAY_DEFAULTS).greeting} ${name} 🎂`;
