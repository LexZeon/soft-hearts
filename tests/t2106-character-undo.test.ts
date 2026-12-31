import assert from 'node:assert/strict';
import test from 'node:test';
import { HER, OTHER, system, world } from './helpers/own-voice-pace-world';

const noop = () => {};
async function changed() {
  const w = world();
  assert.equal(w.voice(), undefined);
  assert.equal((await w.agent.call('set_character_voice', { id: HER, provider: 'system' })).ok, true);
  assert.equal(w.undo.length, 1);
  assert.equal(w.voice()?.provider, 'system');
  return w;
}
type W = Awaited<ReturnType<typeof changed>>;
const undo = (w: W, guard = noop) => w.undo[0]!.run(guard).then(() => '', (e: Error) => e.message);

// Hold the queue, put an actual page save ahead of the undo, then release both.
// Check the user's saved value FIRST: the old code lost it even though the operation had been accepted.
test('set_character_voice undo never takes away the pace just saved on the character page', async () => {
  const w = await changed(), { land } = w.ahead(noop);
  const page = w.bridge.saveCharacterVoice(HER, { ...system, rate: 0.75 }, noop), back = undo(w);
  await land(); await page;
  const error = await back;
  assert.equal(w.voice()?.rate, 0.75, 'the queued undo lost the user’s saved rate');
  assert.match(error, /之后又改过了，没有撤回/u);
  assert.deepEqual(w.written, [HER, HER]);
});

test('undo to the default cannot start spending when the default changes during the wait', async () => {
  const w = await changed(), { land } = w.ahead(noop);
  const page = w.save(s => { s.tts!.provider = 'bailian'; }), back = undo(w);
  await land(); await page;
  const error = await back;
  assert.equal(w.settings().tts?.provider, 'bailian');
  assert.equal(w.voice()?.provider, 'system', 'free explicit voice was lost to the new paid default');
  assert.match(error, /改回去会花钱，没有撤回/u);
});

test('undo still works for a reordered save and an unrelated character change', async () => {
  const w = await changed(), { land } = w.ahead(noop);
  const reordered = { voiceId: '', provider: 'system' } as const;
  assert.notEqual(JSON.stringify(reordered), JSON.stringify(w.voice()));
  const same = w.bridge.saveCharacterVoice(HER, reordered, noop);
  const other = w.bridge.saveCharacterVoice(OTHER, { ...system, pitch: 1.2 }, noop), back = undo(w);
  await land(); await same; await other;
  assert.equal(await back, '');
  assert.equal(w.voice(), undefined);
  assert.equal(w.voice(OTHER)?.pitch, 1.2);
  assert.deepEqual(w.written, [HER, HER, OTHER, HER]);
});

test('undo checks the channel guard even when the voice has not changed', async () => {
  const w = await changed(), { land } = w.ahead(noop);
  let open = true;
  const back = undo(w, () => { if (!open) throw new Error('closed while waiting'); });
  open = false; await land();
  assert.equal(await back, 'closed while waiting');
  assert.equal(w.voice()?.provider, 'system');
});

test('undo will not overwrite the user’s repair of a kept voice behind a different provider', async () => {
  const w = await changed(), { land } = w.ahead(noop);
  const page = w.bridge.saveCharacterVoice(HER, { ...system, kept: { bailian: { voiceId: '', rate: 0.8 } } }, noop);
  const back = undo(w);
  await land(); await page;
  const error = await back;
  assert.equal(w.voice()?.kept?.bailian?.rate, 0.8);
  assert.match(error, /之后又改过了，没有撤回/u);
});
