// Spoken greeting after a successful sign-in, using the browser's own speech
// (no audio file to download). Browsers only let a page speak after the
// person has clicked or typed on it: after a password sign-in that is
// already true; after the Google redirect the greeting waits for the first
// click or key press (for up to a minute).

export const WELCOME_TEXT = 'Welcome to TSG Family';

// Natural-sounding English voices first, then any English voice.
const PREFERRED = [/natural/i, /google uk english female/i, /google us english/i, /aria|jenny|sonia|libby/i, /samantha|karen|moira|serena/i, /zira|hazel|susan/i, /female/i];

/** The nicest available English voice, or null to use the browser default. */
export function pickVoice(voices = []) {
  const english = voices.filter(voice => /^en(-|_|$)/i.test(voice.lang || ''));
  for (const pattern of PREFERRED) {
    const match = english.find(voice => pattern.test(voice.name || ''));
    if (match) return match;
  }
  return english.find(voice => voice.default) || english[0] || null;
}

function loadVoices(synth) {
  const voices = synth.getVoices();
  if (voices.length) return Promise.resolve(voices);
  return new Promise(resolve => {
    const done = () => { synth.removeEventListener?.('voiceschanged', done); resolve(synth.getVoices()); };
    synth.addEventListener?.('voiceschanged', done);
    window.setTimeout(done, 1200);
  });
}

async function speak(text) {
  const synth = window.speechSynthesis;
  const voice = pickVoice(await loadVoices(synth));
  const utterance = new SpeechSynthesisUtterance(text);
  if (voice) { utterance.voice = voice; utterance.lang = voice.lang; } else utterance.lang = 'en-US';
  utterance.rate = 0.95;
  utterance.pitch = 1.05;
  utterance.volume = 1;
  synth.cancel();
  synth.speak(utterance);
}

/** Plays the greeting now (the Settings "Play" button: a click, so speech is allowed). */
export function previewWelcome(text = WELCOME_TEXT) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  speak(text).catch(() => {});
}

/** Says "Welcome to TSG Family". Does nothing where speech is not available. */
export function speakWelcome(text = WELCOME_TEXT) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
  const activated = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
  if (activated) { speak(text).catch(() => {}); return; }
  const events = ['pointerdown', 'keydown'];
  const later = () => { cleanup(); speak(text).catch(() => {}); };
  const timer = window.setTimeout(() => cleanup(), 60_000);
  function cleanup() { window.clearTimeout(timer); events.forEach(name => window.removeEventListener(name, later, true)); }
  events.forEach(name => window.addEventListener(name, later, { capture: true, once: true }));
}
