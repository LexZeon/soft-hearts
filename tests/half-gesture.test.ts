/**
 * 半个暗号 (docs/claude/2026-12-23-half-gesture.md): she holds out her half as you leave; when you come back she raises the same hand first.
 * Rules, the page's session and her host, with the real hands host and store in a throw-away folder. Default off: then nothing at all.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HALF_KNOBS, NO_SIGNS, closedOnce, halfClosedLine, halfManner, halfMarkOf, halfMarksLine, halfTemper, readOurSigns, settledSign, type HalfHer, type OurSigns } from '../shared/behaviors/hands/half';
import { emptyHandsLedger, forgetPromises, readHandsLedger } from '../shared/behaviors/hands/choose';
import { HAND_USES, NEUTRAL_HAND_STYLE } from '../shared/behaviors/hands/knobs';
import { readHandsEvent, type HandsEvent, type HandsOfferEvent } from '../shared/behaviors/hands/interface';
import { HandsSession } from '../shared/behaviors/hands/session';
import { OUR_GESTURES, ourThing, ourThingsText, readOurThing } from '../shared/initiative/our-things';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { PresenceJudge, backSentence } from '../shared/behaviors/user-activity/presence';
import { HandsHost } from '../electron/initiative/hands/host';
import { HandsStore } from '../electron/initiative/hands/store';
import { HalfGestureHost } from '../electron/initiative/hands/half';
import { OpeningHost } from '../electron/brain/opening-host';
import { halfGesture, setHalfGesture } from '../electron/wiring/half-gesture-handle-wiring';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';

const MIN = 60_000;
const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
const her = (mood: Partial<typeof usual> = {}, extra: Partial<HalfHer> = {}): HalfHer => ({ mood: { ...usual, ...mood }, low: false, personality: null, ...extra });

// ---------------------------------------------------------------- rules

test('her marker: the first one she wrote, only the three words; it never shows in the words the user sees', () => {
  assert.equal(halfMarkOf(['alarm|in=20m|note=x', ' Half-Five ']), 'high-five');
  assert.equal(halfMarkOf(['half-pinky', 'half-palm']), 'pinky');
  for (const none of [[], ['half'], ['constructor'], ['keep-place'], null, undefined]) assert.equal(halfMarkOf(none as never), null);
  const { text } = filterSpeechBeats('路上小心。⟪half-five⟫');
  assert.equal(text, '路上小心。');
  for (const language of ['zh-CN', 'en']) for (const word of ['half-five', 'half-pinky', 'half-palm']) assert.ok(halfMarksLine(null, language).includes(`⟪${word}⟫`));
  for (const [language, parting] of [['zh-CN', /你们分开时的小动作/u], ['en', /when the two of you part/u]] as const) assert.match(halfMarksLine(null, language), parting, 'what it is for, so a finished task is not waved off');
  assert.ok(!/应该|必须|不要|道别时就|every time|must|should/u.test(halfMarksLine('hold') + halfMarksLine('hold', 'en')), 'it says what they are, never when');
});

test('mood in: at her usual the plain numbers; missing you earlier and longer; close longer in your hand; sleepy lower and later', () => {
  const plain = halfManner('return', 'high-five', her());
  assert.deepEqual(plain, halfManner('return', 'high-five', { mood: null, low: false, personality: null }));
  assert.deepEqual([plain.delayMs, plain.waitMs, plain.closeMs, plain.low, plain.style], [HALF_KNOBS.delayMs.return, HALF_KNOBS.waitMs.return, HALF_KNOBS.closeMs, 0, NEUTRAL_HAND_STYLE]);
  const missing = halfManner('return', 'high-five', her({ M: 80 })), close = halfManner('return', 'high-five', her({ O: 90 })), sleepy = halfManner('return', 'high-five', her({ A: 0.7 }));
  assert.ok(missing.delayMs < plain.delayMs * 0.5 && missing.waitMs > plain.waitMs * 1.5);
  assert.ok(close.closeMs > plain.closeMs * 1.8);
  assert.ok(sleepy.delayMs > plain.delayMs * 1.7 && sleepy.low > 0.6 && sleepy.style.sleepy);
});

test('sad or cross: by her character. A clingy one still gives the same hand, lower; a proud one only a little finger; a wary one only a little finger too', () => {
  const low = (personality: HalfHer['personality']) => halfManner('return', 'high-five', her({}, { low: true, personality }));
  const clingy = low({ close: 3 }), proud = low({ playful: 3 }), wary = low({ cautious: 3 });
  assert.deepEqual([halfTemper({ close: 3 }), halfTemper({ playful: 3 }), halfTemper({ cautious: 3 }), halfTemper(null)], ['close', 'proud', 'wary', 'close']);
  assert.deepEqual([clingy.use, proud.use, wary.use], ['high-five', 'pinky', 'pinky']);
  for (const manner of [clingy, proud, wary]) assert.equal(manner.bye, null);
  assert.equal(halfManner('parting', 'high-five', her({}, { low: true })).bye, null, 'she does not wave you off while she is sad');
  assert.deepEqual([halfManner('parting', 'high-five', her()).bye, halfManner('parting', 'hold', her()).bye], ['wave', 'after']);
  for (const manner of [clingy, proud, wary]) assert.ok(manner.style.hesitant && manner.low >= 0.6 && manner.style.lively === 0);
});

test('the one of yours: only what you closed counts; it takes a few and a clear lead; stored strictly, forgotten with recording off', () => {
  let ours: OurSigns = NO_SIGNS;
  for (const use of ['pinky', 'high-five', 'high-five', 'high-five'] as const) ours = closedOnce(ours, use);
  assert.equal(settledSign(ours), null);
  ours = closedOnce(ours, 'high-five');
  assert.equal(settledSign(ours), 'high-five');
  for (let i = 0; i < 5; i++) ours = closedOnce(ours, 'hold');
  assert.equal(settledSign(ours), null, 'it may change slowly');
  assert.deepEqual(readOurSigns(JSON.parse(JSON.stringify(ours))), ours);
  for (const bad of [null, [], {}, { ...ours, open: { use: 'x', at: 1 } }, { ...ours, kept: '../x' }, { ...ours, signs: [{ reach: 'hold', answer: 'touch', when: 'parting', weight: -1 }] }]) assert.equal(readOurSigns(bad), null);
  const ledger = { ...emptyHandsLedger(), day: '2026-12-23', ours };
  assert.deepEqual(readHandsLedger(JSON.parse(JSON.stringify(ledger))), ledger);
  assert.equal(readHandsLedger({ ...ledger, ours: { broken: true } })!.ours, undefined, 'a broken one does not lose the rest');
  assert.equal(forgetPromises(ledger).ours, undefined);
  const plain = { ...emptyHandsLedger() };
  assert.equal(forgetPromises(plain), plain);
});

test('the page: an offer without `half` is read as before; with it, a touch of palms closes and goes back by itself after her time', () => {
  const plain: HandsOfferEvent = { type: 'offer', id: 'hands-1', use: 'hold', why: ['rest'], waitMs: 5000, style: NEUTRAL_HAND_STYLE };
  assert.deepEqual(readHandsEvent(plain), plain);
  assert.deepEqual(readHandsEvent({ ...plain, half: { closeMs: 1200, low: 0.5, extra: 1 } }), { ...plain, half: { closeMs: 1200, low: 0.5 } });
  for (const half of [null, {}, { closeMs: 90_000, low: 0 }, { closeMs: 900, low: 2 }, { closeMs: 900, low: 0, wave: 1 }]) assert.equal(readHandsEvent({ ...plain, half }), null);
  const s = new HandsSession({ id: 'hands-1', use: 'hold', waitMs: 5000, style: NEUTRAL_HAND_STYLE, half: { closeMs: 1200 } }, 0);
  const step = (now: number, touch = false) => s.step({ now, arrived: true, touch, far: false, blocked: false, stageIdle: false });
  step(0);
  assert.deepEqual(step(500, true), { commands: ['touch'], answers: ['taken'] });
  assert.equal(s.emoji(false), '🙌', 'palms, not a held hand');
  assert.deepEqual(step(1600), { commands: [], answers: [] });
  assert.deepEqual(step(1701), { commands: ['release'], answers: [] });
  const bye = new HandsSession({ id: 'hands-2', use: 'high-five', waitMs: 5000, style: NEUTRAL_HAND_STYLE, half: { closeMs: 800, wave: true } }, 0);
  const go = (now: number, touch = false, blocked = false) => bye.step({ now, arrived: true, touch, far: false, blocked, stageIdle: false }).commands;
  go(0); go(500, true);
  assert.deepEqual([go(1301), go(1500), go(1600, false, true), go(1700, false, true)], [['wave'], [], ['release'], []], 'a pat during the wave takes the hand back');
});

test('我们的小东西: one line naming the gesture, no count; the words are the ones her hands know', () => {
  assert.deepEqual([...OUR_GESTURES].sort(), [...HAND_USES].sort());
  const thing = ourThing({ id: 'ours-1', at: Date.UTC(2026, 11, 23), dir: 'gave', kind: 'our-gesture', name: 'high-five' })!;
  assert.match(ourThingsText([thing]), /- 我们的动作（击掌）\n/u);
  assert.equal(readOurThing({ ...thing, name: '<b>' }), null);
});

// ---------------------------------------------------------------- her host

function world(options: { on?: boolean; canRaise?: boolean; language?: string } = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'half-'));
  const set = { now: new Date(2026, 11, 23, 8, 30).getTime(), on: options.on ?? true, free: true, ready: true, recording: true, random: 0, mood: her(), presence: { presence: 'here' } as { presence: string; awayMinutes?: number; still?: true; talked?: true }, who: 'gene', things: new Set<string>(), refused: 'cannot' as 'cannot' | 'later' };
  let timers: { at: number; run: () => void }[] = [];
  const each: (() => void)[] = []; // what else the app's one-second clock runs, after her hand's tick
  const clock = () => set.now;
  const timing = { set: (run: () => void, ms: number) => { const t = { at: set.now + ms, run }; timers.push(t); return t; }, clear: (t: unknown) => { timers = timers.filter(x => x !== t); } };
  const sent: HandsEvent[] = [], moments: string[] = [], acts: string[] = [], journal: unknown[] = [], kept: string[] = [];
  const store = new HandsStore({ directory: () => directory });
  const hands: HandsHost = new HandsHost({ store, enabled: () => true, free: () => set.free, characterId: () => set.who, mood: () => null,
    send: event => { sent.push(event); if ((options.canRaise === false || set.refused === 'later') && event.type === 'offer') queueMicrotask(() => { hands.answer(true, { id: event.id, refused: set.refused }); hands.answer(true, { id: event.id, back: true }); }); return true; },
    moment: kind => { moments.push(kind); }, journal: entry => { journal.push(entry); }, recording: () => set.recording, clock, random: () => set.random, timers: timing });
  const half = new HalfGestureHost({ on: () => set.on, hands, store, characterId: () => set.who, her: () => set.mood, recording: () => set.recording, presence: () => set.presence,
    ready: () => set.ready, moment: kind => { moments.push(kind); }, act: id => { acts.push(id); }, language: () => options.language ?? 'zh-CN', clock, random: () => set.random, timers: timing,
    things: { keep: async (_id, use) => { kept.push(use); const id = `ours-${kept.length}`; set.things.add(id); return id; }, there: (_c, id) => set.things.has(id) } });
  // The ledger is read from disk: wait for it, however busy the machine is (never for a character while the switch is off: that read must not be asked for).
  const settle = async () => { if (set.on) await store.load(set.who); for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); await store.settled(); };
  const pass = async (ms: number) => { // the app's one-second clock and the timers, in order
    for (const end = set.now + ms; set.now < end;) {
      const next = Math.min(end, Math.floor(set.now / 1000) * 1000 + 1000, ...timers.map(t => Math.max(t.at, set.now + 1)));
      set.now = next;
      for (const t of timers.filter(x => x.at <= next)) { timers = timers.filter(x => x !== t); t.run(); }
      if (next % 1000 === 0) { half.tick(); for (const run of each) run(); }
      await settle();
    }
  };
  const offers = () => sent.filter((e): e is HandsOfferEvent => e.type === 'offer');
  const answer = async (outcome: 'taken' | 'not-taken') => { const id = offers().at(-1)!.id; hands.answer(true, { id, outcome }); hands.answer(true, { id, back: true }); await settle(); };
  /** Away for `minutes`, then your first move. */
  const comeBack = async (minutes: number) => { set.presence = { presence: 'away' }; await pass(3000); set.now += minutes * MIN; set.presence = { presence: 'back', awayMinutes: minutes }; await pass(3000); };
  /** Just back: the ask offers her hand, and she chooses it (I-309 B2). */
  const choose = async () => { assert.ok(half.reachLine(set.who), 'her hand is offered'); assert.equal(half.reach(), true); await pass(3000); };
  const file = () => { try { return readFileSync(path.join(directory, 'hands', 'gene.json'), 'utf8'); } catch { return ''; } };
  return { set, each, store, hands, half, sent, moments, acts, journal, kept, offers, answer, pass, settle, comeBack, choose, file, directory, close: () => { half.dispose(); hands.dispose(); rmSync(directory, { recursive: true, force: true }); } };
}

