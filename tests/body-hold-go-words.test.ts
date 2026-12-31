// I-279 (the plan's 「怎么改」4 and 「你会感觉到什么」3): in full-screen her turn's one short line names her "go where" words as unusable, with a
// reason, when her body's table says no to a walk her reply writes (column walk.reply): she is not told she may come and then stays put. A walk
// that waits, or one before which her own reach goes back, is not listed. And her next turn's position line no longer calls a hand "a game".
// Through the real pieces: the ledger, the turn's situation (electron/unbound/beat-situation.ts) and the turn's sentence (electron/brain/speech-beats/turn.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyHoldLedger, type BodyHoldBegin } from '../shared/actions';
import { BeatSituation, goNowOfBody } from '../electron/unbound/beat-situation';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { SPEECH_BEAT_GO_WORDS, SPEECH_BEAT_WORDS } from '../shared/behaviors/speech-beats/interface';
import { speechBeatAvailabilityLine, speechBeatSituationOf, unavailableGoWords } from '../shared/behaviors/speech-beats/availability';
import { GO_STAY_WHYS, goStayWhyOfBody } from '../shared/unbound/her-position';
import { GO_STAY_JOURNAL_WHYS } from '../shared/stage/journal-entries';

/** Her body with one thing holding it, and this turn's situation and sentence in full-screen (or the small window). */
function turnWith(hold: Omit<BodyHoldBegin, 'id'> | null, probes: { sleep?: boolean; pull?: boolean; game?: boolean; give?: boolean } = {}, surface: 'full' | 'window' = 'full') {
  const body = new BodyHoldLedger();
  for (const [kind, on] of Object.entries(probes)) body.probe(kind as 'sleep', () => on === true);
  if (hold) body.begin({ id: 'h', ...hold });
  const situation = new BeatSituation({
    state: () => (surface === 'full' ? 'unbound' : 'normal'), companionShown: () => true, view: () => null, asleep: () => probes.sleep === true,
    armsHeld: () => body.holds('game', 'give', 'hands'), inCall: () => false,
    body: () => body.ask('close', 'reply'), walkBody: () => body.ask('walk', 'reply'),
  }).now();
  const sentence = new SpeechBeatTurn(true, () => {}, situation).sentence();
  const last = sentence.split('\n').at(-1) ?? '';
  return { situation, sentence, line: last.startsWith('这一轮') ? last : '' }; // the availability line, or '' (none)
}

test('a reach you asked for is out (or you hold her hand): this turn\'s line names the go words as unusable, and why', () => {
  const t = turnWith({ kind: 'hands', source: 'user' });
  assert.equal(t.situation.goNow, 'hands');
  for (const word of SPEECH_BEAT_GO_WORDS) assert.ok(t.line.includes(word), `${word} is named`);
  assert.match(t.line, /^这一轮用不了：/);
  assert.ok(t.line.includes('（走动的词：你正伸着手或牵着手）'), t.line);
  assert.doesNotMatch(t.line, /应该|不要|别/, 'only "cannot now" and why: no telling her what to do');
  const body = new BodyHoldLedger(); body.begin({ id: 'x', kind: 'hands', source: 'own' }); body.took('x');
  assert.equal(goNowOfBody(body.ask('walk', 'reply')), 'hands', 'she holds your hand (her reach was taken): not now either');
});

test('only her own reach is out: the go words are not listed (her hand goes back first, then she walks)', () => {
  const t = turnWith({ kind: 'hands', source: 'own' });
  assert.equal(t.situation.goNow, undefined);
  for (const word of SPEECH_BEAT_GO_WORDS) assert.ok(!t.line.includes(word), `${word} not named`);
});

test('she is walking: not listed (a newer word of hers takes over)', () => {
  for (const source of ['reply', 'own'] as const) {
    const t = turnWith({ kind: 'walk', source });
    assert.equal(t.situation.goNow, undefined, source);
    assert.equal(t.line.includes('come-near'), false, source);
  }
});

test('every reason the table can give, in her words; a pull, a peek, a game, an offer', () => {
  assert.match(turnWith(null, { pull: true }).line, /（走动的词：用户正拉着你）/);
  assert.match(turnWith({ kind: 'peek', source: 'own' }).line, /（走动的词：你正凑近看或在亲亲抱抱）/);
  assert.match(turnWith({ kind: 'close', source: 'reply' }).line, /（走动的词：你正凑近看或在亲亲抱抱）/);
  assert.match(turnWith(null, { game: true }).line, /（走动的词：你们在猜拳）/);
  assert.match(turnWith(null, { give: true }).line, /（走动的词：你手里正拿着要给用户的东西）/);
  assert.equal(turnWith(null, { sleep: true }).line, '这一轮动作标记都用不了。', 'asleep: every word, go words included, as before');
  assert.equal(turnWith(null).line.includes('走动的词'), false, 'nothing holds her: nothing said');
});

test('the small window is as it was: it offers no go words, so it never names them', () => {
  const t = turnWith({ kind: 'hands', source: 'user' }, {}, 'window');
  assert.equal(t.situation.goNow, undefined);
  assert.equal(t.line.includes('come-near'), false);
  assert.deepEqual(unavailableGoWords(speechBeatSituationOf({ surface: 'window', shown: true, view: null, armsHeld: true, inCall: false, card: null, goNow: 'hands' })), []);
});

test('the line keeps its old shape for kiss / hug and joins the two reasons', () => {
  const s = speechBeatSituationOf({ surface: 'full', shown: true, view: null, armsHeld: true, inCall: false, card: null, closeNow: 'arms', closeByBody: true, goNow: 'game' });
  const line = speechBeatAvailabilityLine(s, [...SPEECH_BEAT_WORDS, ...SPEECH_BEAT_GO_WORDS]);
  assert.ok(line.endsWith('（kiss、hug：你们在玩，或你手里正拿着东西）（走动的词：你们在猜拳）。'), line);
});

test('her next turn\'s position line: a hand is a hand, an offer an offer, a touch a touch (no longer "you two were playing a game")', () => {
  assert.equal(goStayWhyOfBody('hands'), 'hands');
  assert.equal(goStayWhyOfBody('give'), 'giving');
  assert.equal(goStayWhyOfBody('touched'), 'touched');
  assert.equal(goStayWhyOfBody('game'), 'playing');
  assert.deepEqual([...GO_STAY_WHYS], [...GO_STAY_JOURNAL_WHYS], 'the journal knows the same words');
});
