// Codex T-1055 / T-1080 / T-1083 / T-1086 (docs/claude/2026-12-15-arm-gesture-capability.md): a body whose own skeleton has no head surface (a
// VRM on the engine's standard skeleton; here the synthetic VRM, nothing from a real model) gets "hand to cheek" and "V" from her reply: the beat is
// accepted by the full-screen player and counted, but the arm layer refuses the pose, so the hand never moves. A body with its own head (the public
// Gene) raises it. The real path: UnboundSpeechBeats → ShowcasePerformer → ProceduralGenerator → UnboundFigure → ArmReach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNBOUND_SPEECH_BEATS, speechBeatShowcase } from '../src/unbound/speech-beat-player';
import { ShowcasePerformer } from '../src/unbound/showcase/performer';
import { HandReceipts, armAbilityOf } from '../src/unbound/arm-ability';
import { ARM_GESTURE_POSES, ArmAbilityNotes, SPEECH_BEAT_ARM_POSES, armWordCan, armWordsCannot } from '../shared/unbound/arm-ability';
import { speechBeatAvailabilityLine, speechBeatSituationOf, unavailableBeatWords } from '../shared/behaviors/speech-beats/availability';
import { BeatSituation } from '../electron/unbound/beat-situation';
import { armsWords } from '../src/stage/ModelCapabilityPanel';
import { modelArmsLink } from '../src/wiring/model-arms-wiring';
import { laptopLens } from './helpers/unbound-peek';
import { geneFigure } from './helpers/unbound-gene';
import { apart, headlessFigure, playWord } from './helpers/arm-beat-run';

const HOME = { x: 0, z: -0.85 };

test('reproduced: on a standard skeleton without head vertices, cheek and V are accepted and counted while the hand never rises', { timeout: 120_000 }, async () => {
  for (const fps of [60, 30]) {
    for (const word of ['hand-cheek', 'v']) {
      const run = await playWord(await headlessFigure(), word, fps), without = await playWord(await headlessFigure(), word, fps, true);
      assert.deepEqual(run.played, [word], `${word} @${fps}: the player counts it`);
      assert.equal(run.up, 0, `${word} @${fps}: the arm layer never raised the hand`);
      assert.equal(apart(run.wrists, without.wrists), 0, `${word} @${fps}: the wrist is where it is without the hand goal, every frame`);
    }
    const v = await playWord(await headlessFigure(), 'v', fps);
    assert.ok(v.roll > 0.05, `V @${fps}: its head tilt still plays (${v.roll} rad)`);
  }
});

test('a body with its own head surface (the public Gene) raises the same hand for the same words', { timeout: 180_000 }, async () => {
  for (const word of ['hand-cheek', 'v']) {
    const { figure } = await geneFigure();
    const run = await playWord(figure, word, 60), without = await playWord((await geneFigure()).figure, word, 60, true);
    assert.deepEqual(run.played, [word]);
    assert.ok(run.up > 0.8, `${word}: hand up ${run.up}`);
    assert.ok(apart(run.wrists, without.wrists) > 0.3, `${word}: the wrist rises ${apart(run.wrists, without.wrists)} m`);
  }
});

// ── 2: the arm layer of the live figure answers per side and gesture pose; the page reports it, the host uses it for her turn's line only ──

test('the arm layer answers per side and pose: a headless standard skeleton waves but cannot reach its face; Gene can do every pose', { timeout: 180_000 }, async () => {
  const headless = armAbilityOf((await headlessFigure()).hands);
  for (const side of ['left', 'right'] as const) {
    assert.ok(headless[side].includes('wave-small') && headless[side].includes('wave-big'), `${side}: waving needs only the bones`);
    for (const pose of ['cheek', 'vsign', 'chin', 'mouth', 'tuck', 'heart', 'point'] as const) assert.equal(headless[side].includes(pose), false, `${side} ${pose}`);
  }
  assert.equal(armWordCan('hand-cheek', headless), 'cannot');
  assert.equal(armWordCan('v', headless), 'cannot');
  assert.deepEqual(armWordsCannot(headless), ['hand-cheek', 'v']);
  const gene = armAbilityOf((await geneFigure()).figure.hands);
  assert.deepEqual(gene.right, [...ARM_GESTURE_POSES]);
  assert.deepEqual(armWordsCannot(gene), []);
  assert.equal(armWordCan('v', null), 'unknown', 'no report: unknown');
  assert.equal(armWordCan('tilt', gene), 'unknown', 'a word that raises no hand by name');
});