test('a day: she holds out her palm as you leave, you close it, she waves; in the evening the same hand first, wordless; closed again', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  w.half.replyDone(['half-five'], null);
  await w.pass(2000);
  const [first] = w.offers();
  assert.deepEqual([first.use, first.why, first.half], ['high-five', ['parting'], { closeMs: HALF_KNOBS.closeMs, low: 0, wave: true }], 'the hand she raised is the one that waves');
  await w.answer('taken');
  assert.deepEqual([w.moments, w.acts], [['half-parting'], []]);
  assert.equal(w.half.met(), false);
  await w.comeBack(9 * 60);
  assert.equal(w.offers().length, 1, 'nothing goes up by itself');
  assert.match(w.half.reachLine('gene'), /^用户离开了大约 9 小时，刚回来。之前你伸过手（击掌），你们合上了。选 reach/u);
  assert.equal(w.half.met(), false);
  await w.choose();
  assert.equal(w.half.reachLine('gene'), '', 'chosen once');
  assert.deepEqual([w.offers()[1].use, w.offers()[1].why], ['high-five', ['return']]);
  assert.equal(w.half.met(), true, 'the return is hers without a word');
  await w.answer('taken');
  assert.deepEqual([w.moments, w.acts], [['half-parting', 'half-return'], []]);
  assert.equal(w.offers()[1].half!.wave, undefined);
  assert.match(w.half.turnLine(null), /^刚才用户回来时，你把手举了起来，用户碰上了，你们击掌。\n你们分开时的小动作/u);
  assert.match(w.half.turnLine(null), /^刚才/u, 'that turn gave no reply: said again in the next');
  w.half.replyDone([], null);
  assert.doesNotMatch(w.half.turnLine(null), /刚才/u, 'told once');
  await w.comeBack(40);
  assert.equal(w.half.reachLine('gene'), '', 'this half is over: not offered again without a new parting');
});

