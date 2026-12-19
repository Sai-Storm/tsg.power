import test from 'node:test';
import assert from 'node:assert/strict';
import { WELCOME_TEXT, pickVoice } from '../../src/lib/welcomeVoice.js';

test('the greeting text', () => {
  assert.equal(WELCOME_TEXT, 'Welcome to TSG Family');
});

test('prefers a natural English voice', () => {
  const voices = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US', default: true },
    { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' },
    { name: 'Google Deutsch', lang: 'de-DE' },
  ];
  assert.match(pickVoice(voices).name, /Aria/);
});

test('falls back to the default English voice, ignores other languages', () => {
  assert.equal(pickVoice([{ name: 'Google Deutsch', lang: 'de-DE' }, { name: 'Daniel', lang: 'en-GB', default: true }]).name, 'Daniel');
  assert.equal(pickVoice([{ name: 'Google Deutsch', lang: 'de-DE' }]), null);
  assert.equal(pickVoice([]), null);
});

test('remembers the on/off switch and words on the device', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  const { rememberVoiceSetting, rememberedVoiceSetting } = await import('../../src/lib/welcomeVoice.js');
  assert.equal(rememberedVoiceSetting(), null);
  rememberVoiceSetting({ enabled: false, text: 'Hello team' });
  assert.deepEqual(rememberedVoiceSetting(), { enabled: false, text: 'Hello team' });
  store.set('tsg-welcome-voice', 'not json');
  assert.equal(rememberedVoiceSetting(), null);
  delete globalThis.localStorage;
});
