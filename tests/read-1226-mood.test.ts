// What her fact lines say about how long ago and how many (2026-12-26): a harsh line just said is not told as long ago because an older,
// faded one is still on the books, and several snacks or pinches are not told as one (nor two pulls as "several").
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMoodEvent, createMoodState, DEFAULT_MOOD_PARAMETERS as P, getMoodSnapshot, type MoodState } from '../shared/foundation/mood';
import { HURT_KNOBS, hurtDepth, setHurtFeelings } from '../shared/foundation/mood-hurt';
import { hurtWords } from '../electron/mood/hurt-words';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { touchWords } from '../shared/behaviors/touch-response/words';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { contactsToTell, type HerContact } from '../shared/mood/her-state';
import type { MoodView } from '../shared/mood/mood-runtime';

const T0 = 1_800_000_000_000, MIN = 60_000;
const harsh = (state: MoodState, at: number, id: string) => applyMoodEvent(applyMoodEvent(state, { type: 'chat', id, reason: '收到用户聊天' }, at, P),
  { type: 'appraisal', id: `a-${id}`, responseTo: id, context: 'offense', delta: { C: 6, O: -4 }, reason: `重话${id}` }, at + 1000, P);

test('a harsh line after an older one has faded out of sight is told as just now; the depth still adds up', () => {
  setHurtFeelings(true);
  try {
    const first = harsh(createMoodState(T0, P), T0, 'one'), later = T0 + 65 * MIN, left = hurtDepth(first.hurt, later, P);
    assert.ok(left >= HURT_KNOBS.gone && left < HURT_KNOBS.show, `left ${left}`);
    const again = harsh(first, later, 'two'), hurt = getMoodSnapshot(again, later + 2000, P).hurt!;
    assert.equal(hurt.minutes, 0);
    assert.match(hurtWords(hurt), /^刚才的事/u);
    assert.ok(again.hurt!.depth > harsh(createMoodState(later - MIN, P), later, 'two').hurt!.depth, 'the faded one is still added');
    // One she still shows keeps its start.
    const near = harsh(first, T0 + 5 * MIN, 'three');
    assert.equal(near.hurt!.since, first.hurt!.since);
  } finally { setHurtFeelings(false); }
});

test('the words: several snacks and pinches are several, two pulls are two, a pat stays as it was', () => {
  assert.equal(touchWords([{ kind: 'food', count: 1 }]), '用户刚才喂了你一份点心。');
  assert.equal(touchWords([{ kind: 'food', count: 2 }]), '用户刚才喂了你两份点心。');
  assert.equal(touchWords([{ kind: 'food', count: 5 }], '草莓蛋糕'), '用户刚才喂了你好几份点心（这前后喂过草莓蛋糕）。');
  assert.equal(touchWords([{ kind: 'pinch', part: 'face', count: 2 }]), '用户刚才捏了你的脸两次。');
  assert.equal(touchWords([{ kind: 'pinch', part: 'hair', count: 3 }]), '用户刚才捏了你的头发好几次。');
  assert.equal(touchWords([{ kind: 'pat', count: 9 }]), '用户刚才摸了摸你的头。');
  assert.equal(touchWords([{ kind: 'pull', part: 'arm', count: 2, strength: 0.2 }]), '用户刚才拉了你的胳膊两次。');
  assert.equal(touchWords([{ kind: 'pull', part: 'arm', count: 3, strength: 0.2 }]), '用户刚才拉了你的胳膊好几次。');
});

function her() {
  let clock = T0;
  const view = { characterId: 'gene', expressions: true, revision: 1, token: 't', developerMode: false, parameters: { ...P }, gesture: null,
    snapshot: { values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, primary: 'calm', boredom: 0, longing: 0 }, fatigue: { phase: 'awake', A: 0.4 } } as unknown as MoodView;
  const mood: TouchMoodPort = { get: () => view, lift: () => true, touchAttention: () => false, touchFaceChanged: () => {} };
  const brain = new TouchBrain({ mood: () => mood, dispositions: () => deriveDispositions(null), clock: () => clock, random: () => 0.99,
    timers: { set: () => 1, clear: () => {} } });
  const act = (contact: HerContact) => { brain.moodPort.contacted!(contact, clock, 'gene', `s${clock}`); return { kind: contact, at: clock }; };
  // The chat turn as electron/mood/her-state-host.ts runs it: the mood note already names the last contact as the cause.
  const turn = (contact: { kind: HerContact; at: number }, persona: string) => brain.chatWords(contactsToTell(brain.untold([contact]), persona, clock));
  return { act, turn, wait: (ms: number) => { clock += ms; } };
}

test('her chat turn: three snacks are told as several even when her mood note names one; told ones are not counted again', () => {
  const note = '最近原因：接受一份点心';
  const one = her();
  assert.equal(one.turn(one.act('food'), note), '', 'a single one the mood note names is left to the note, as before');
  const many = her();
  many.act('food'); many.wait(4000); many.act('food'); many.wait(4000);
  assert.equal(many.turn(many.act('food'), note), '用户刚才喂了你好几份点心。');
  many.wait(4000);
  assert.equal(many.turn(many.act('food'), ''), '', 'only the one since the last turn: the plain contact words say it');
  // Further apart than one merge, still a moment ago.
  const apart = her();
  apart.act('food'); apart.wait(15_000);
  assert.equal(apart.turn(apart.act('food'), note), '用户刚才喂了你两份点心。');
});

test('a faded hurt lends neither its reason to the new line, and a named snack is not said to be one of the several', () => {
  setHurtFeelings(true);
  try {
    const first = harsh(createMoodState(T0, P), T0, 'one'), later = T0 + 65 * MIN;
    const next = applyMoodEvent(applyMoodEvent(first, { type: 'chat', id: 'two', reason: '收到用户聊天' }, later, P),
      { type: 'appraisal', id: 'a-two', responseTo: 'two', context: 'offense', delta: { C: 6, O: -4 }, reason: '' }, later + 1000, P);
    assert.equal(next.hurt!.cause, '');
  } finally { setHurtFeelings(false); }
  // The name is the last snack recognized within a minute; the several may all be later, unrecognized ones.
  assert.equal(touchWords([{ kind: 'food', count: 2 }], '草莓蛋糕'), '用户刚才喂了你两份点心（这前后喂过草莓蛋糕）。');
});