test('nobody closed it: she takes her hand back; nothing is written, noted or said; the next return still offers it, once', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  w.half.replyDone(['half-pinky'], 'gene');
  await w.pass(2000);
  await w.answer('not-taken');
  assert.deepEqual([w.moments, w.journal, w.acts], [[], [], []]);
  assert.equal(w.store.ledger('gene')!.lastNotTakenAt, 0);
  await w.comeBack(200); await w.choose();
  await w.answer('not-taken');
  assert.deepEqual([w.offers().length, w.moments, w.journal, w.store.ours('gene').signs], [2, [], [], []]);
  assert.doesNotMatch(w.half.turnLine(null), /刚才/u);
});

test('how often she reached today is a fact she reads; a new day starts over', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  assert.doesNotMatch(w.half.turnLine(null), /今天伸过/u);
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  assert.match(w.half.turnLine(null), /今天伸过 1 次手了，上一次是 0 分钟前/u);
  w.set.now += 14 * MIN;
  assert.match(w.half.turnLine(null), /上一次是 14 分钟前/u);
  w.set.now += 24 * 60 * MIN;
  assert.doesNotMatch(w.half.turnLine(null), /今天伸过/u);
});

test('the ask about your return: not chosen, you are greeted as ever; chosen, nothing of hers is said over her hand', async t => {
  const walk = async (chosen: boolean) => {
    const w = world(); t.after(w.close); setHalfGesture(w.half); t.after(() => setHalfGesture(null));
    const greetings: number[] = [];
    const opening = new OpeningHost({ loop: {} as never, innerOn: () => true, developerMode: () => false, clock: () => w.set.now, releaseSpeech: () => {}, random: () => 0,
      presence: { view: () => halfGesture.presence({ ...w.set.presence, interrupt: 'yes', source: 'input' } as never),
        welcome: () => { if (halfGesture.met()) return false; greetings.push(w.set.now); return true; } } } as never);
    await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
    w.each.push(() => opening.tick());
    if (chosen) { w.set.presence = { presence: 'back', awayMinutes: 200 }; w.half.tick(); await w.settle(); assert.equal(w.half.reach(), true); }
    else { w.set.presence = { presence: 'away' }; await w.pass(3000); w.set.now += 200 * MIN; w.set.presence = { presence: 'back', awayMinutes: 200 }; }
    await w.pass(5000);
    return greetings.length;
  };
  assert.equal(await walk(false), 1);
  assert.equal(await walk(true), 0, 'never while her hand is out');
});

