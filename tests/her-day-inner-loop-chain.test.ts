// 她的一天 (I-287 step 1c): the whole chain with a fake model: the real host and source on a temporary folder -> the inner loop host -> the prompt the model gets -> the answer
// -> what is stored. With the switch off the prompt is byte for byte the one without her day.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { createInnerLoopSource } from '../electron/memory/her-day/inner-loop-source';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { FIRST, MIN, makeWorld, stamp } from './her-day-host-support';
import { world } from './her-day-support';

const flush = async () => { for (let i = 0; i < 40; i++) await new Promise(resolve => setImmediate(resolve)); };
const T0 = stamp('2026-12-10', '09:00');

async function run(knobs: HerDayKnobs, withSource: boolean, answer: string) {
  const w = makeWorld({ start: T0, knobs });
  w.tickAt(T0);
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 20 * MIN }];
  w.tickAt(T0 + 30 * MIN);
  await w.host.saveGeneratedWorld(FIRST, world());
  const now = 1_000_000;
  const gate = new ProactiveSpeechGate(() => now); gate.setScope('g');
  const prompts: string[] = [];
  const source = createInnerLoopSource(w.host);
  const host = createInnerLoopHost({
    gate, clock: () => now,
    setting: () => true, expressions: () => true, canExpress: () => true, current: () => true,
    characterId: () => FIRST, gateScope: () => 'g', parameters: () => DEFAULT_MOOD_PARAMETERS, fatiguePhase: () => 'awake',
    context: { localMinute: () => 15 * 60, persona: () => '你是 Gene。', language: () => '', mood: () => '平静。', lastInteractionAt: () => null, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    random: () => 0,
    decide: async prompt => { prompts.push(prompt); return { text: answer }; },
    realize: () => {}, releaseSpeech: () => {}, offer: () => {}, cancelOffer: () => {}, surface: () => null, presentationIdentity: () => 'id',
    archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {},
    ...(withSource ? { herDay: source } : {}),
  });
  host.loop.offerOpportunity({ id: 'cue', kind: 'motion', at: now, until: now + 3_000 });
  await flush(); await w.host.flush();
  const block = w.host.innerLoopView(FIRST)?.block ?? null;
  const out = { prompt: prompts[0], entries: w.host.core.store.days(FIRST).flatMap(d => d.entries), block, blockId: block?.id };
  host.loop.dispose(); gate.dispose(); w.cleanup();
  return out;
}

test('the switch off: the prompt the model gets is byte for byte the one without her day, and nothing is stored', async () => {
  const plain = await run(HER_DAY_KNOBS, false, '{"action":"look"}');
  const off = await run(HER_DAY_KNOBS, true, '{"action":"look"}');
  assert.ok(plain.prompt && plain.prompt.length > 100);
  assert.equal(off.prompt, plain.prompt);
  const stray = await run(HER_DAY_KNOBS, true, '{"action":"look","day":{"block":"s0900","text":"哼了首歌"}}');
  assert.deepEqual(stray.entries, []);
});

test('the switch on: the prompt carries the stretch and the format, and her line is stored as hers', async () => {
  const on: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
  const first = await run(on, true, '{"action":"look"}');
  assert.ok(first.prompt.includes('"day"'));
  assert.ok(first.prompt.includes('她的世界'));
  assert.ok(first.prompt.includes('除下面说明的字段外'), 'the format sentence names the exception');
  assert.ok(!first.prompt.includes('不要加其他字段'));
  const id = (first.prompt.match(/刚结束的一段：(\S+)/u) ?? [])[1];
  assert.ok(id, 'the stretch is named in the prompt');
  const written = await run(on, true, `{"action":"look","day":{"block":"${id}","text":"哼着歌，想着面包店的点心","uses":["w2"]}}`);
  assert.equal(written.entries.length, 1);
  assert.equal(written.entries[0].text, '哼着歌，想着面包店的点心');
  assert.equal(written.entries[0].source, 'inner-loop');
});