test('the word → hand table matches what the performer asks of the arm layer for each word', () => {
  for (const [word, hand] of Object.entries(SPEECH_BEAT_ARM_POSES)) {
    const performer = new ShowcasePerformer(HOME, UNBOUND_SPEECH_BEATS.liveliness, 0.3, 'standing');
    performer.append([speechBeatShowcase(word as never)]);
    let seen: { side: string; pose: string } | null = null;
    for (let i = 0; i < 90 && !seen; i++) {
      const hands = performer.frame(1 / 60, laptopLens()).intent.hands;
      if (hands?.left) seen = { side: 'left', pose: hands.left.pose };
      if (hands?.right) seen = { side: 'right', pose: hands.right.pose };
    }
    assert.deepEqual(seen, hand, word);
  }
});

test('the page report is keyed by the model URL; the host uses it only for the model shown now (another model, or none: unknown)', () => {
  const notes = new ArmAbilityNotes(2);
  assert.equal(notes.take({ modelUrl: 'asset://a.vrm', left: ['wave-small'], right: ['wave-small', 'bogus'] }), false, 'a pose it does not know: not taken');
  assert.equal(notes.take({ modelUrl: '', left: [], right: [] }), false);
  assert.equal(notes.take({ modelUrl: 'asset://a.vrm', left: ['wave-small', 'wave-big'], right: ['wave-big', 'wave-small'] }), true);
  assert.deepEqual(notes.forModel('asset://a.vrm')?.right, ['wave-big', 'wave-small']);
  assert.equal(notes.forModel('asset://b.pmx'), null);
  assert.equal(notes.forModel(null), null);
  notes.take({ modelUrl: 'asset://b.pmx', left: [...ARM_GESTURE_POSES], right: [...ARM_GESTURE_POSES] });
  notes.take({ modelUrl: 'asset://c.pmx', left: [], right: [] });
  assert.equal(notes.forModel('asset://a.vrm'), null, 'only the last few are kept');
});

test('her turn\'s line names the arm words her arms cannot do on this model; unknown or able: the line is as before', () => {
  const base = { surface: 'full' as const, shown: true, view: null, armsHeld: false, inCall: false, card: { gesture: { enabled: true } } };
  const cannot = speechBeatSituationOf({ ...base, armsCannot: ['hand-cheek', 'v', 'tilt'] });
  assert.deepEqual(cannot.armsCannot, ['hand-cheek', 'v'], 'only arm words');
  assert.deepEqual(unavailableBeatWords(cannot), ['hand-cheek', 'v']);
  assert.match(speechBeatAvailabilityLine(cannot), /hand-cheek、v/);
  for (const armsCannot of [undefined, [], 'v']) {
    const before = speechBeatSituationOf({ ...base, armsCannot });
    assert.equal('armsCannot' in before, false);
    assert.equal(speechBeatAvailabilityLine(before), '');
  }
  // The host's reader: the report for the current model's URL, else nothing.
  const notes = new ArmAbilityNotes();
  notes.take({ modelUrl: 'asset://her.vrm', left: ['wave-small'], right: ['wave-small'] });
  let url = 'asset://her.vrm';
  const situation = new BeatSituation({ state: () => 'unbound', companionShown: () => true, view: () => null, asleep: () => false, armsHeld: () => false, inCall: () => false,
    arms: () => notes.forModel(url) });
  assert.deepEqual(situation.now().armsCannot, ['hand-cheek', 'v']);
  url = 'asset://another.pmx';
  assert.equal(situation.now().armsCannot, undefined, 'the model changed: unknown again');
});

