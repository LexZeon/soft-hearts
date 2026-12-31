/**
 * I-309 B20: whether she leaves a picture, and how many a day, is hers. In the one question that already asks for her line as
 * she hands something over, she is told what a picture is, how many she left today and when the last one was; one extra field of the same answer
 * says yes. No second call, no "one a day"; a runaway cap that says it is one. Real give host, store and inner loop; the model is a stand-in.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EMPTY_GIVE_LEDGER, notePicture, pictureAllowed, picturesToday, readGiveLedger, type GiveMood } from '../shared/behaviors/give/choose';
import { GIVE_KNOBS } from '../shared/behaviors/give/knobs';
import { givePictureText, splitPictureAnswer } from '../shared/behaviors/give/picture-choice';
import type { GiveEvent } from '../shared/behaviors/give/interface';
import { GiveHost } from '../electron/initiative/give/host';
import { OurThingsStore } from '../electron/initiative/give/store';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { CardLanguage } from '../shared/foundation/character-card';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const HOUR = 3_600_000, MINUTE = 60_000;
const DAY = new Date(2026, 11, 24, 9, 0).getTime();
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 2, 3]).toString('base64')}`;
const base = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const until = async (check: () => boolean, what: string) => { const end = Date.now() + 60_000; while (!check()) { if (Date.now() > end) assert.fail(`timed out waiting for ${what}`); await new Promise(resolve => setTimeout(resolve, 2)); } };

/** The whole way: her opening's yes (peek) → the inner loop's one question → her line shown → the stage → the picture. */
async function world(options: { longing?: number; language?: CardLanguage; herDay?: boolean } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-i309-picture-')); temps.push(dir);
  const state = { now: DAY, longing: options.longing ?? 85, special: false, here: true, localMinute: 15 * 60, answer: '{"action":"none"}' };
  const store = new OurThingsStore({ directory: () => dir }); await store.load('gene');
  const sent: GiveEvent[] = [], prompts: string[] = [], offered: string[] = [], days: unknown[] = [];
  const mood = (): GiveMood => ({ values: { ...base, O: 80 }, baseline: { ...base }, evidence: 1, longing: state.longing, A: 0.1 });
  const give = new GiveHost({ store, enabled: () => true, mood, user: () => ({ localMinute: state.localMinute, tired: false, stillMinutes: 5 }), specialDay: () => state.special, pictureHere: () => state.here,
    send: event => { sent.push(event); return true; }, moment: () => {}, recording: () => true, thumb: () => null, clock: () => state.now, random: () => 0, timers: { set: () => 0, clear: () => {} } });
  const surface = { waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const gate = new ProactiveSpeechGate(() => state.now); gate.setScope('g');
  const loop = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => true, expressions: () => true, canExpress: () => true, current: () => true, characterId: () => 'gene', gateScope: () => 'g',
    parameters: () => DEFAULT_MOOD_PARAMETERS, fatiguePhase: () => 'awake', random: () => 0,
    context: { localMinute: () => state.localMinute, persona: () => 'P', language: () => '', cardLanguage: () => options.language ?? 'zh-CN', mood: () => 'M', lastInteractionAt: () => null, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    ...(options.herDay ? { herDay: { begin: async () => ({ text: '【你的一天】多一个字段 "day"。', settle: async (fields: unknown) => { days.push(fields); } }) } } : {}),
    decide: async prompt => { prompts.push(prompt); return { text: state.answer }; },
    give: { peek: id => give.peek(id), promptLine: id => give.promptLine(id), delivered: (id, claim, text) => give.delivered(id, claim, text),
      picture: { ask: (id, language) => give.pictureAsk(id, language), answered: (id, raw) => give.answered(id, raw) } },
    realize: () => {}, releaseSpeech: () => {}, offer: message => { offered.push(message.id); }, cancelOffer: () => {},
    surface: () => surface as never, presentationIdentity: () => 'id',
    archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {},
  });
  let n = 0;
  /** One time she hands something over with this answer; the offer the stage got (null: nothing was said). */
  const hand = async (answer: string, focus: 'give' | 'mood' = 'give') => {
    state.answer = answer;
    if (focus === 'give') assert.ok(give.peek('gene'), 'she feels like it');
    const id = `cue-${++n}`, asked = prompts.length, before = sent.filter(e => e.type === 'offer').length;
    assert.equal(loop.loop.offerOpportunity({ id, kind: 'speech', at: state.now, until: state.now + 3_000 }, focus), true);
    await until(() => prompts.length > asked && (offered.includes(id) || !loop.loop.busy), 'her answer');
    if (!offered.includes(id)) return null;
    assert.equal(await loop.loop.ack(id), true);
    if (focus !== 'give') return null;
    await until(() => sent.filter(e => e.type === 'offer').length > before, 'the offer');
    return sent.filter((e): e is Extract<GiveEvent, { type: 'offer' }> => e.type === 'offer').at(-1)!;
  };
  /** The stage's picture for this offer, then it is over. */
  const shoot = async (id: string) => { const kept = await give.picture(true, { id, png: PNG }); give.answer(true, { id, outcome: 'taken' }); await store.idle(); return kept; };
  /** Hours later, as fresh as the first time (how often she hands things over is tests/give-willing.test.ts's). */
  const later = async (ms: number) => { state.now += ms; await store.setLedger('gene', { ...store.ledger('gene')!, offers: 0, bar: 0 }); };
  return { state, give, store, sent, prompts, days, hand, shoot, later, dispose: () => { loop.loop.dispose(); gate.dispose(); give.dispose(); } };
}
const YES = '{"action":"speak","text":"给你，留张纪念。","picture":true}', NO = '{"action":"speak","text":"给你，别饿着。"}';
const lastPrompt = (w: { prompts: string[] }) => w.prompts.at(-1)!;

