// Birthday card picture (1080 x 1350 PNG) drawn in the browser.
// The Burmese text uses Noto Sans Myanmar (bundled), so it looks the same on
// every phone and computer.
import myanmar400 from '@fontsource/noto-sans-myanmar/files/noto-sans-myanmar-myanmar-400-normal.woff2?url';
import myanmar700 from '@fontsource/noto-sans-myanmar/files/noto-sans-myanmar-myanmar-700-normal.woff2?url';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

export const BIRTHDAY_TEXT = {
  greeting: '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။',
  wishes: [
    'ကျန်းမာချမ်းသာပြီး စိတ်၏ချမ်းသာခြင်း၊ ကိုယ်၏ကျန်းမာခြင်းနှင့် ပြည့်စုံပါစေ။ လုပ်ငန်းဆောင်တာများ အောင်မြင်တိုးတက်ပြီး ရည်မှန်းချက်များအားလုံး ပြည့်ဝပါစေ။',
    'ပျော်ရွှင်စရာကောင်းတဲ့ မွေးနေ့လေး ဖြစ်ပါစေလို့ ဆုမွန်ကောင်းတောင်းပေးလိုက်ပါတယ်။',
  ],
  signOff: 'With Best Wishes,',
  family: 'TSG Power Family ❤️',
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

function whiteLogo(image, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext('2d');
  const scale = Math.min(size / image.width, size / image.height);
  const w = image.width * scale; const h = image.height * scale;
  context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  return canvas;
}

function confetti(context, random) {
  const colors = ['#ffd166', '#ff6b9a', '#5eead4', '#7cb6ff', '#ffffff', '#f59e0b'];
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

function balloon(context, x, y, r, color) {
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
  context.strokeStyle = 'rgba(255,255,255,.45)';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x, y + r + 10);
  context.bezierCurveTo(x - 24, y + r + 70, x + 24, y + r + 110, x - 6, y + r + 170);
  context.stroke();
  context.restore();
}

/**
 * Draws the card and returns the canvas.
 * card: { name, avatar, designation }
 */
export async function drawBirthdayCard(card) {
  await loadFonts();
  const [photo, logo] = await Promise.all([loadImage(card.avatar), loadImage('/tsg-mark.png')]);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const c = canvas.getContext('2d');
  const random = seeded(card.name);
  const centerX = CARD_WIDTH / 2;

  // Background
  const bg = c.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bg.addColorStop(0, '#0b1f4d');
  bg.addColorStop(0.55, '#143a8c');
  bg.addColorStop(1, '#0a1838');
  c.fillStyle = bg;
  c.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  [[160, 180, 420, 'rgba(255,107,154,.28)'], [940, 260, 380, 'rgba(94,234,212,.20)'], [540, 1250, 520, 'rgba(255,209,102,.18)']].forEach(([x, y, r, color]) => {
    const glow = c.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, color); glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = glow; c.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  });
  confetti(c, random);
  balloon(c, 110, 210, 62, '#ff6b9a');
  balloon(c, 210, 140, 48, '#ffd166');
  balloon(c, 965, 200, 60, '#5eead4');
  balloon(c, 870, 120, 44, '#7cb6ff');

  // Frame
  c.strokeStyle = 'rgba(255,209,102,.55)';
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(36, 36, CARD_WIDTH - 72, CARD_HEIGHT - 72, 36);
  c.stroke();

  // Logo + company
  if (logo) c.drawImage(whiteLogo(logo, 120), centerX - 34, 64, 68, 68);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.fillStyle = 'rgba(255,255,255,.85)';
  c.font = `700 26px ${FONT}`;
  c.letterSpacing = '6px';
  c.fillText('TSG POWER ENGINEERING', centerX, 166);
  c.letterSpacing = '0px';

  // Photo
  const photoY = 340; const radius = 128;
  c.save();
  c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 30; c.shadowOffsetY = 12;
  const ring = c.createLinearGradient(centerX - radius, photoY - radius, centerX + radius, photoY + radius);
  ring.addColorStop(0, '#ffd166'); ring.addColorStop(0.5, '#ff6b9a'); ring.addColorStop(1, '#5eead4');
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
    fill.addColorStop(0, '#2a5bd7'); fill.addColorStop(1, '#173a8a');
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

  // Greeting and name
  let y = photoY + radius + 110;
  c.fillStyle = '#ffd166';
  c.font = `700 54px ${FONT}, ${EMOJI}`;
  for (const line of wrapText(c, BIRTHDAY_TEXT.greeting, CARD_WIDTH - 160)) { c.fillText(line, centerX, y); y += 84; }
  c.fillStyle = '#ffffff';
  let nameSize = 72;
  c.font = `700 ${nameSize}px ${FONT}, ${EMOJI}`;
  const nameText = `${card.name} 🎂`;
  while (c.measureText(nameText).width > CARD_WIDTH - 160 && nameSize > 40) { nameSize -= 4; c.font = `700 ${nameSize}px ${FONT}, ${EMOJI}`; }
  c.fillText(nameText, centerX, y + 6);
  y += 40;
  if (card.designation) {
    c.fillStyle = 'rgba(255,255,255,.65)';
    c.font = `500 28px ${FONT}`;
    c.fillText(card.designation, centerX, y + 22);
    y += 34;
  }

  // Divider
  y += 34;
  c.strokeStyle = 'rgba(255,209,102,.6)'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(centerX - 140, y); c.lineTo(centerX - 20, y); c.moveTo(centerX + 20, y); c.lineTo(centerX + 140, y); c.stroke();
  c.fillStyle = '#ffd166';
  c.beginPath(); c.arc(centerX, y, 6, 0, Math.PI * 2); c.fill();
  y += 64;

  // Wishes
  c.fillStyle = 'rgba(255,255,255,.94)';
  c.font = `400 33px ${FONT}`;
  for (const paragraph of BIRTHDAY_TEXT.wishes) {
    for (const line of wrapText(c, paragraph, CARD_WIDTH - 200)) { c.fillText(line, centerX, y); y += 62; }
    y += 18;
  }

  // Sign-off
  const signY = Math.max(y + 30, CARD_HEIGHT - 170);
  c.fillStyle = 'rgba(255,255,255,.8)';
  c.font = `italic 500 32px ${FONT}`;
  c.fillText(BIRTHDAY_TEXT.signOff, centerX, signY);
  c.fillStyle = '#ffd166';
  c.font = `700 44px ${FONT}, ${EMOJI}`;
  c.fillText(BIRTHDAY_TEXT.family, centerX, signY + 60);
  return canvas;
}

export async function birthdayCardBlob(card) {
  const canvas = await drawBirthdayCard(card);
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not make the picture.'))), 'image/png'));
}

export const birthdayFileName = name => `Happy-Birthday-${String(name || 'TSG').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}.png`;
