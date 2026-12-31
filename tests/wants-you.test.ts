// I-312 她希望用户多陪陪自己: her own word (jealous / curious) in the mood engine, the texts she reads, and the fact of a hand on someone else.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { applyMoodEvent, applyMoodLift, createMoodState, DEFAULT_MOOD_PARAMETERS as P, getMoodSnapshot, restoreMoodState, serializeMoodState, type MoodEvent, type MoodState } from '../shared/foundation/mood';
import { offeredContexts, readContext, setWantsYou, wantsDepth, wantsGiveWay, wantsJudgeLine, WANTS_KNOBS } from '../shared/foundation/mood-wants';
import { companionRules } from '../shared/brain/companion-rules';
import { buildInnerLoopPrompt } from '../shared/initiative/inner-loop';
import { TouchedLog, withTouchedFact } from '../shared/behaviors/wants-you/touched';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';
import { missedHurt } from '../electron/brain/speak-only/second-read';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { chimeFactsBlock } from '../electron/brain/stage-chat/facts';
import { withWants, wantsYouSources } from '../electron/mood/wants-host';
import { wireWants } from '../electron/wiring/wants-you-wiring';

const T0 = 1_000_000_000_000, S = 1000;
afterEach(() => { setWantsYou(null); setHurtFeelings(false); wantsYouSources({ realer: () => false, danger: () => false }); });

let turn = 0;
/** The user says a line, and she answers with this tail. */
function said(state: MoodState, at: number, tail: Partial<Extract<MoodEvent, { type: 'appraisal' }>> = {}): MoodState {
  const id = `t${++turn}`;
  return applyMoodEvent(applyMoodEvent(state, { type: 'chat', id }, at), { type: 'appraisal', id: `a-${id}`, responseTo: id, delta: {}, ...tail }, at + 2 * S);
}
const pat = (state: MoodState, at: number, ms: number): MoodState => { let s = state; for (let t = 0; t < ms; t += 500) s = applyMoodEvent(s, { type: 'rua', id: `r${++turn}`, effectiveMs: 500 }, at + t); return s; };
const seen = (state: MoodState, at: number) => getMoodSnapshot(state, at).wants;

test('off: the word is no context, nothing is kept or saved, and every text is what it was', () => {
  setWantsYou(false);
  const rules = companionRules(), prompt = speakOnlyJudgePrompt({ userText: 'a', reply: 'b', moodNow: '', persona: '' });
  assert.ok(!rules.includes('多陪陪') && !prompt.includes('jealous'));
  assert.equal(readContext('jealous').context, 'jealous'); assert.equal(readContext('jealous').wants, undefined);
  const s = said(createMoodState(T0), T0 + S, { wants: 'jealous' });
  assert.equal(s.wants, undefined); assert.equal(seen(s, T0 + 4 * S), undefined); assert.equal('wants' in serializeMoodState({ ...s, wants: { kind: 'jealous', depth: 50, at: T0, since: T0, cause: '', coaxed: 0 } }), false);
  assert.equal(parseSpeakOnlyJudgment('{"context":"jealous","delta":{},"reason":"x","confidence":0.9}'), null);
});

test('on: one wish in her fixed texts, two more words to choose from, and not a word about when or how', () => {
  const before = { rules: companionRules(), prompt: speakOnlyJudgePrompt({ userText: 'a', reply: 'b', moodNow: '', persona: '' }) };
  setWantsYou(true);
  assert.equal(companionRules().replace('你也希望用户多陪陪你。', ''), before.rules); assert.equal(companionRules().length - before.rules.length, 11);
  assert.equal(speakOnlyJudgePrompt({ userText: 'a', reply: 'b', moodNow: '', persona: '' }).replace(wantsJudgeLine(), ''), before.prompt);
  assert.ok(!buildInnerLoopPrompt.toString().includes('jealous') && !companionRules({ why: true }).includes('吃醋'), 'she herself is never told of it');
  for (const why of [true, 'short', 'routed'] as const) assert.ok(companionRules({ why }).includes('2. 希望用户过得好。你也希望用户多陪陪你。'));
  assert.equal(offeredContexts(['neutral']), 'neutral/jealous/curious');
  assert.ok(buildInnerLoopPrompt({ cue: 'speech', allowSpeech: true, persona: 'x', mood: '', weights: P.weights, intensity: P.intensity, localMinute: 600, minutesSinceInteraction: 5, quiet: { asleep: false, drowsy: false, night: false, quiet: false } }).includes('你希望用户过得好。你也希望用户多陪陪你。'));
});