test('she says yes three times in one day and three pictures are kept; each time she is told how many and when', async () => {
  const w = await world();
  const told: string[] = [];
  for (let i = 0; i < 3; i++) {
    const offer = await w.hand(YES);
    told.push(/今天你[^。]*。/u.exec(lastPrompt(w))![0]);
    assert.equal(offer!.capture, true, `picture ${i + 1}`);
    assert.equal(await w.shoot(offer!.id), true);
    await w.later(3 * HOUR);
  }
  assert.deepEqual(told, ['今天你还没留过。', '今天你留过 1 张，上一张是 09:00 留的。', '今天你留过 2 张，上一张是 12:00 留的。']);
  assert.equal(w.store.list('gene').filter(item => item.kind === 'picture').length, 3);
  assert.equal(w.prompts.length, 3, 'one question each: nothing is asked for the picture on its own');
  await w.later(18 * HOUR); // the next day at 12:00
  await w.hand(NO);
  assert.match(lastPrompt(w), /今天你还没留过，上一张是 12 月 24 日留的。/u);
  w.dispose();
});

test('it is hers: without the field, or with anything but true, there is no picture, and her line and what she hands over are the same', async () => {
  const w = await world();
  for (const answer of [NO, '{"action":"speak","text":"给你。","picture":false}', '{"action":"speak","text":"给你。","picture":"true"}', '{"action":"speak","text":"给你。","picture":1}']) {
    const offer = await w.hand(answer);
    assert.ok(offer, `${answer}: her line stands`);
    assert.equal(offer.capture, false, answer);
    assert.equal(await w.shoot(offer.id), false, 'a picture nobody asked for is refused');
    await w.later(3 * HOUR);
  }
  assert.equal(w.store.list('gene').some(item => item.kind === 'picture'), false);
  assert.equal(await w.hand('{"action":"none","picture":true}'), null, 'she hands nothing over: nothing is taken either');
  assert.equal(w.give.current(), null);
  w.dispose();
});

test('a yes belongs to the one it was said for: the next one starts from no', async () => {
  const w = await world();
  assert.equal((await w.hand(YES))!.capture, true);
  w.give.cancel(); await w.later(3 * HOUR);
  assert.equal((await w.hand(NO))!.capture, false);
  w.dispose();
});

test('not asked: an ordinary moment, and out in full-screen Unbound (no picture can be taken there); a stray field then does what it always did', async () => {
  const ordinary = await world({ longing: 10 });
  const offer = await ordinary.hand(NO);
  assert.equal(offer!.capture, false);
  assert.doesNotMatch(lastPrompt(ordinary), /一张图|picture/u);
  assert.match(lastPrompt(ordinary), /不要加其他字段/u, 'the old format sentence, as it was');
  ordinary.give.cancel(); await ordinary.later(3 * HOUR);
  assert.equal(await ordinary.hand(YES), null, 'a field she was not told about is refused as before');
  ordinary.dispose();
  const out = await world(); out.state.here = false;
  assert.equal((await out.hand(NO))!.capture, false);
  assert.doesNotMatch(lastPrompt(out), /一张图/u);
  out.dispose();
  const mood = await world();
  await mood.hand('{"action":"none"}', 'mood');
  assert.doesNotMatch(lastPrompt(mood), /一张图/u, 'only while she hands something over');
  mood.dispose();
});

test('beside her day (I-287): both extra fields come out of the one answer', async () => {
  const w = await world({ herDay: true });
  const offer = await w.hand('{"action":"speak","text":"给你。","picture":true,"day":{"what":"x"}}');
  assert.equal(offer!.capture, true);
  assert.deepEqual(w.days, [{ day: { what: 'x' }, hasAway: false }]);
  assert.match(lastPrompt(w), /"day"[\s\S]*"picture": true/u);
  w.dispose();
});