test('when it is not offered or does not go up: a short absence, a late ask, you stayed and kept talking, busy past the time, in a call', async t => {
  const short = world(); t.after(short.close);
  await short.pass(2000); short.half.replyDone(['half-five'], null); await short.pass(2000); await short.answer('taken');
  await short.comeBack(12);
  assert.equal(short.half.reachLine('gene'), '');
  await short.comeBack(50);
  assert.ok(short.half.reachLine('gene'), 'the half stays open over a short absence');
  const passed = world(); t.after(passed.close);
  await passed.pass(2000); passed.half.replyDone(['half-five'], null); await passed.pass(2000); await passed.answer('taken');
  await passed.comeBack(300); await passed.pass(HALF_KNOBS.offerMs);
  assert.deepEqual([passed.half.reachLine('gene'), passed.half.reach(), passed.offers().length], ['', false, 1]);
  const stayed = world(); t.after(stayed.close);
  await stayed.pass(2000); stayed.half.replyDone(['half-five'], null); await stayed.pass(2000); await stayed.answer('taken');
  await stayed.pass(11 * MIN); stayed.half.replyDone([], null);
  await stayed.comeBack(300);
  assert.equal(stayed.half.reachLine('gene'), '');
  const busy = world(); t.after(busy.close);
  await busy.pass(2000); busy.half.replyDone(['half-five'], null); await busy.pass(2000); await busy.answer('taken');
  await busy.comeBack(300); busy.set.free = false; busy.half.reach(); await busy.pass(HALF_KNOBS.tryMs.return + 3000); busy.set.free = true; await busy.pass(5000);
  assert.deepEqual([busy.offers().length, busy.half.met()], [1, false]);
  busy.set.ready = false; assert.equal(busy.half.turnLine(null), '');
});

