// c647-5: her "next time" line to a declined invitation belongs to the character who said it; after a switch it leaves the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RpsHost, type RpsCharacterState } from '../electron/initiative/rps/host';
import { RpsStore } from '../electron/initiative/rps/store';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

test('the aside line stays while she is shown and goes when another character is', async () => {
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const store = new RpsStore({ file: () => null }); await store.load();
  const state = { character: { id: 'gene', persona: '角色：基恩', parameters: DEFAULT_MOOD_PARAMETERS,
    snapshot: { primary: 'happy', values: { D: 70, O: 50, E: 55, N: 50, C: 40 } }, fatigue: null, herLife: 'company' } as RpsCharacterState };
  const host = new RpsHost({ store,
    character: () => state.character, visible: () => true, recording: () => true, localDate: () => '2026-11-03',
    publish: () => {}, mood: () => {}, chatBusy: () => false,
    quick: async () => '{"text":"下次吧"}', available: () => true, speechStyle: () => {},
    clock: () => 1_000_000, random: () => 0, voiceRandom: () => 0,
    nonce: () => 'nonce', createId: () => 'id', timers: { set: () => 1, clear: () => {} } });
  assert.equal(host.testInvite(), true);
  assert.equal(host.respond({ id: host.view()!.id, action: 'decline' }), true);
  await flush();
  host.sweep();
  assert.equal(host.view()?.phase, 'aside', 'her own line stays while she is the one shown');
  state.character = { ...state.character, id: 'mumi' };
  host.sweep();
  assert.equal(host.view(), null);
  host.dispose();
});