test('her tail and the reading after her reply both carry her word; it is no context of its own in the engine', () => {
  setWantsYou(true);
  const protocol = new MoodReplyProtocol(() => {});
  assert.ok(protocol.instruction().includes('fright/jealous/curious'));
  protocol.push(`嗯。\n${protocol.start}{"context":"jealous","delta":{"C":2},"reason":"用户夸别人","confidence":0.9,"gesture":"none"}${protocol.end}`);
  assert.deepEqual(protocol.finish(), { delta: { C: 2 }, context: 'neutral', reason: '用户夸别人', gesture: 'none', wants: 'jealous' });
  assert.equal(parseSpeakOnlyJudgment('{"context":"curious","delta":{},"reason":"x","confidence":0.9}')?.appraisal.wants, 'curious');
  // A joke that is a little sour is both: the word beside the context, not instead of it (one of three hers was read as "positive" only).
  const both = parseSpeakOnlyJudgment('{"context":"positive","wants":"jealous","delta":{"D":1},"reason":"x","confidence":0.9}')!.appraisal; assert.equal(both.context, 'positive'); assert.equal(both.wants, 'jealous');
  assert.equal('wants' in parseSpeakOnlyJudgment('{"context":"positive","wants":"angry","delta":{},"reason":"x","confidence":0.9}')!.appraisal, false);
  setWantsYou(false); assert.equal(parseSpeakOnlyJudgment('{"context":"positive","wants":"jealous","delta":{},"reason":"x","confidence":0.9}'), null, 'off: an unknown field costs the answer, as before'); setWantsYou(true);
  setHurtFeelings(true); // she said herself what it was: a second reading does not turn it into a hurt
  assert.equal(missedHurt({ context: 'neutral', wants: 'jealous' }, { context: 'disappointment', delta: { D: -3 } }), null);
  assert.ok(missedHurt({ context: 'neutral' }, { context: 'disappointment', delta: { D: -3 } }));
});

test('nothing without her own word: a name, a comparison or a hand elsewhere moves nothing here', () => {
  setWantsYou(true);
  let s = said(createMoodState(T0), T0 + S, { reason: '用户夸同事唱歌好听', delta: { C: 2, D: -2 } });
  s = said(s, T0 + 10 * S, { context: 'disappointment', delta: { D: -4 } });
  assert.equal(s.wants, undefined);
});

test('small and short as it comes; with the switch for truer feelings, more and for longer', () => {
  setWantsYou(true);
  const usual = said(createMoodState(T0), T0, { wants: 'jealous', delta: { C: 2 } }), more = said(createMoodState(T0), T0, { wants: 'jealous', wantsMore: true, delta: { C: 2 } });
  const v = seen(usual, T0 + 3 * S)!, m = seen(more, T0 + 3 * S)!;
  assert.ok(v.depth > 45 && v.depth < 65, String(v.depth)); assert.ok(m.depth > 1.2 * v.depth);
  assert.equal(seen(usual, T0 + 8 * 60 * S), undefined); assert.ok(seen(more, T0 + 20 * 60 * S)); assert.equal(seen(more, T0 + 40 * 60 * S), undefined);
  // The size is hers: what she gave it.
  assert.ok(seen(said(createMoodState(T0), T0, { wants: 'jealous', delta: { C: 5 } }), T0 + 3 * S)!.depth > v.depth + 10);
});

