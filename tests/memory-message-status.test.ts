import assert from 'node:assert/strict';
import test from 'node:test';
import { MESSAGE_STATUS_LINE, messageStatusLine } from '../shared/memory/message-status';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';

const STATES = ['streaming', 'complete', 'stopped', 'error', 'interrupted'] as const;

test('every stored message state reads as plain wording in both languages, never as the raw word', () => {
  for (const state of STATES) {
    const zh = messageStatusLine(state);
    assert.ok(zh && !/[a-z]/i.test(zh), `${state} has Chinese wording: ${zh}`);
    const en = ENGLISH_UI_COPY[zh];
    assert.ok(en && !/[一-鿿]/.test(en), `${state} has English wording: ${en}`);
    assert.notEqual(en, state, 'not just the stored word again');
  }
  assert.deepEqual(Object.keys(MESSAGE_STATUS_LINE).sort(), [...STATES].sort());
});

test('a state this table does not know reads as nothing, not as a raw word', () => {
  assert.equal(messageStatusLine('weird'), '');
  assert.equal(messageStatusLine('toString'), '');
});

test('the memory detail uses the table instead of printing the stored word', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/memory/MemoryPanel.ts', import.meta.url), 'utf8');
  assert.match(source, /statusSuffix\(message\.status\)/);
  assert.doesNotMatch(source, /\$\{message\.status\}/);
});
