// Entering Unbound may open the camera, the microphone and the screen: only an explicit click on the confirm button of the entry
// question is a yes (electron/unbound/entry-answer.ts; found untested on 2026-12-03 while checking the Mac version).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ENTRY_CANCEL, ENTRY_CONFIRM, entryAnswer, entryButtons } from '../electron/unbound/entry-answer';

test('the question puts cancel first, and both the default button and Escape are cancel', () => {
  const options = entryButtons({ cancel: '取消', confirm: '让她出来' });
  assert.deepEqual(options.buttons, ['取消', '让她出来']);
  assert.equal(options.buttons[ENTRY_CANCEL], '取消');
  assert.equal(options.buttons[ENTRY_CONFIRM], '让她出来');
  assert.equal(options.defaultId, ENTRY_CANCEL, 'Return does not enter');
  assert.equal(options.cancelId, ENTRY_CANCEL, 'Escape and closing the dialog do not enter');
});

test('only the confirm button is a yes: cancel, a closed dialog and anything else the system could hand back are a no', () => {
  assert.deepEqual(entryAnswer({ response: ENTRY_CONFIRM, checkboxChecked: false }), { confirmed: true, remember: false });
  assert.deepEqual(entryAnswer({ response: ENTRY_CONFIRM, checkboxChecked: true }), { confirmed: true, remember: true });
  for (const response of [ENTRY_CANCEL, -1, 2, 3, Number.NaN, undefined, null, '1', true])
    assert.deepEqual(entryAnswer({ response, checkboxChecked: true }), { confirmed: false, remember: false }, `response ${String(response)}`);
  for (const nothing of [null, undefined, {}]) assert.deepEqual(entryAnswer(nothing), { confirmed: false, remember: false });
});

test('"do not ask again" counts only with a yes, and only when the box is really ticked', () => {
  assert.equal(entryAnswer({ response: ENTRY_CANCEL, checkboxChecked: true }).remember, false);
  for (const ticked of [undefined, null, 1, 'true']) assert.equal(entryAnswer({ response: ENTRY_CONFIRM, checkboxChecked: ticked }).remember, false);
});

test('the wiring asks through these two functions and decides nothing itself', async () => {
  const source = await readFile(new URL('../electron/unbound/entry-wiring.ts', import.meta.url), 'utf8');
  assert.match(source, /\.\.\.entryButtons\(page\)/);
  assert.match(source, /return entryAnswer\(result\)/);
  assert.doesNotMatch(source, /result\.response/, 'no second reading of the answer beside entryAnswer');
});