test('her numbers: closer, tenser and having waited make it deeper; at her baseline it is the design', () => {
  setWantsYou(true);
  const at = (change: (s: MoodState) => void) => { const s = createMoodState(T0); change(s); return said(s, T0, { wants: 'jealous' }).wants!.depth; };
  const base = at(() => {});
  assert.equal(Math.round(base), WANTS_KNOBS.jealous.base);
  assert.ok(at(s => { s.values.O = 90; }) > base * 1.1); assert.ok(at(s => { s.values.C = 80; }) > base * 1.1);
  assert.ok(at(s => { s.lastInteractionAt = T0 - 50 * 3600 * S; s.longing = 60; }) > base * 1.1, 'the message clears M: it is kept for her answer'); assert.ok(at(s => { s.values.O = 15; }) < base * 0.95);
});

test('coaxed: a short pat takes most of it, then closeness and ease come up a little; easier when she is close to you', () => {
  setWantsYou(true);
  const s = said(createMoodState(T0), T0, { wants: 'jealous', delta: { C: 2 } }), d0 = seen(s, T0 + 4 * S)!.depth;
  const one = pat(s, T0 + 4 * S, 1000); assert.ok(seen(one, T0 + 5 * S)!.depth < d0 - 12); assert.ok(seen(one, T0 + 5 * S)!.coaxed > 0.2);
  const four = pat(s, T0 + 4 * S, 4000), after = T0 + 8 * S, plain = pat(said(createMoodState(T0), T0, { delta: { C: 2 } }), T0 + 4 * S, 4000);
  assert.equal(seen(four, after)!.depth, 0); assert.ok(seen(four, after)!.eased! >= 0); assert.equal(seen(four, after + WANTS_KNOBS.easedMs + S), undefined);
  assert.ok(four.values.O > plain.values.O + 2 && four.values.E > plain.values.E + 3 && four.values.C < plain.values.C - 2);
  const close = createMoodState(T0); close.values.O = 90; const c = said(close, T0, { wants: 'jealous' }), f = said(createMoodState(T0), T0, { wants: 'jealous' });
  const drop = (x: MoodState) => { const a = wantsDepth(x.wants, T0 + 4 * S), y = pat(x, T0 + 4 * S, 1000); return a - wantsDepth(y.wants, T0 + 4500); };
  assert.ok(drop(c) > drop(f) * 1.1);
  // A warm word, a snack, a hug count too; faded by itself nothing is taken from her.
  assert.ok(seen(said(s, T0 + 20 * S, { context: 'support', delta: { O: 2 } }), T0 + 23 * S)!.depth < d0 - 20);
  assert.ok(applyMoodLift(s, { id: 'hug', delta: { O: 1 }, reason: '抱', hug: true }, T0 + 5 * S).wants!.depth < 10);
  const waited = restoreMoodState(serializeMoodState(s), T0 + 3600 * S); assert.equal(seen(waited, T0 + 3600 * S), undefined);
});

test('glad and a little sour in one breath: she is being made up with, not more jealous', () => {
  setWantsYou(true);
  const one = said(createMoodState(T0), T0 + S, { wants: 'jealous' }), before = seen(one, T0 + 20 * S)!;
  const glad = seen(said(one, T0 + 20 * S, { wants: 'jealous', context: 'positive', delta: { D: 2, O: 3 } }), T0 + 23 * S)!;
  assert.ok(glad.depth < before.depth - 15 && glad.coaxed > 0, `${before.depth} -> ${glad.depth}`);
  const flat = seen(said(createMoodState(T0), T0 + S, { wants: 'jealous', context: 'positive' }), T0 + 4 * S)!, happy = seen(said(createMoodState(T0), T0 + S, { wants: 'jealous', context: 'positive', delta: { O: 3 } }), T0 + 4 * S)!;
  assert.ok(happy.depth < flat.depth + 3, 'how glad she was is not how sour'); assert.equal(happy.coaxed, WANTS_KNOBS.glad); assert.equal(before.coaxed, 0);
  const curious = seen(said(createMoodState(T0), T0 + S, { wants: 'curious', context: 'positive', delta: { D: 3 } }), T0 + 4 * S)!; assert.ok(curious.depth > 60, 'gladly curious is as curious as before');
});

