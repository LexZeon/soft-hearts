// 话到嘴边 (shared/behaviors/nearly-said/, docs/claude/2026-12-25-more-fresh.md): what counts as putting it away, how she takes it, what is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseNearly, DraftWatch, herMoodNow, NEARLY_SAID, NEARLY_TURN_FACT, nearlyDrive, nearlyFactOf, nearlySaidOn, NearlyScript, parseNearlyFact, type NearlyFact, type NearlyManner } from '../shared/mood';
import { nearlySaidFact } from '../electron/mood';
import { earlyPageQuery, setEarlyOn } from '../shared/foundation/early-features';
import { boxChange, NearlySaidLink, watchBox } from '../src/brain/nearly-said-link';
import { herView, type Her } from './helpers/mood-body-view';
import { seeded } from './helpers/window-caught-run';

/** Writes `chars` characters over `seconds` from `at`, one key at a time; returns the time of the last key. */
const write = (w: { typed(n: number, t: number, how?: object): unknown }, at: number, chars: number, seconds: number, how?: object) => { for (let k = 1; k <= chars; k++) w.typed(k, at + seconds * (k - 1) / Math.max(1, chars - 1), how); return at + seconds; };

test('a sentence written and emptied, left empty: put away, once', () => {
  const w = new DraftWatch(), t = write(w, 0, 10, 6);
  assert.equal(w.typed(0, t + 1), true); assert.equal(w.settled(t + 3), null, 'not yet: you may only be putting it in other words');
  assert.deepEqual(w.settled(t + 1 + NEARLY_SAID.counts.settleS), { times: 1, long: false }); assert.equal(w.settled(t + 60), null);
});
test('a typo, a pasted line, a cut one, letters of an input method and a line that comes back otherwise are not', () => {
  const short = new DraftWatch(); write(short, 0, 3, 8); assert.equal(short.typed(0, 9), false); assert.equal(short.due, null);
  const pasted = new DraftWatch(); pasted.typed(60, 0); assert.equal(pasted.typed(0, 1.5), false);
  const cut = new DraftWatch(); write(cut, 0, 12, 6); assert.equal(cut.typed(0, 7, { cut: true }), false); assert.equal(cut.due, null);
  const pinyin = new DraftWatch(); write(pinyin, 0, 12, 6, { composing: true }); assert.equal(pinyin.typed(0, 7), false);
  const pause = new DraftWatch(); pause.typed(1, 0); pause.typed(2, 0.2); pause.typed(3, 0.3); pause.typed(4, 0.4); pause.typed(0, 0.8); assert.equal(pause.due, null, 'four keys in a second');
  const other = new DraftWatch(); write(other, 0, 10, 6); other.typed(0, 7); write(other, 9, 8, 3); assert.equal(other.settled(40), null); assert.equal(other.sent(41), false, 'only put in other words: nothing was held back');
});
test('a line pasted or dropped in and thrown away, however long it stood there, is not yours to say; what you write beside it is', () => {
  const stood = new DraftWatch(); stood.typed(60, 0, { pasted: true }); assert.equal(stood.typed(0, 30), false, 'read for half a minute, then thrown away'); assert.equal(stood.due, null);
  const beside = new DraftWatch(); beside.typed(60, 0, { pasted: true }); beside.typed(61, 5); beside.typed(62, 6); assert.equal(beside.typed(0, 12), false, 'two characters of yours');
  const yours = new DraftWatch(); yours.typed(20, 0, { pasted: true }); for (let k = 1; k <= 8; k++) yours.typed(20 + k, k); assert.equal(yours.typed(0, 10), true); assert.deepEqual(yours.settled(30), { times: 1, long: false });
  const fresh = new DraftWatch(); fresh.typed(20, 0, { pasted: true }); fresh.typed(0, 5); write(fresh, 6, 8, 5); assert.equal(fresh.typed(0, 12), true, 'the pasted one is gone with its box');
  const event = (inputType: string, isComposing = false) => boxChange({ inputType, isComposing } as InputEvent);
  assert.deepEqual(event('insertText'), { composing: false, cut: false, pasted: false }); assert.equal(event('insertCompositionText', true).composing, true); assert.equal(event('deleteByCut').cut, true); assert.equal(event('deleteByDrag').cut, true);
  for (const type of ['insertFromPaste', 'insertFromDrop', 'insertFromPasteAsQuotation']) assert.equal(event(type).pasted, true, type);
  assert.deepEqual(boxChange({} as InputEvent), { composing: false, cut: false, pasted: false }, 'an event of the page itself');
});
test('written and emptied twice, or a long one, is told as that; speaking within ten minutes is speaking after all', () => {
  const w = new DraftWatch(); write(w, 0, 50, 20); w.typed(0, 21); write(w, 23, 9, 5); assert.equal(w.typed(0, 29), true);
  const away = w.settled(29 + 8)!; assert.deepEqual(away, { times: 2, long: true }); assert.equal(nearlyFactOf(away), 'again'); assert.equal(nearlyFactOf({ times: 1, long: true }), 'long'); assert.equal(nearlyFactOf({ times: 1, long: false }), 'once');
  assert.equal(w.sent(37 + 599), true); assert.equal(w.sent(640), false, 'once');
  const late = new DraftWatch(); write(late, 0, 10, 6); late.typed(0, 7); late.settled(20); assert.equal(late.sent(20 + 601), false);
});

