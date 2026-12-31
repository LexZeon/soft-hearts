// A reminder of the user's is always said in the end (docs/claude/2026-12-26-small-before-package.md). The real moments host, reminder store,
// inner loop and gate on a fake clock, as tests/reminder-while-claude-is-out.test.ts; every word here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { formatVisionPresentation } from '../shared/senses';
import { reminderRig } from './helpers/reminder-rig';

const PLAIN = '到点了，你让我提醒你：关火';
type Rig = Awaited<ReturnType<typeof reminderRig>>;
/** `minutes` of the app running, every line shown as soon as it is offered. */
async function run(r: Rig, minutes: number, said: string[]) {
  for (let second = 0; second < minutes * 60; second++) {
    await r.tick();
    for (const message of r.offered.splice(0)) { said.push(message.text); await r.loop.ack(message.id); }
  }
}

for (const [name, text] of Object.entries({ 'an answer nobody can read': 'none', 'an action that does not exist': '{"action":"silent"}', 'an empty answer': '' }))
  test(`${name} is no answer: said there and then in this computer's words`, async () => {
    const r = await reminderRig(async () => ({ text })), said: string[] = [];
    const id = r.remind('关火', 1);
    await run(r, 2, said);
    assert.deepEqual([r.asked(), said, r.store.stateOf(id)], [1, [PLAIN], 'fired']);
  });

test('she chooses to say nothing: asked again a moment later, and on the last try it is said without asking, within two minutes', async () => {
  const r = await reminderRig(async () => ({ text: '{"action":"none"}' })), said: string[] = [];
  const id = r.remind('关火', 1);
  await run(r, 1.25, said); // due after one minute
  assert.deepEqual([r.asked(), said, r.store.stateOf(id)], [1, [], 'due'], 'her choice puts it off');
  await run(r, 1.75, said);
  assert.deepEqual([r.asked(), said, r.store.stateOf(id)], [2, [said[0]], 'fired']);
  assert.match(said[0]!, /你让我提醒你：关火$/u);
  await run(r, 30, said);
  assert.equal(said.length, 1, 'once');
});

test('the last line never reaches the screen: it keeps trying and is not written off', async () => {
  const r = await reminderRig(async () => ({ text: '{"action":"none"}' }));
  const id = r.remind('关火', 1);
  for (let second = 0; second < 40 * 60; second++) await r.tick();
  assert.equal(r.store.stateOf(id), 'due');
  assert.ok(r.offered.length > 2 && r.offered.every(message => message.text.endsWith('你让我提醒你：关火')));
  assert.equal(r.asked(), 2);
});

test('the bubble and the chat page call it a reminder, not something she wanted to say; her own line keeps its label', async () => {
  const r = await reminderRig(async () => ({ text: '{"action":"speak","text":"该关火啦"}' }));
  r.remind('关火', 1);
  for (let second = 0; second < 90 && !r.offered.length; second++) await r.tick();
  assert.equal(formatVisionPresentation(r.offered[0]!), '主动 · 提醒\n该关火啦');
  await r.loop.ack(r.offered[0]!.id);
  r.offered.length = 0;
  r.loop.offerOpportunity({ id: 'own', kind: 'speech', at: r.state.now, until: r.state.now + 1000 }, 'mood');
  for (let second = 0; second < 5 && !r.offered.length; second++) await r.tick();
  assert.equal(formatVisionPresentation(r.offered[0]!), '主动 · 自己想说的\n该关火啦');
  assert.throws(() => formatVisionPresentation({ ...r.offered[0]!, origin: { ...r.offered[0]!.origin, labels: ['别的'] } }), 'no other label passes');
});

test('one of her own alarms may still be dropped after its tries', async () => {
  const r = await reminderRig();
  const id = r.store.addHer('gene', { note: '看看晚霞', at: r.state.now + 60_000, on: null, talk: null }, r.state.now)!.id;
  for (let i = 0; i < 3; i++) r.store.tried(id, r.state.now);
  assert.equal(r.store.stateOf(id), 'missed');
});

// The card's own-speech count set to 0 stops her speaking up, not what the user asked to be reminded of.
for (const quiet of [{ speechPerHour: 0 }, { speechWithoutReply: 0 }])
  test(`a card with ${Object.keys(quiet)[0]} 0: the user's reminder is said all the same, her own openings are not`, async () => {
    const parameters = { ...DEFAULT_MOOD_PARAMETERS, frequency: { ...DEFAULT_MOOD_PARAMETERS.frequency, ...quiet } };
    const r = await reminderRig(undefined, parameters), said: string[] = [];
    for (const focus of [undefined, 'mood'] as const) r.loop.offerOpportunity({ id: `own-${focus}`, kind: 'speech', at: r.state.now, until: r.state.now + 1000 }, focus);
    await run(r, 1, said);
    assert.deepEqual(said, [], 'she may still be asked for a look, never for a line');
    r.loop.cancel();
    const id = r.remind('关火', 1);
    await run(r, 2, said);
    assert.deepEqual([said, r.store.stateOf(id)], [['该关火啦'], 'fired']);
  });
