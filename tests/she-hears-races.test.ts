// I-316 under everything that can happen while the small call is out (guards kept from the audit of 2026-12-28): typed chat and a call crossing, a visitor
// speaking, another character, a tap from another window, the day's limit, an account that fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { ChatSettingProposals, type HearsPort } from '../electron/brain/chat-settings';
import { SHE_HEARS_KNOBS } from '../shared/behaviors/she-hears/knobs';
import { CallOffers } from '../electron/voice/call-offers';

setUiLanguage('zh-CN');
const LESS = '{"said":"声音小点","id":"readout_volume","to":20}';
function world(over: Partial<HearsPort> = {}) {
  const cards: string[] = [], asked: string[] = [], notes: string[] = [], waiting: ((answer: string) => void)[] = [], applied: unknown[] = [];
  let day = 'd1';
  const proposals = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (owner, card) => { cards.push(`${owner}:${card.replyId}:${card.state}`); },
    hears: { on: () => true, localDate: () => day, note: outcome => { notes.push(outcome); }, ask: prompt => { asked.push(prompt); return new Promise(resolve => { waiting.push(resolve); }); }, ...over } });
  proposals.connect(async (id, value) => { applied.push([id, value]); return { ok: true, result: {} } as never; });
  return { proposals, cards, asked, notes, waiting, applied, nextDay: () => { day = 'd2'; } };
}
/** Everything here is promises: one turn of the loop and all of it has run. */
const settle = () => new Promise(resolve => setImmediate(resolve));

test('typed chat and a call cross: only the last words count, and a visitor\'s are not asked about nor remembered', async () => {
  let visitor = false;
  const w = world(), call = new CallOffers({ takeMeThere: { beginTurn: () => ({}) as never, offer: () => null } as never, chatSettings: w.proposals, visitor: () => visitor });
  void w.proposals.hear(w.proposals.beginTurn('声音小点').ticket, 1, 'typed');
  call.newWords(); w.waiting[0](LESS); await settle();
  assert.deepEqual(w.cards, [], 'the call began');
  call.offer(call.begin('声音小点'), 2, 'call', null, true);
  w.proposals.newWords(); w.proposals.beginTurn('今天好累'); w.waiting[1](LESS); await settle();
  assert.deepEqual(w.cards, [], 'something typed since');
  visitor = true; call.offer(call.begin('声音小点'), 2, 'visitor', null, true); await settle();
  assert.deepEqual([w.asked.length, w.cards], [2, []]);
  visitor = false; call.offer(call.begin('再小点'), 2, 'after', null, true); await settle();
  assert.equal(w.asked.length, 3);
  assert.equal((w.asked[2].match(/声音小点/gu) ?? []).length, 1, 'the user\'s own line before, once; not the visitor\'s');
});

test('another character while it is asked, a tap from another window, the same reply twice, a card of the line before', async () => {
  const w = world();
  void w.proposals.hear(w.proposals.beginTurn('声音小点').ticket, 1, 'r1');
  w.proposals.invalidate(); w.waiting[0](LESS); await settle();
  assert.deepEqual(w.cards, []);
  const { ticket } = w.proposals.beginTurn('声音小点'), hearing = w.proposals.hear(ticket, 1, 'r2');
  w.waiting[1](LESS);
  const card = (await hearing)!;
  await assert.rejects(w.proposals.choose(2, { proposalId: card.proposalId, choiceId: 'c0' }));
  assert.equal(await w.proposals.hear(ticket, 1, 'r2'), null);
  assert.equal(w.asked.length, 2, 'the same reply asks once');
  w.proposals.beginTurn('嗯');
  await w.proposals.choose(1, { proposalId: card.proposalId, choiceId: 'c0' });
  assert.deepEqual(w.applied, []);
});

test('the day\'s limit, and an account that fails', async () => {
  const w = world({ ask: async () => '{"id":null}' }), most = SHE_HEARS_KNOBS.callsPerDay;
  for (let n = 0; n < most + 5; n++) await w.proposals.hear(w.proposals.beginTurn('声音小点').ticket, 1, 'r');
  assert.deepEqual([w.notes.filter(note => note === 'none').length, w.notes.filter(note => note === 'capped').length], [most, 5]);
  w.nextDay(); await w.proposals.hear(w.proposals.beginTurn('声音小点').ticket, 1, 'r');
  assert.equal(w.notes.at(-1), 'none');
  const failing = world({ ask: async () => { throw new Error('usage limit'); } });
  assert.equal(await failing.proposals.hear(failing.proposals.beginTurn('声音小点').ticket, 1, 'r'), null);
  assert.deepEqual([failing.cards, failing.notes], [[], ['failed']]);
});