/** A clock with timers, and what the link told. */
function link(sees = true) {
  let now = 0; const timers: { at: number; run(): void }[] = [], cues: string[] = [], told: NearlyFact[] = [];
  const l = new NearlySaidLink({ now: () => now, later: (s, run) => { const one = { at: now + s, run }; timers.push(one); return () => { const i = timers.indexOf(one); if (i >= 0) timers.splice(i, 1); }; }, cue: c => { cues.push(c); return sees; }, tell: f => { told.push(f); } });
  const to = (t: number) => { for (;;) { const next = timers.filter(x => x.at <= t).sort((a, b) => a.at - b.at)[0]; if (!next) break; timers.splice(timers.indexOf(next), 1); now = next.at; next.run(); } now = t; };
  return { it: l, cues, told, timers, to, type(n: number, seconds: number, how?: object) { const from = now; for (let k = 1; k <= n; k++) { to(from + seconds * k / n); l.typed(k, how); } }, empty(how?: object) { l.typed(0, how); }, sent() { l.sent(); }, reset() { l.reset(); } };
}
test('the page: she looks at once, the host hears it only when it stayed empty, and then that you spoke after all', () => {
  const p = link(); p.type(10, 6); assert.deepEqual(p.cues, []); p.empty(); assert.deepEqual(p.cues, ['emptied']); assert.deepEqual(p.told, []);
  p.to(20); assert.deepEqual(p.told, ['once']); p.type(5, 2); assert.deepEqual(p.cues, ['emptied', 'over'], 'your next key ends her waiting'); p.sent(); assert.deepEqual(p.told, ['once', 'said']); assert.equal(p.timers.length, 0);
});
test('the page: what she did not see is told to nobody; another conversation forgets it', () => {
  const p = link(false); p.type(10, 6); p.empty(); p.to(30); p.type(4, 2); p.sent(); p.to(60); assert.deepEqual(p.told, []);
  const q = link(); q.type(10, 6); q.empty(); q.reset(); q.to(60); q.type(4, 2); q.sent(); assert.deepEqual(q.told, []);
  const r = link(); r.type(10, 6); r.empty(); r.to(20); r.reset(); r.type(4, 2); r.sent(); assert.deepEqual(r.told, ['once'], 'put away in one conversation, spoken in another: not "after all"');
});

test('T-1966: of two things you put away, only the ones she saw are counted', () => {
  const run = (first: boolean, second: boolean) => {
    const seen = [first, second]; let now = 0; let pending: { at: number; run(): void } | undefined; const told: NearlyFact[] = [];
    const l = new NearlySaidLink({ now: () => now, later: (s, f) => { pending = { at: now + s, run: f }; return () => { pending = undefined; }; }, cue: c => c === 'over' || seen.shift() === true, tell: f => { told.push(f); } });
    for (const start of [0, 7]) {
      for (let i = 0; i < 5; i++) { now = start + i; l.changing(i); l.typed(i + 1); }
      now = start + 5; l.changing(5); l.typed(0);
    }
    while (pending) { const one = pending; pending = undefined; now = one.at; one.run(); }
    return told;
  };
  assert.deepEqual(run(false, false), []);
  assert.deepEqual(run(true, true), ['again']);
  assert.deepEqual(run(true, false), ['once']);
  assert.deepEqual(run(false, true), ['once']);
});

