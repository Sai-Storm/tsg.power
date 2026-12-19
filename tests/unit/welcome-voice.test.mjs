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