test('the computer was off meanwhile: the app starts again and the ask still offers the hand she held out; an unrelated start does nothing', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-palm'], null); await w.pass(2000); await w.answer('taken');
  w.half.dispose(); w.hands.dispose(); await w.settle();
  const again = (now: number) => {
    const store = new HandsStore({ directory: () => w.directory }), asked: string[] = [];
    let at = now;
    const half = new HalfGestureHost({ on: () => true, store, hands: { offerHalf: ask => { asked.push(`${ask.when}:${ask.use}`); return true; }, cancel: () => {} }, characterId: () => 'gene', her: () => null, recording: () => true,
      presence: () => ({ presence: 'here' }), ready: () => true, moment: () => {}, clock: () => at, random: () => 0, timers: { set: () => null, clear: () => {} } });
    return { asked, run: async () => { for (let i = 0; i < 6; i++) { at += 1000; half.tick(); half.reach(); await store.load('gene'); await store.settled(); } } };
  };
  const evening = again(w.set.now + 9 * 60 * MIN); await evening.run();
  assert.deepEqual(evening.asked, ['return:hold']);
  const later = again(w.set.now + 12 * 60 * MIN); await later.run();
  assert.deepEqual(later.asked, [], 'once');
});

test('the one of yours: after a few it is in 我们的小东西 (no count), she may use it on a return with no parting before; deleting the line forgets it', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  for (let i = 0; i < 4; i++) { w.half.replyDone(['half-pinky'], null); await w.pass(2000); await w.answer('taken'); await w.pass(5000); }
  assert.deepEqual(w.kept, ['pinky'], 'kept once');
  assert.equal(w.store.ours('gene').kept, 'ours-1');
  assert.deepEqual(w.acts, Array(4).fill('goodbye-wave'), 'a pinky goes back first, then she waves');
  assert.match(w.half.turnLine(null), /你们两个常做的是拉钩。$/u);
  await w.comeBack(120); await w.choose(); await w.answer('taken');
  const n = w.offers().length;
  await w.comeBack(120); await w.choose();
  assert.deepEqual([w.offers().length, w.offers().at(-1)!.use], [n + 1, 'pinky']);
  w.set.things.clear();
  assert.doesNotMatch(w.half.turnLine(null), /常做的/u);
  assert.deepEqual(w.store.ours('gene'), NO_SIGNS);
  await w.settle(); assert.match(w.file(), /"signs":\[\],"open":null,"kept":null/u);
});