test('what crosses to the host is one closed word; off, from another window or with anything beside it: nothing', () => {
  const told: string[] = []; let glad = 0; const hear = (value: unknown, hers = true) => nearlySaidFact(value, hers, text => { told.push(text); }, () => { glad++; return true; });
  assert.equal(nearlySaidOn(), false, 'off as shipped'); assert.equal(hear({ event: 'once' }), false);
  setEarlyOn(['nearly-said']);
  try {
    assert.equal(hear({ event: 'once' }, false), false);
    for (const bad of [null, 'once', { event: 'x' }, { event: 'once', text: '我想你了' }, ['once']]) { assert.equal(parseNearlyFact(bad), null); assert.equal(hear(bad), false); }
    assert.equal(told.length + glad, 0);
    hear({ event: 'long' }); assert.deepEqual(told, [NEARLY_TURN_FACT.long]); assert.equal(glad, 0, 'putting it away takes nothing from her mood');
    assert.equal(hear({ event: 'said' }), true); assert.equal(glad, 1); assert.equal(told.length, 1);
    assert.deepEqual(earlyPageQuery(), { early: 'nearly-said' }, 'her window hears that it is on (a row the page reads is never a live one)');
  } finally { setEarlyOn([]); }
});
test('what she is told is what happened: no order, no guess', () => {
  for (const text of Object.values(NEARLY_TURN_FACT)) { assert.match(text, /^用户刚才在输入框里写了.*没给你看。$/u); assert.doesNotMatch(text, /你可以|不要|别|应该|记得|问|也许|可能|想说/u); }
});

const USUAL = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
const share = (her: Her, character: Partial<typeof USUAL> = {}) => { const mood = herMoodNow(herView(her)), random = seeded(11), n: Record<NearlyManner, number> = { lean: 0, soft: 0, lower: 0 }; for (let k = 0; k < 600; k++) n[chooseNearly({ character: { ...USUAL, ...character }, mood }, random)]++; return n; };
test('who she is and how she feels: shy or tense her eyes go down; close, missing you or lively she comes nearer; at any card\'s own baseline the same', () => {
  const usual = share({}); for (const v of Object.values(usual)) assert.ok(v > 60, `all three happen: ${JSON.stringify(usual)}`);
  assert.deepEqual(share({ baseline: { D: 70, O: 30, C: 65 } }), usual);
  assert.ok(share({}, { shy: 95 }).lower > 1.8 * usual.lower); assert.ok(share({ values: { C: 90 } }).lower > 1.3 * usual.lower);
  assert.ok(share({}, { lively: 90, clingy: 90 }).lean > 1.6 * usual.lean); assert.ok(share({ values: { O: 95 }, M: 80 }).lean > 1.3 * usual.lean); assert.ok(share({}, { restrained: 95 }).lean < 0.6 * usual.lean);
  const drive = (her: Her) => nearlyDrive({ character: USUAL, mood: herMoodNow(herView(her)) }, () => 0.5);
  assert.equal(drive({}).size, 1); assert.equal(drive({}).wait, 1); assert.ok(drive({ M: 90 }).wait > 1.2 && drive({ M: 90 }).laterS! < 0.8 * drive({}).laterS!); assert.ok(drive({ A: 0.8 }).size < 0.8 && drive({ A: 0.8 }).wait < 0.75 && drive({ A: 0.8 }).laterS === null, 'sleepy she lets it be');
});

