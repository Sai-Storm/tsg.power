// Birthday card picture (1080 x 1350 PNG) drawn in the browser.
// The wording and look come from the admin's settings (birthdaySettings.js).
// The Burmese text uses Noto Sans Myanmar (bundled), so it looks the same on
// every phone and computer.
import myanmar400 from '@fontsource/noto-sans-myanmar/files/noto-sans-myanmar-myanmar-400-normal.woff2?url';
import myanmar700 from '@fontsource/noto-sans-myanmar/files/noto-sans-myanmar-myanmar-700-normal.woff2?url';
import { BIRTHDAY_DEFAULTS } from './birthdaySettings.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

// Colours for each theme the admin can choose in Settings > Birthday card.
const THEMES = {
  navy: {
    bg: ['#0b1f4d', '#143a8c', '#0a1838'], glows: ['rgba(255,107,154,.28)', 'rgba(94,234,212,.20)', 'rgba(255,209,102,.18)'],
    accent: '#ffd166', text: '#ffffff', body: 'rgba(255,255,255,.94)', muted: 'rgba(255,255,255,.68)', frame: 'rgba(255,209,102,.55)',
    ring: ['#ffd166', '#ff6b9a', '#5eead4'], balloons: ['#ff6b9a', '#ffd166', '#5eead4', '#7cb6ff'],
    confetti: ['#ffd166', '#ff6b9a', '#5eead4', '#7cb6ff', '#ffffff', '#f59e0b'], initials: ['#2a5bd7', '#173a8a'], logo: '#ffffff', string: 'rgba(255,255,255,.45)',
  },
  rose: {
    bg: ['#4a0d2e', '#9d1d5a', '#3a0a24'], glows: ['rgba(255,214,165,.24)', 'rgba(255,255,255,.14)', 'rgba(255,143,171,.24)'],
    accent: '#ffd6a5', text: '#ffffff', body: 'rgba(255,255,255,.94)', muted: 'rgba(255,255,255,.7)', frame: 'rgba(255,214,165,.55)',
    ring: ['#ffd6a5', '#ff8fab', '#ffffff'], balloons: ['#ffd6a5', '#ffffff', '#ff8fab', '#f9a8d4'],
    confetti: ['#ffd6a5', '#ff8fab', '#ffffff', '#f9a8d4', '#fde68a'], initials: ['#e0457b', '#9d1d5a'], logo: '#ffffff', string: 'rgba(255,255,255,.45)',
  },
  emerald: {
    bg: ['#06302a', '#0f766e', '#052620'], glows: ['rgba(253,230,138,.22)', 'rgba(52,211,153,.22)', 'rgba(244,114,182,.16)'],
    accent: '#fde68a', text: '#ffffff', body: 'rgba(255,255,255,.94)', muted: 'rgba(255,255,255,.7)', frame: 'rgba(253,230,138,.55)',
    ring: ['#fde68a', '#34d399', '#a7f3d0'], balloons: ['#f472b6', '#fde68a', '#34d399', '#93c5fd'],
    confetti: ['#fde68a', '#34d399', '#f472b6', '#93c5fd', '#ffffff'], initials: ['#10b981', '#065f46'], logo: '#ffffff', string: 'rgba(255,255,255,.45)',
  },
  sunset: {
    bg: ['#4a1607', '#c2410c', '#3b0f1f'], glows: ['rgba(253,224,71,.24)', 'rgba(251,113,133,.24)', 'rgba(196,181,253,.16)'],
    accent: '#fde047', text: '#ffffff', body: 'rgba(255,255,255,.95)', muted: 'rgba(255,255,255,.72)', frame: 'rgba(253,224,71,.55)',
    ring: ['#fde047', '#fb7185', '#fdba74'], balloons: ['#fb7185', '#fde047', '#fdba74', '#c4b5fd'],
    confetti: ['#fde047', '#fb7185', '#fdba74', '#c4b5fd', '#ffffff'], initials: ['#f97316', '#9a3412'], logo: '#ffffff', string: 'rgba(255,255,255,.45)',
  },
  purple: {
    bg: ['#1e0b4a', '#5b21b6', '#160838'], glows: ['rgba(240,171,252,.24)', 'rgba(94,234,212,.18)', 'rgba(252,211,77,.18)'],
    accent: '#fcd34d', text: '#ffffff', body: 'rgba(255,255,255,.94)', muted: 'rgba(255,255,255,.68)', frame: 'rgba(252,211,77,.55)',
    ring: ['#fcd34d', '#f0abfc', '#a5b4fc'], balloons: ['#f0abfc', '#fcd34d', '#5eead4', '#a5b4fc'],
    confetti: ['#fcd34d', '#f0abfc', '#a5b4fc', '#5eead4', '#ffffff'], initials: ['#7c3aed', '#4c1d95'], logo: '#ffffff', string: 'rgba(255,255,255,.45)',
  },
  cream: {
    bg: ['#fff8ec', '#fdebd3', '#fbe3c4'], glows: ['rgba(236,72,153,.16)', 'rgba(20,184,166,.16)', 'rgba(245,158,11,.16)'],
    accent: '#b45309', text: '#1f2937', body: '#374151', muted: 'rgba(31,41,55,.62)', frame: 'rgba(180,83,9,.45)',
    ring: ['#f59e0b', '#ec4899', '#14b8a6'], balloons: ['#ec4899', '#f59e0b', '#14b8a6', '#60a5fa'],
    confetti: ['#f59e0b', '#ec4899', '#14b8a6', '#60a5fa', '#a855f7'], initials: ['#f59e0b', '#b45309'], logo: '#1f2937', string: 'rgba(31,41,55,.35)',
  },
};

