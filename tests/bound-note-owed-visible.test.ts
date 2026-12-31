// Codex T-1938 side note (voice round 4): on the character page the card's own voice id sits in the box while a voice write is owed (the card has not taken
// the empty box yet). The note used to hide because the box was not empty, so the user could not see what plays now and what plays after the write.
// It now shows while the box still holds exactly the voice that plays now; a different id typed in the box (a new choice that beats the owed one) hides it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setUiLanguage, currentUiLanguage } from '../shared/foundation/ui-language';
import { attachBoundVoiceNote } from '../src/foundation/bound-voice-note';
import type { BoundVoiceReading } from '../shared/foundation/bound-voice-reading';

function page(value: string, reading: BoundVoiceReading | undefined) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
  try {
    const input = { value, placeholder: '', addEventListener() {} } as unknown as HTMLInputElement;
    const note = attachBoundVoiceNote(input, () => reading, 'fallback');
    return { hidden: note.root.hidden, text: note.root.textContent!, placeholder: input.placeholder };
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else Reflect.deleteProperty(globalThis, 'document'); }
}
const owed: BoundVoiceReading = { id: 'bound-voice-bbbb', pending: { nowId: 'card-voice-aaaa' } };

test('while a write is owed the note shows over a box that holds the voice playing now, in both languages', () => {
  const language = currentUiLanguage();
  try {
    for (const lang of ['zh-CN', 'en'] as const) {
      setUiLanguage(lang);
      const shown = page('card-voice-aaaa', owed);
      assert.equal(shown.hidden, false);
      assert.match(shown.text, /card-voice-aaaa/);
      assert.match(shown.text, /bound-voice-bbbb/);
    }
  } finally { setUiLanguage(language); }
});

test('a different id in the box, or no owed write, still hides the note as before', () => {
  assert.equal(page('another-voice-cccc', owed).hidden, true, 'a new choice typed in the box');
  assert.equal(page('card-voice-aaaa', { id: 'bound-voice-bbbb' }).hidden, true, 'a filled box and nothing owed: the card names its own voice');
  assert.equal(page('', undefined).hidden, true);
  assert.equal(page('', { id: 'bound-voice-bbbb' }).hidden, false, 'an empty box shows it, as before');
});