test('「允许记录」 off: remembered this run only, never on disk; turned off later: gone from the file and from memory', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  w.set.recording = false;
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  assert.equal(w.store.ours('gene').signs.length, 1);
  assert.doesNotMatch(w.file(), /ours|parting/u);
  w.set.recording = true;
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  assert.match(w.file(), /"ours"/u);
  assert.ok(w.store.ours('gene').signs[0].weight === 1, 'what was closed while it was off is not written down later');
  // Off again: the file keeps what the two of you do, and nobody reads it; what is closed meanwhile leaves the file as it is; on again it is all there.
  const kept = w.file(), signs = w.store.ours('gene', true);
  assert.equal(signs.signs.length, 1); w.set.recording = false;
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  assert.equal(w.file(), kept, 'off: the file is left alone');
  w.set.recording = true; assert.deepEqual(w.store.ours('gene', true), signs, 'on again: all of it, and nothing of what happened while it was off');
  await w.hands.eraseRecorded(); await w.settle();
  assert.doesNotMatch(w.file(), /ours|parting/u, 'the user asked for it to be deleted');
  assert.deepEqual(w.store.ours('gene'), NO_SIGNS);
  await w.store.forget('gene'); await w.settle();
  assert.deepEqual(readdirSync(path.join(w.directory, 'hands')), []);
});

test('a body whose hands cannot do it: a nod and a wink; the half stays open, so on your return, if she chooses, she nods again', async t => {
  const w = world({ canRaise: false }); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000);
  assert.deepEqual([w.acts, w.moments], [['nod', 'wink'], []]);
  await w.comeBack(60); await w.choose();
  assert.deepEqual(w.acts, ['nod', 'wink', 'nod', 'wink']);
});

test('what she kept to say while you were away waits until her hand is back, and is not spoken over it', async t => {
  const { halfGesture, setHalfGesture } = await import('../electron/wiring/half-gesture-handle-wiring');
  const w = world(); t.after(() => { setHalfGesture(null); w.close(); });
  const back = { presence: 'back', interrupt: 'yes', source: 'input', awayMinutes: 540 } as const;
  assert.equal(halfGesture.presence(back), back, 'no host yet');
  setHalfGesture(w.half);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000);
  assert.equal(halfGesture.presence(back), back, 'a parting holds nothing back');
  await w.answer('taken');
  w.set.presence = { presence: 'away' }; await w.pass(3000); w.set.now += 540 * MIN; w.set.presence = back;
  w.half.tick(); // the very second you are back
  assert.equal(halfGesture.presence(back), back, 'until she chooses, nothing is held back');
  await w.settle();
  assert.equal(halfGesture.reach(), true);
  assert.deepEqual(halfGesture.presence(back), { ...back, interrupt: 'no' });
  await w.pass(4000);
  assert.deepEqual([w.offers().length, halfGesture.presence(back)!.interrupt], [2, 'no']);
  await w.answer('not-taken');
  assert.equal(halfGesture.presence(back), back, 'her hand is back: she may say it now');
  assert.equal(halfGesture.presence(null), null);
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  w.set.presence = { presence: 'away' }; await w.pass(3000); w.set.now += 60 * MIN; w.set.presence = back; await w.pass(3000);
  w.half.reach(); await w.pass(3000);
  await w.pass(40_000); // a window that never says how it ended
  assert.equal(halfGesture.presence(back), back, 'never longer than one reach');
});

test('you worked at the keyboard all morning, then said goodbye: "busy" does not keep her hand down; being hidden or in a call does', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.set.free = false;
  w.half.replyDone(['half-five'], null); await w.pass(2000);
  assert.equal(w.offers().length, 1);
  await w.answer('taken');
  w.set.ready = false; w.half.replyDone(['half-five'], null); await w.pass(5000);
  assert.equal(w.offers().length, 1);
});

test('a hand taken back at once (a pat, a kiss, another character) is not a body that cannot: no nod, no wink', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(HALF_KNOBS.delayMs.parting);
  assert.equal(w.offers().length, 1);
  w.hands.answer(true, { id: w.offers()[0].id, outcome: 'interrupted' }); await w.settle();
  assert.deepEqual([w.acts, w.moments, w.half.stats.cannot], [[], [], 0]);
});