test('the runaway cap: not a count she is held to, only where a fault stops; two copies of one picture are one', async () => {
  const w = await world();
  assert.ok(GIVE_KNOBS.picture.runawayPerDay >= 6, 'far above what a day of handing things over reaches');
  let ledger = EMPTY_GIVE_LEDGER;
  for (let i = 0; i < GIVE_KNOBS.picture.runawayPerDay; i++) { assert.equal(pictureAllowed(ledger, DAY + i * MINUTE), true, `picture ${i + 1}`); ledger = notePicture(ledger, DAY + i * MINUTE); }
  assert.equal(pictureAllowed(ledger, DAY + HOUR), false);
  assert.equal(pictureAllowed(ledger, DAY + 24 * HOUR), true, 'the next day');
  await w.store.setLedger('gene', ledger); w.state.now += HOUR;
  assert.equal((await w.hand(NO))!.capture, false);
  assert.doesNotMatch(lastPrompt(w), /一张图/u);
  w.give.cancel(); await w.later(24 * HOUR);
  const offer = (await w.hand(YES))!;
  const twice = await Promise.all([w.give.picture(true, { id: offer.id, png: PNG }), w.give.picture(true, { id: offer.id, png: PNG })]);
  assert.deepEqual(twice.sort(), [false, true]);
  assert.equal(picturesToday(w.store.ledger('gene')!, w.state.now), 1);
  w.dispose();
});

test('what she is told is true and says nothing about what to do; the English card has its own', async () => {
  const at = new Date(2026, 11, 24, 21, 40).getTime(), now = new Date(2026, 11, 24, 23, 50).getTime();
  assert.equal(givePictureText({ reason: 'late', today: 2, lastAt: at, now }),
    '【一张图】你把东西递过去的那一刻，应用能把你在屏幕上的样子存成一张图，和你说的这句话一起给用户看，收在「我们的小东西」里；中途被打断就没有这张图。今天你留过 2 张，上一张是 21:40 留的。要留，speak 的 JSON 里就多一个字段 "picture": true；没有这个字段就是不留。');
  assert.match(givePictureText({ reason: 'special-day', today: 0, lastAt: null, now }), /今天是用户告诉过你的特别的日子。今天你还没留过。/u);
  assert.match(givePictureText({ reason: 'late', today: 2, lastAt: at, now }, 'en'), /You have left 2 today; the last one was at 21:40\./u);
  assert.match(givePictureText({ reason: 'late', today: 0, lastAt: at, now: now + HOUR }, 'en'), /You have not left one today; the last one was on December 24\./u);
  assert.match(givePictureText({ reason: 'late', today: 1, lastAt: now + HOUR, now }), /今天你留过 1 张。/u, 'a clock set back: no time from the future');
  for (const reason of ['late', 'miss', 'special-day'] as const) for (const language of ['zh-CN', 'en'] as const)
    assert.doesNotMatch(givePictureText({ reason, today: 1, lastAt: at, now }, language), /(?<!特)别|不要|可以|一天|最多|偶尔|轻轻|对方|don't|should|sparingly|please/iu);
  const en = await world({ language: 'en' });
  await en.hand('{"action":"speak","text":"Here, for you.","picture":true}');
  assert.match(lastPrompt(en), /\[A picture\]/u); assert.doesNotMatch(lastPrompt(en), /【一张图】/u);
  en.dispose();
});

test('the field is taken out before the usual strict reading; anything that is not one object is left to it', () => {
  assert.deepEqual(splitPictureAnswer('```json\n{"action":"speak","text":"a","picture":true}\n```'), { decision: '{"action":"speak","text":"a"}', leave: true });
  for (const raw of ['', 'no', '[true]', '{"action":"speak"', '{"action":"speak","text":"a"}', 'x'.repeat(3_000)]) assert.deepEqual(splitPictureAnswer(raw), { decision: raw, leave: false });
});

test('the store: how many and when survive a restart; a file from before has only the day, and says one', () => {
  const kept = notePicture(notePicture(EMPTY_GIVE_LEDGER, DAY), DAY + HOUR);
  assert.deepEqual(readGiveLedger(JSON.parse(JSON.stringify(kept))).pictureAt, DAY + HOUR);
  assert.equal(picturesToday(readGiveLedger(JSON.parse(JSON.stringify(kept))), DAY + HOUR), 2);
  const old = readGiveLedger({ day: '2026-12-24', offers: 1, lastAt: DAY, bar: 0.3, pictureDay: '2026-12-24' });
  assert.equal(picturesToday(old, DAY + HOUR), 1); assert.equal(old.pictureAt, null);
  assert.equal(readGiveLedger({ pictureDay: null, pictures: 'x', pictureAt: -3 }).pictures, 0);
});