test('the check-up page\'s gesture row says which gestures this model cannot do (nothing when it can, or when it is not known)', () => {
  // Codex T-1159, T-1162: each hand as the report says (tests/arm-check-up-words.test.ts has the rest), never "挥手照常".
  assert.equal(armsWords({ modelUrl: 'asset://her.vrm', left: ['wave-small', 'wave-big'], right: ['wave-small', 'wave-big'] }), '做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手能挥手');
  assert.match(armsWords({ modelUrl: 'asset://her.vrm', left: [], right: [] }), /^做不了手放脸边、比V（两只手都不行）。从骨骼看：左右手.*都做不了。这里只说边说边比划的手势/);
  assert.equal(armsWords({ modelUrl: 'asset://gene.pmx', left: [...ARM_GESTURE_POSES], right: [...ARM_GESTURE_POSES] }), '');
  assert.equal(armsWords(null), '');
  const told: unknown[] = [], kept: unknown[] = [], shown: unknown[] = [];
  const link = modelArmsLink({ keep: r => kept.push(r), panel: () => ({ setArms: r => { shown.push(r); } }), tell: r => told.push(r) });
  const report = { modelUrl: 'asset://her.vrm', left: [], right: [] };
  link(report); link(null);
  assert.deepEqual(kept, [report, null]); assert.deepEqual(shown, [report, null]); assert.deepEqual(told, [report], 'the host hears a model, never a null');
});

// ── 3: the hand's receipt comes from the arm layer that wrote (or refused), never from the beat being accepted ──

test('first-write receipts: a refused pose says refused from its first frame; a taken one says wrote only once its bones were written', () => {
  const r = new HandReceipts();
  assert.equal(r.get('right'), null);
  r.request('right', 'vsign', false);
  assert.deepEqual(r.get('right'), { pose: 'vsign', state: 'refused', serial: 1 });
  r.wrote('right', 'vsign');
  assert.equal(r.get('right')!.state, 'refused', 'a refused request is never turned into wrote');
  r.request('right', null, false);
  r.request('right', 'cheek', true);
  assert.equal(r.get('right')!.state, 'pending');
  r.wrote('right', 'vsign');
  assert.equal(r.get('right')!.state, 'pending', 'a hand easing down from another pose does not count');
  r.wrote('left', 'cheek');
  assert.equal(r.get('right')!.state, 'pending', 'the other hand does not count');
  r.wrote('right', 'cheek');
  assert.deepEqual(r.get('right'), { pose: 'cheek', state: 'wrote', serial: 2 });
  r.request('right', 'cheek', true);
  assert.equal(r.get('right')!.state, 'wrote', 'the same request goes on: still written');
  r.request('right', null, false);
  assert.equal(r.get('right')!.serial, 2, 'readable after the request ended');
  r.request('right', 'cheek', true);
  assert.deepEqual(r.get('right'), { pose: 'cheek', state: 'pending', serial: 3 }, 'the same pose asked again: a new receipt');
});

test('the figure\'s hand receipt for a beat: refused on the headless skeleton (the player still counts it), wrote on Gene', { timeout: 180_000 }, async () => {
  for (const word of ['hand-cheek', 'v']) {
    const headless = await headlessFigure(), run = await playWord(headless, word, 60);
    assert.deepEqual(run.played, [word], 'accepted: the player\'s record is acceptance, not motion');
    assert.deepEqual(headless.hands.receipts.get('right'), { pose: SPEECH_BEAT_ARM_POSES[word as 'v']!.pose, state: 'refused', serial: 1 });
    assert.equal(headless.hands.receipts.get('left'), null);
    const { figure } = await geneFigure();
    await playWord(figure, word, 60);
    assert.deepEqual(figure.hands.receipts.get('right'), { pose: SPEECH_BEAT_ARM_POSES[word as 'v']!.pose, state: 'wrote', serial: 1 });
  }
});

test('asking the arm layer what it can do changes nothing she does (Gene, 60 and 30 fps, frame for frame)', { timeout: 180_000 }, async () => {
  for (const fps of [60, 30]) {
    const quiet = await playWord((await geneFigure()).figure, 'v', fps);
    const asked = (await geneFigure()).figure;
    armAbilityOf(asked.hands);
    const run = await playWord(asked, 'v', fps);
    assert.equal(apart(run.wrists, quiet.wrists), 0, `@${fps}`);
  }
});