test('said again while it lasts: kept up, never deeper by the count, and the same one (no new beginning)', () => {
  setWantsYou(true);
  const a = said(createMoodState(T0), T0, { wants: 'jealous' }), b = said(a, T0 + 20 * S, { wants: 'jealous' });
  assert.equal(b.wants!.since, a.wants!.since); assert.ok(b.wants!.depth > wantsDepth(a.wants, T0 + 22 * S)); assert.ok(seen(b, T0 + 23 * S)!.said! > a.wants!.since); assert.equal(seen(a, T0 + 5 * S)!.said, undefined);
  // Four turns on the same person (half a minute each) ebb; before, three of them went 55, 60, 66.
  let s = a, last = a.wants!.depth; for (let k = 1; k <= 4; k++) { s = said(s, T0 + k * 30 * S, { wants: 'jealous' }); assert.ok(s.wants!.depth < last, `turn ${k}: ${s.wants!.depth}`); last = s.wants!.depth; }
  assert.ok(last > WANTS_KNOBS.gone);
  assert.ok(said(a, T0 + 20 * S, { wants: 'jealous', delta: { C: 6 } }).wants!.depth > a.wants!.depth, 'a bigger one is hers to give');
  assert.notEqual(said(a, T0 + 3600 * S, { wants: 'jealous' }).wants!.since, a.wants!.since);
});

test('half made up with, and she owns to it once more: what was coaxed stays coaxed', () => {
  setWantsYou(true);
  const s = said(createMoodState(T0), T0, { wants: 'jealous', delta: { C: 2 } }), half = pat(s, T0 + 4 * S, 1500), was = seen(half, T0 + 6 * S)!, again = seen(said(half, T0 + 6 * S, { wants: 'jealous', delta: { C: 2 } }), T0 + 9 * S)!;
  assert.ok(was.coaxed > 0.3 && was.coaxed < 0.9, String(was.coaxed)); assert.ok(again.coaxed >= was.coaxed, `${was.coaxed} -> ${again.coaxed}`); assert.ok(again.depth <= was.depth + 4, `${was.depth} -> ${again.depth}`);
});

test('curious: gone in under a minute, a small lift once you went on and she no longer is; unanswered it costs nothing', () => {
  setWantsYou(true);
  const s = said(createMoodState(T0), T0, { wants: 'curious' });
  assert.equal(seen(s, T0 + 3 * S)!.kind, 'curious'); assert.equal(seen(s, T0 + 60 * S), undefined);
  const plain = said(said(createMoodState(T0), T0), T0 + 90 * S), answered = said(s, T0 + 90 * S);
  assert.ok(answered.values.D > plain.values.D + 1); assert.equal(answered.wants, undefined);
  assert.equal(pat(s, T0 + 4 * S, 3000).wants!.kind, 'curious', 'nothing to coax');
});

test('wired before the safety part is made: it is read when asked, so her wish is seen, and a sign puts it away', () => {
  setWantsYou(true);
  const late: { safety?: { yielding(): unknown } } = {}, cards = { publicState: () => ({ cards: [{ id: 'her', realerEmotions: true }] }) };
  wireWants({ characterCards: cards, get safety() { return late.safety!; } });
  let sign: string | null = null; late.safety = { yielding: () => sign };
  const s = said(createMoodState(T0), T0 + S, { wants: 'jealous' });
  assert.ok(seen(s, T0 + 4 * S)); sign = 'danger'; assert.equal(seen(s, T0 + 4 * S), undefined);
  assert.equal((withWants({ type: 'appraisal', id: 'a', responseTo: 'b', delta: {}, wants: 'jealous' }, 'her') as { wantsMore?: true }).wantsMore, true);
});

test('the user is sad, or a danger sign: all of it is put away, and none is taken while the sign lasts', () => {
  setWantsYou(true);
  const s = said(createMoodState(T0), T0, { wants: 'jealous' });
  assert.equal(said(s, T0 + 10 * S, { context: 'concern' }).wants, undefined);
  let danger = true; wantsGiveWay(() => danger);
  assert.equal(seen(s, T0 + 3 * S), undefined); assert.equal(said(s, T0 + 10 * S, { wants: 'jealous' }).wants, undefined);
  danger = false; assert.ok(seen(s, T0 + 3 * S));
  wantsGiveWay(() => { throw new Error('not known'); }); assert.equal(seen(s, T0 + 3 * S), undefined);
});