test('her window is not ready (the model still loading, a drag): asked again each second, no nod; never ready: no half left open and no count', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  w.set.refused = 'later';
  await w.comeBack(9 * 60); w.half.reach(); await w.pass(5000);
  assert.ok(w.offers().length >= 5 && w.half.met(), 'still trying, nothing said over it');
  w.set.refused = 'cannot'; await w.pass(2000);
  const n = w.offers().length; await w.pass(4000);
  assert.equal(w.offers().length, n, 'her hand is out: asked no more');
  await w.answer('taken');
  assert.deepEqual([w.moments, w.acts], [['half-parting', 'half-return'], []]);
  const never = world(); t.after(never.close); never.set.refused = 'later';
  await never.pass(2000); never.half.replyDone(['half-five'], null); await never.pass(HALF_KNOBS.tryMs.parting + 4000);
  assert.deepEqual([never.store.ours('gene').open, never.acts], [null, []]);
  assert.doesNotMatch(never.half.turnLine(null), /今天伸过/u, 'a hand that never moved is not counted');
  never.set.refused = 'cannot'; never.half.replyDone(['half-five'], null); await never.pass(2000); await never.answer('not-taken');
  never.set.refused = 'later'; await never.comeBack(60); never.half.reach(); await never.pass(HALF_KNOBS.tryMs.return + 4000);
  assert.deepEqual([never.half.met(), never.acts], [false, []]);
});

test('hours later it is not "just now": the parting is told as the last one, an old return is not brought up', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
  await w.comeBack(9 * 60); // she chose nothing
  assert.match(w.half.turnLine(null), /^上次分开时你把手伸在那儿，用户碰上了，你们击掌。\n/u);
  assert.equal(halfClosedLine({ use: 'hold', when: 'return' }, 'zh-CN', 60 * MIN), '');
  assert.match(halfClosedLine({ use: 'hold', when: 'parting' }, 'en', 60 * MIN), /^When you last parted/u);
});

test('switched off while her hand is out: within a second it comes down; nothing of hers is cancelled when no hand of this feature is out', async t => {
  const w = world(); t.after(w.close);
  const cancels = () => w.sent.filter(e => e.type === 'cancel').length;
  await w.pass(2000); w.set.on = false; await w.pass(3000);
  assert.equal(cancels(), 0);
  w.set.on = true; w.half.replyDone(['half-five'], null); await w.pass(2000);
  assert.equal(w.offers().length, 1);
  w.set.on = false; await w.pass(1000);
  assert.deepEqual([cancels(), w.moments, w.acts], [1, [], []]);
  await w.pass(5000);
  assert.equal(cancels(), 1, 'once');
  w.set.on = true; w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('not-taken');
  w.set.on = false; await w.pass(3000);
  assert.equal(cancels(), 1, 'already back by itself');
});

test('switched off while her hand is out: a touch then writes nothing', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000); w.half.replyDone(['half-five'], null); await w.pass(2000);
  w.set.on = false; await w.answer('taken'); await w.pass(3000);
  assert.deepEqual([w.moments, w.acts, w.store.ours('gene').signs, w.half.turnLine(null)], [[], [], [], '']);
});

test('off (the default): not one character in her prompt, no hand, no file, whatever she writes; someone else on stage is not her', async t => {
  const w = world({ on: false }); t.after(w.close);
  await w.pass(2000);
  assert.equal(w.half.turnLine(null), '');
  assert.equal(turnFactsText({ object: 'x', half: w.half.turnLine(null) }), turnFactsText({ object: 'x' }));
  w.half.replyDone(['half-five'], null); await w.pass(3000); await w.comeBack(300); assert.equal(w.half.reach(), false);
  assert.deepEqual([w.sent, w.moments, w.file(), w.half.met()], [[], [], '', false]);
  w.set.on = true;
  assert.equal(w.half.turnLine('another'), '');
  w.half.replyDone(['half-five'], 'another'); await w.pass(3000);
  assert.equal(w.offers().length, 0);
  assert.match(halfClosedLine({ use: 'hold', when: 'parting' }, 'en'), /touching palms/u);
});

// ---------------------------------------------------------------- I-309 review: every fact she is told stays true

test('how often she reached today is counted for each of the characters; another one in between does not reset it', async t => {
  const w = world(); t.after(w.close);
  const reach = async (who: string) => { w.set.who = who; await w.settle(); w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('not-taken'); await w.pass(2000); };
  await reach('gene'); await reach('mumi'); await reach('gene');
  assert.match(w.half.turnLine(null), /今天伸过 2 次/u);
});