/** The scene on frames; `upTo` seconds; events by time. */
function scene(fps: number, on: (s: NearlyScript, t: number) => boolean | void, upTo = 50) {
  const s = new NearlyScript(() => 0.4), beats: string[] = [], at: number[] = []; const poses: number[][] = [];
  for (let k = 0; k <= upTo * fps; k++) { const t = k / fps, may = on(s, t) !== false; s.frame({ dt: k ? 1 / fps : 0, may, character: USUAL, mood: herMoodNow(herView()) }); if (beats.at(-1) !== s.beat) { beats.push(s.beat); at.push(t); } if (k % (fps / 30) === 0) poses.push(Object.values(s.pose)); }
  return { s, beats, at, poses };
}
test('the scene: she waits, takes it her way, goes back, looks once more; 30 and 60 frames a second agree', () => {
  const start = (s: NearlyScript, t: number) => { if (t === 0) s.emptied(); }, a = scene(60, start), b = scene(30, start);
  assert.deepEqual(a.beats, ['wait', a.s.manner, 'ease', 'idle', 'later', 'ease', 'idle']); assert.deepEqual(b.beats, a.beats);
  assert.ok(Math.max(...a.at.map((t, i) => Math.abs(t - b.at[i]!))) < 0.12);
  const worst = Math.max(...a.poses.map((p, i) => Math.max(...p.map((v, j) => Math.abs(v - (b.poses[i]?.[j] ?? 0)))))); assert.ok(worst < 0.12, `${worst}`);
});
test('your next key, or anything that takes her, ends it at once and without a jump; no second look then, and nothing is kept for later', () => {
  for (const end of ['key', 'taken'] as const) {
    let was: number[] | null = null, step = 0;
    const r = scene(60, (s, t) => { if (t === 0) s.emptied(); if (end === 'key' && Math.abs(t - 2) < 1e-6) s.over(); const now = Object.values(s.pose); if (was && t > 0.1) step = Math.max(step, ...now.map((v, i) => Math.abs(v - was![i]!))); was = now; return !(end === 'taken' && t >= 2 && t < 3); });
    assert.deepEqual(r.beats, ['wait', 'ease', 'idle'], end); assert.ok(r.at[1]! < 2.05); assert.ok(step < 0.06, `${end}: ${step}`);
  }
  const busy = scene(30, (s, t) => { if (t === 0) s.emptied(); return t > 1; }); assert.deepEqual(busy.beats, ['idle'], 'she was busy with something: she does not turn to it a second later');
});

test('the box emptied or filled by the app, not by you: what stood there is over, and a typo afterwards is not something you put away', () => {
  const page = new EventTarget(), box = { value: '' }, p = link();
  watchBox(p.it, page, () => box);
  const fire = (type: string, more: object = {}) => { const event = Object.assign(new Event(type), more); Object.defineProperty(event, 'target', { value: box }); page.dispatchEvent(event); };
  const set = (value: string, inputType = 'insertText') => { fire('beforeinput'); box.value = value; fire('input', { inputType }); };
  const write = (text: string, from: number) => { for (let k = 1; k <= text.length; k++) { p.to(from + k * 0.8); set(box.value.slice(0, k - 1) + text[k - 1]); } };
  write('今天有点想你了呀', 0);
  box.value = ''; // the look button sends it and empties the box: no event of the page
  p.to(20); set('a'); set('ab'); set('', 'deleteContentBackward'); p.to(60);
  assert.deepEqual(p.told, [], 'a typo after a sent line');
  box.value = '她没答上来时还给你的那一句'; // words given back after a failed reply
  p.to(61); set(box.value.slice(0, -1), 'deleteContentBackward'); p.to(66); set('', 'deleteContentBackward'); p.to(90);
  assert.deepEqual(p.told, [], 'she had them already');
  write('其实我有点难过', 91); p.to(99); set('', 'deleteContentBackward'); p.to(120);
  assert.deepEqual(p.told, ['once'], 'your own is still heard');
});
test('another character comes: what you had written to the one before is not told to her', () => {
  const p = link(); p.it.with('a'); p.type(10, 6); p.empty(); p.it.with('b'); p.it.with('b', true); p.to(60); p.type(4, 2); p.sent(); assert.deepEqual(p.told, []);
  const q = link(); q.it.with('a'); q.it.with('a'); q.type(10, 6); q.empty(); q.it.with('z', true); q.to(60); assert.deepEqual(q.told, ['once'], 'the same one, and a late answer to the first question changes nothing');
});
