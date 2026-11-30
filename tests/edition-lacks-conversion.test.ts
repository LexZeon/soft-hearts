// I-246 shared pieces, item 4 (found by gem): on an edition without the in-app assistant there is no conversion, but its two window
// handlers still answer, refusing with the edition's sentence, instead of leaving the IPC shell waiting forever on a handler nobody
// filled (electron/cards/character-convert/electron-wiring.ts conversionOrLacking). With the assistant the conversion is built as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conversionOrLacking } from '../electron/cards/character-convert/electron-wiring';
import { IPC_SHELL_METHODS } from '../electron/wiring/ipc-shells-wiring';
import { LACKABLE } from '../shared/foundation/edition-features.mjs';

const SAID = LACKABLE.assistant.said;
const registrar = () => {
  const registered = new Map<string, (id: unknown) => unknown>();
  return { registered, register: (method: string, operation: (id: unknown) => unknown) => { registered.set(method, operation); } };
};

test('without the assistant: nothing is built, and both conversion handlers answer at once with the sentence', async () => {
  const { registered, register } = registrar();
  let built = 0;
  assert.equal(conversionOrLacking(true, false, SAID, register, () => { built++; return 'service'; }), null);
  assert.equal(built, 0);
  assert.deepEqual([...registered.keys()].sort(), ['assistantCancelConversion', 'assistantConvertCharacter']);
  for (const [method, operation] of registered) {
    assert.ok(IPC_SHELL_METHODS.includes(method), `${method} is one the windows wait on`);
    assert.throws(() => operation('card-1'), (error: Error) => error.message === SAID, method);
  }
});

test('with the assistant: built as before (it registers its own handlers); nothing wanted: neither', () => {
  const { registered, register } = registrar();
  assert.equal(conversionOrLacking(true, true, null, register, () => 'service'), 'service');
  assert.deepEqual([...registered.keys()], [], 'the lacking answers are not registered over the real ones');
  assert.equal(conversionOrLacking(false, false, SAID, register, () => 'service'), null);
  assert.deepEqual([...registered.keys()], []);
});