test('the switch for truer feelings is read for the one who said it', () => {
  setWantsYou(true); wantsYouSources({ realer: id => id === 'her', danger: () => false });
  const event: MoodEvent = { type: 'appraisal', id: 'a', responseTo: 'b', delta: {}, wants: 'jealous' };
  assert.equal((withWants(event, 'her') as typeof event & { wantsMore?: true }).wantsMore, true); assert.equal('wantsMore' in withWants(event, 'other'), false);
});

test('kept over a restart, with its times; a broken one costs only itself', () => {
  setWantsYou(true);
  const s = said(createMoodState(T0), T0, { wants: 'jealous', reason: '用户说别人好' }), back = restoreMoodState(JSON.parse(JSON.stringify(serializeMoodState(s))), T0 + 30 * S);
  assert.deepEqual(back.wants, s.wants);
  assert.equal(restoreMoodState({ ...serializeMoodState(s), wants: { kind: 'jealous', depth: 'x' } }, T0 + 30 * S).wants, undefined);
});

test('a hand on someone else is one plain fact, told once to who stands beside her', () => {
  const log = new TouchedLog(), name = (id: string) => ({ a: '甲', b: '乙', c: '丙' })[id] ?? '';
  for (let t = 0; t < 5000; t += 500) log.note('a', 'pat', T0 + t);
  assert.equal(log.line('b', ['a', 'b'], name, T0 + 6000), '刚才，用户摸了甲的头。'); assert.equal(log.line('b', ['a', 'b'], name, T0 + 7000), '');
  assert.equal(log.line('a', ['a', 'b'], name, T0 + 7000), '', 'not about herself'); assert.equal(log.line('c', ['a', 'b'], name, T0 + 7000), '', 'she was not there');
  assert.equal(log.line('c', ['a', 'b', 'c'], name, T0 + 185_000), '大约 3 分钟前，用户摸了甲的头。'); assert.equal(log.line('c', ['a', 'c'], name, T0 + 600_000), '');
  log.note('a', 'hug', T0 + 60_000); assert.equal(log.line('b', ['a', 'b'], name, T0 + 61_000), '刚才，用户和甲抱了一下。');
  const facts = { self: 'b', selfName: '乙', present: [], recent: [], streak: 0, sinceUserMs: 0, userBusy: null, userAway: null };
  assert.ok(chimeFactsBlock({ ...facts, touched: '刚才，用户摸了甲的头。' }).includes('- 刚才，用户摸了甲的头。')); assert.ok(!chimeFactsBlock(facts).includes('摸了'));
  assert.equal(withTouchedFact(facts, () => 'x').touched, 'x');
  assert.equal('touched' in withTouchedFact({ ...facts, sinceUserMs: null }, () => '刚才，用户摸了她的头。'), false, 'with a guest there');
});
test('a time in the file that is later than the file itself (the clock was put back while the app was shut) is the moment it was saved: she is not jealous without end; everything else reads as it was', () => {
  setWantsYou(true); const HOUR = 3600 * S, s = said(createMoodState(T0), T0, { wants: 'jealous', reason: '用户说别人好' }), saved = serializeMoodState(s) as MoodState & { wants: NonNullable<MoodState['wants']> };
  const back = restoreMoodState({ ...saved, wants: { ...saved.wants, at: T0 + 5 * HOUR, since: T0 + 5 * HOUR, said: T0 + 6 * HOUR } }, T0);
  assert.deepEqual(back.wants, { ...s.wants, at: saved.updatedAt, since: saved.updatedAt, said: saved.updatedAt }); assert.equal(seen(back, T0 + 2 * HOUR), undefined, 'it fades from there');
  const eased = restoreMoodState({ ...saved, wants: { ...saved.wants, depth: 0, coaxed: 1, eased: T0 + 5 * HOUR } }, T0); assert.equal(eased.wants?.eased, saved.updatedAt); assert.equal(eased.wants?.at, s.wants!.at, 'what is right stays');
  assert.equal(restoreMoodState({ ...saved, wants: { ...saved.wants, at: 1e300 } }, T0).wants?.at, saved.updatedAt);
});