for (const language of ['zh-CN', 'en']) for (const end of ['input', 'talk', 'locked', 'asleep']) {
  test(`still keyboard and mouse for forty minutes: ${end} (${language})`, async t => {
    const w = world({ language }); t.after(w.close);
    await w.settle();
    w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken');
    w.set.presence = { presence: 'away' }; await w.pass(3000); w.set.now += 40 * MIN;
    const judge = new PresenceJudge(), now = w.set.now;
    judge.tick({ now, idleSeconds: 2400, windowFocused: false, locked: end === 'locked', asleep: end === 'asleep' });
    judge.tick({ now: now + 1000, idleSeconds: end === 'talk' ? 2401 : 0, windowFocused: false, locked: false, asleep: false },
      null, false, end === 'talk' ? now + 1000 : null);
    const view = judge.judge(now + 1000, { switchOn: true, lastInteractionAt: null, activity: null, screenOn: false });
    w.set.presence = view; await w.pass(3000);
    w.set.presence = { presence: 'here' }; await w.pass(3000);
    const line = w.half.reachLine('gene');
    if (end === 'locked' || end === 'asleep') {
      assert.match(line, language === 'en' ? /^The user was away about 40 minutes and is just back\./u : /^用户离开了大约 40 分钟，刚回来。/u);
    } else {
      assert.doesNotMatch(line, /离开|刚回来|was away|just back/u);
      assert.equal(backSentence(view), end === 'talk' ? '用户有约 40 分钟没碰键盘和鼠标，刚又理你了。' : '用户有约 40 分钟没碰键盘和鼠标，刚又碰了。');
      assert.ok(line.startsWith(backSentence(view)), line);
    }
    assert.match(line, language === 'en' ? /a high five\), and they closed it\. reach:/u : /之前你伸过手（击掌），你们合上了。选 reach/u);
  });
}

test('an earlier closing is not told as this hand closing', async t => {
  const w = world(); t.after(w.close);
  await w.settle();
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('taken'); await w.pass(5000);
  w.half.replyDone(['half-pinky'], null); await w.pass(2000); await w.answer('not-taken');
  await w.comeBack(60);
  const line = w.half.reachLine('gene');
  assert.match(line, /之前你伸过手（拉钩）/u);
  assert.doesNotMatch(line, /合上|走的时候/u, 'the user may have left long after she held it out');
});

test('the app opening again is not "the user was away": only that it opened', async t => {
  const w = world(); t.after(w.close);
  await w.settle();
  w.half.replyDone(['half-palm'], null); await w.pass(2000); await w.answer('not-taken');
  w.set.now += 40 * MIN;
  const again = new HalfGestureHost({ on: () => true, store: w.store, hands: { offerHalf: () => true, cancel: () => {} }, characterId: () => 'gene', her: () => null, recording: () => true,
    presence: () => ({ presence: 'here' }), ready: () => true, moment: () => {}, language: () => 'zh-CN', clock: () => w.set.now });
  again.tick();
  const line = again.reachLine('gene');
  assert.match(line, /应用刚打开。之前你伸过手（碰手心）/u);
  assert.doesNotMatch(line, /用户离开|刚回来/u);
  again.dispose();
});

test('a hand that cannot go up is not one she held out', async t => {
  const w = world({ canRaise: false }); t.after(w.close);
  await w.settle();
  w.half.replyDone(['half-five'], null); await w.pass(3000);
  assert.deepEqual(w.acts, ['nod', 'wink']);
  assert.doesNotMatch(w.half.turnLine(null), /伸过/u);
});

test('the clock set back after a return her hand met: later greetings are not held back for the jump', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  w.half.replyDone(['half-five'], null);
  await w.pass(2000);
  await w.answer('taken');
  await w.comeBack(9 * 60);
  assert.equal(w.half.reach(), true, 'I-309: she chooses it'); await w.pass(2000);
  assert.equal(w.half.met(), true);
  assert.equal(w.half.meeting(), true);
  w.set.now -= 60 * MIN;
  assert.equal(w.half.met(), false);
  assert.equal(w.half.meeting(), false);
});

test('the clock set back after you came back: she is not told of that return for hours, nor of a hand held out in the future', async t => {
  const w = world(); t.after(w.close);
  await w.pass(2000);
  w.half.replyDone(['half-five'], null); await w.pass(2000); await w.answer('not-taken');
  await w.comeBack(9 * 60);
  assert.notEqual(w.half.reachLine('gene'), '');
  w.set.now -= 60 * MIN;
  assert.equal(w.half.reachLine('gene'), '');
  assert.equal(w.half.reach(), false);
  w.set.now -= 9 * 60 * MIN;
  assert.doesNotMatch(w.half.turnLine(null), /-\d/u);
});