const FONT = "'TSG Myanmar', 'DM Sans', 'Segoe UI', 'Noto Sans', sans-serif";
const EMOJI = "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji'";

let fontsReady = null;
function loadFonts() {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    if (typeof FontFace === 'undefined' || !document.fonts) return;
    const faces = [new FontFace('TSG Myanmar', `url(${myanmar400})`, { weight: '400' }), new FontFace('TSG Myanmar', `url(${myanmar700})`, { weight: '700' })];
    await Promise.all(faces.map(face => face.load().then(loaded => document.fonts.add(loaded)).catch(() => {})));
  })();
  return fontsReady;
}

function loadImage(src) {
  return new Promise(resolve => {
    if (!src) { resolve(null); return; }
    const image = new Image();
    if (!/^(data:|blob:)/.test(src)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// Same confetti every time for the same name.
function seeded(text) {
  let seed = 2166136261;
  for (const char of String(text)) seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489909);
    return ((seed ^= seed >>> 16) >>> 0) / 4294967296;
  };
}

const graphemes = text => (typeof Intl !== 'undefined' && Intl.Segmenter
  ? [...new Intl.Segmenter('my', { granularity: 'grapheme' }).segment(text)].map(part => part.segment)
  : [...text]);

/** Splits text into lines that fit `width` (by words, then by letters for very long words). */
export function wrapText(context, text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= width) { line = candidate; continue; }
    if (line) lines.push(line);
    if (context.measureText(word).width <= width) { line = word; continue; }
    line = '';
    for (const part of graphemes(word)) {
      if (context.measureText(line + part).width > width && line) { lines.push(line); line = part; } else line += part;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export const initialsOf = name => String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '🎂';

function tintedLogo(image, size, color) {
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext('2d');
  const scale = Math.min(size / image.width, size / image.height);
  const w = image.width * scale; const h = image.height * scale;
  context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  return canvas;
}

function confetti(context, random, colors) {
  for (let i = 0; i < 140; i += 1) {
    const x = random() * CARD_WIDTH;
    // Keep the middle (text) mostly clear: confetti near the top and bottom.
    const band = random();
    const y = band < 0.55 ? random() * 360 : band < 0.8 ? CARD_HEIGHT - random() * 230 : random() * CARD_HEIGHT;
    const middle = y > 380 && y < CARD_HEIGHT - 240 && x > 120 && x < CARD_WIDTH - 120;
    // Keep the company name and the sign-off clear.
    if (x > 230 && x < CARD_WIDTH - 230 && (y < 200 || y > CARD_HEIGHT - 230)) continue;
    context.save();
    context.globalAlpha = middle ? 0.18 : 0.55 + random() * 0.45;
    context.fillStyle = colors[Math.floor(random() * colors.length)];
    context.translate(x, y);
    context.rotate(random() * Math.PI);
    const kind = random();
    if (kind < 0.45) context.fillRect(-9, -4, 18, 8);
    else if (kind < 0.8) { context.beginPath(); context.arc(0, 0, 4 + random() * 5, 0, Math.PI * 2); context.fill(); }
    else { context.beginPath(); context.moveTo(0, -9); context.lineTo(8, 7); context.lineTo(-8, 7); context.closePath(); context.fill(); }
    context.restore();
  }
}

function balloon(context, x, y, r, color, string) {
  context.save();
  const gradient = context.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.1);
  gradient.addColorStop(0, '#ffffffcc');
  gradient.addColorStop(0.25, color);
  gradient.addColorStop(1, color);
  context.fillStyle = gradient;
  context.beginPath();
  context.ellipse(x, y, r * 0.86, r, 0, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.moveTo(x - 9, y + r + 10); context.lineTo(x + 9, y + r + 10); context.lineTo(x, y + r - 2); context.closePath();
  context.fill();
  context.strokeStyle = string;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x, y + r + 10);
  context.bezierCurveTo(x - 24, y + r + 70, x + 24, y + r + 110, x - 6, y + r + 170);
  context.stroke();
  context.restore();
}

/**
 * Draws the card and returns the canvas.
 * card: { name, avatar, designation }; settings: from birthdaySettingsFrom().
 */
export async function drawBirthdayCard(card, settings = BIRTHDAY_DEFAULTS) {
  const options = { ...BIRTHDAY_DEFAULTS, ...settings };
  const theme = THEMES[options.theme] || THEMES.navy;
  await loadFonts();
  const [photo, logo] = await Promise.all([options.showPhoto ? loadImage(card.avatar) : null, loadImage('/tsg-mark.png')]);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const c = canvas.getContext('2d');
  const random = seeded(card.name);
  const centerX = CARD_WIDTH / 2;

  // Background
  const bg = c.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bg.addColorStop(0, theme.bg[0]);
  bg.addColorStop(0.55, theme.bg[1]);
  bg.addColorStop(1, theme.bg[2]);
  c.fillStyle = bg;
  c.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  [[160, 180, 420], [940, 260, 380], [540, 1250, 520]].forEach(([x, y, r], index) => {
    const glow = c.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, theme.glows[index]); glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = glow; c.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  });
  if (options.showDecorations) {
    confetti(c, random, theme.confetti);
    balloon(c, 110, 210, 62, theme.balloons[0], theme.string);
    balloon(c, 210, 140, 48, theme.balloons[1], theme.string);
    balloon(c, 965, 200, 60, theme.balloons[2], theme.string);
    balloon(c, 870, 120, 44, theme.balloons[3], theme.string);
  }

  // Frame
  c.strokeStyle = theme.frame;
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(36, 36, CARD_WIDTH - 72, CARD_HEIGHT - 72, 36);
  c.stroke();

  // Logo + company
  if (logo) c.drawImage(tintedLogo(logo, 120, theme.logo), centerX - 34, 64, 68, 68);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  if (options.header) {
    c.fillStyle = theme.muted;
    c.font = `700 26px ${FONT}, ${EMOJI}`;
    c.letterSpacing = '6px';
    let header = options.header;
    while (c.measureText(header).width > CARD_WIDTH - 420 && header.length > 4) header = header.slice(0, -1);
    c.fillText(header, centerX, 166);
    c.letterSpacing = '0px';
  }

  // Photo (or a big cake when the photo is turned off)
  const photoY = 340; const radius = 128;
  if (options.showPhoto) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 30; c.shadowOffsetY = 12;
    const ring = c.createLinearGradient(centerX - radius, photoY - radius, centerX + radius, photoY + radius);
    ring.addColorStop(0, theme.ring[0]); ring.addColorStop(0.5, theme.ring[1]); ring.addColorStop(1, theme.ring[2]);
    c.fillStyle = ring;
    c.beginPath(); c.arc(centerX, photoY, radius + 12, 0, Math.PI * 2); c.fill();
    c.restore();
    c.save();
    c.beginPath(); c.arc(centerX, photoY, radius, 0, Math.PI * 2); c.clip();
    if (photo) {
      const scale = Math.max((radius * 2) / photo.width, (radius * 2) / photo.height);
      const w = photo.width * scale; const h = photo.height * scale;
      c.drawImage(photo, centerX - w / 2, photoY - h / 2, w, h);
    } else {
      const fill = c.createLinearGradient(0, photoY - radius, 0, photoY + radius);
      fill.addColorStop(0, theme.initials[0]); fill.addColorStop(1, theme.initials[1]);
      c.fillStyle = fill; c.fillRect(centerX - radius, photoY - radius, radius * 2, radius * 2);
      c.fillStyle = '#ffffff';
      c.font = `700 92px ${FONT}`;
      c.textBaseline = 'middle';
      c.fillText(initialsOf(card.name), centerX, photoY + 4);
      c.textBaseline = 'alphabetic';
    }
    c.restore();
    c.font = `64px ${EMOJI}`;
    c.fillText('🎂', centerX + radius - 6, photoY + radius + 10);
  } else {
    c.font = `200px ${EMOJI}`;
    c.textBaseline = 'middle';
    c.fillText('🎂', centerX, photoY + 10);
    c.textBaseline = 'alphabetic';
  }

  // Greeting and name
  let y = photoY + radius + 110;
  c.fillStyle = theme.accent;
  c.font = `700 54px ${FONT}, ${EMOJI}`;
  for (const line of wrapText(c, options.greeting, CARD_WIDTH - 160).slice(0, 2)) { c.fillText(line, centerX, y); y += 84; }
  c.fillStyle = theme.text;
  let nameSize = 72;
  c.font = `700 ${nameSize}px ${FONT}, ${EMOJI}`;
  const nameText = `${card.name} 🎂`;
  while (c.measureText(nameText).width > CARD_WIDTH - 160 && nameSize > 40) { nameSize -= 4; c.font = `700 ${nameSize}px ${FONT}, ${EMOJI}`; }
  c.fillText(nameText, centerX, y + 6);
  y += 40;
  if (options.showDesignation && card.designation) {
    c.fillStyle = theme.muted;
    c.font = `500 28px ${FONT}`;
    c.fillText(card.designation, centerX, y + 22);
    y += 34;
  }

  // Divider
  y += 34;
  c.strokeStyle = theme.frame; c.lineWidth = 2;
  c.beginPath(); c.moveTo(centerX - 140, y); c.lineTo(centerX - 20, y); c.moveTo(centerX + 20, y); c.lineTo(centerX + 140, y); c.stroke();
  c.fillStyle = theme.accent;
  c.beginPath(); c.arc(centerX, y, 6, 0, Math.PI * 2); c.fill();
  y += 64;

  // Wishes: smaller letters when the admin writes a longer message, so it always fits.
  const room = CARD_HEIGHT - 160 - y;
  let size = 33; let blocks = [];
  const measure = () => {
    c.font = `400 ${size}px ${FONT}, ${EMOJI}`;
    blocks = options.wishes.map(paragraph => wrapText(c, paragraph, CARD_WIDTH - 200));
    return blocks.reduce((total, lines) => total + lines.length * size * 1.88 + 18, 0);
  };
  while (measure() > room && size > 20) size -= 1;
  c.fillStyle = theme.body;
  const lineHeight = size * 1.88;
  for (const lines of blocks) {
    for (const line of lines) { if (y > CARD_HEIGHT - 190) break; c.fillText(line, centerX, y); y += lineHeight; }
    y += 18;
  }

  // Sign-off
  const signY = Math.max(y + 30, CARD_HEIGHT - 170);
  if (options.signOff) {
    c.fillStyle = theme.muted;
    c.font = `italic 500 32px ${FONT}, ${EMOJI}`;
    c.fillText(options.signOff, centerX, signY);
  }
  c.fillStyle = theme.accent;
  c.font = `700 44px ${FONT}, ${EMOJI}`;
  c.fillText(options.signature, centerX, options.signOff ? signY + 60 : signY + 30);
  return canvas;
}

export async function birthdayCardBlob(card, settings) {
  const canvas = await drawBirthdayCard(card, settings);
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not make the picture.'))), 'image/png'));
}

export const birthdayFileName = name => `Happy-Birthday-${String(name || 'TSG').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}.png`;
