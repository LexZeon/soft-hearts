/**
 * 捏脸力度 (I-256, docs/claude/2026-12-01-pinch-strength.md): how far the hand dragged from where it pressed (head widths on her face's plane,
 * linear from 0.04 to 0.5, largest during the pinch) goes only into scores she already has:
 *  - the soft layer measures it and says none while it is off;
 *  - while held it is looked at every 250 ms and told as a step (1 from 0.4, 2 from 0.7), each once; she picks her face again at each step and
 *    the stage eases to it, so the face on the screen, in the journal and in what she is told is one;
 *  - the release report carries it as a closed number the host cuts to 0–1; the pinch still rewards once, the same amount;
 *  - the chance to speak and the reactions' strength term read it; none or 0 is exactly as before; the journal row keeps it in tenths.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FEELS, defaultDeformKnobs, type DeformKnobs } from '../shared/stage/deform-tuning';
import { SoftLayer, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import type { PinchSpot } from '../src/stage/deform/tool';
import { deformModel } from './helpers/deform-model';
import { PINCH_STEPS, readPinchStrength, stepOf, stepStrength, strengthTenths } from '../shared/behaviors/touch-response/strength';
import { PINCH_DRAG, dragStrength } from '../shared/stage/pinch-drag';
import { PinchStepper } from '../src/mood/pinch-steps';
import { CheekPinchMotion } from '../src/mood/cheek-pinch-feedback';
import { pickTouchFace } from '../shared/behaviors/touch-response/face';
import { touchSpeechChance } from '../shared/behaviors/touch-response/speak';
import { TOUCH_FACES, TOUCH_RESPONSE_KNOBS } from '../shared/behaviors/touch-response/knobs';
import type { TouchSpeechInput } from '../shared/behaviors/touch-response/interface';
import type { ReactionNow } from '../shared/behaviors/reactions/interface';
import { deriveDispositions, type Dispositions } from '../shared/behaviors/reactions/dispositions';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { MoodHost } from '../electron/mood/mood';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import type { MoodCue, MoodValues } from '../shared/foundation/mood';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { MoodInput, MoodView } from '../shared/mood/mood-runtime';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { ENGLISH_JOURNAL_UI_COPY as JOURNAL_EN } from '../shared/foundation/ui-copy.journal.en';
import { HerOutTouch } from '../src/unbound/her/out-touch';
import { until } from './helpers/until';
import { stamped } from './helpers/stamped';

// ---------------------------------------------------------------- the closed number, the ruler and the steps

test('readPinchStrength: a finite number cut to 0–1 and kept to two decimals; anything else is none', () => {
  assert.equal(readPinchStrength(0.5), 0.5);
  assert.equal(readPinchStrength(0), 0);
  assert.equal(readPinchStrength(1), 1);
  assert.equal(readPinchStrength(1.7), 1);
  assert.equal(readPinchStrength(-3), 0);
  assert.equal(readPinchStrength(0.123456), 0.12);
  for (const bad of [NaN, Infinity, -Infinity, '0.5', null, undefined, {}, [], true, 10n]) assert.equal(readPinchStrength(bad), null, String(bad));
  assert.equal(strengthTenths(null), 0);
  assert.equal(strengthTenths(undefined), 0);
  assert.equal(strengthTenths(0.04), 0);
  assert.equal(strengthTenths(0.55), 6);
  assert.equal(strengthTenths(1), 10);
  assert.equal(strengthTenths(9), 10);
});

test('the ruler: 0 up to 0.04 head widths, linear to 1 at 0.5, both axes count, never more than 1; the steps are 0.4 and 0.7', () => {
  assert.equal(dragStrength(0, 0), 0);
  assert.equal(dragStrength(0.04, 0), 0, 'a shaking hand');
  assert.equal(dragStrength(0.02, 0.02), 0);
  assert.ok(Math.abs(dragStrength(0.27, 0) - 0.5) < 1e-9, 'half way');
  assert.ok(Math.abs(dragStrength(0, 0.27) - 0.5) < 1e-9, 'up and down count as much');
  assert.ok(Math.abs(dragStrength(0.3, 0.4) - 1) < 1e-9, 'the two axes together: 0.5 away');
  assert.equal(dragStrength(2, 2), 1);
  assert.equal(dragStrength(NaN, 0), 0);
  assert.deepEqual([PINCH_DRAG.still, PINCH_DRAG.full], [0.04, 0.5]);
  assert.deepEqual([...PINCH_STEPS], [0.4, 0.7]);
  assert.deepEqual([0, 0.39, 0.4, 0.69, 0.7, 1].map(stepOf), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([stepStrength(0), stepStrength(1), stepStrength(2)], [0, 0.4, 0.7]);
});

test('the stepper: looks every 250 ms, tells each step once and only upward, starts again with a new pinch; no reader, no number or a throw is no step', () => {
  let strength: number | null = 0;
  const stepper = new PinchStepper(() => strength);
  assert.equal(stepper.tick(0, 'a'), null, 'not dragged');
  strength = 0.5; assert.equal(stepper.tick(100, 'a'), null, 'too soon: looked 100 ms ago');
  assert.equal(stepper.tick(250, 'a'), 1);
  assert.equal(stepper.tick(500, 'a'), null, 'once');
  strength = 0.45; assert.equal(stepper.tick(750, 'a'), null);
  strength = 0.9; assert.equal(stepper.tick(1000, 'a'), 2);
  assert.equal(stepper.tick(1250, 'a'), null, 'once');
  strength = 0.2; assert.equal(stepper.tick(1500, 'a'), null, 'never back down');
  strength = 0.9; assert.equal(stepper.tick(1600, 'b'), 2, 'a new pinch starts again (its first look is at once)');
  const jump = new PinchStepper(() => 0.95); assert.equal(jump.tick(0, 'x'), 2, 'a fast drag goes straight to 2');
  assert.equal(jump.tick(300, 'x'), null);
  for (const odd of [null, NaN, 'x' as never, undefined as never]) assert.equal(new PinchStepper(() => odd).tick(0, 'a'), null);
  assert.equal(new PinchStepper(() => { throw new Error('gone'); }).tick(0, 'a'), null);
  assert.equal(new PinchStepper(undefined).tick(0, 'a'), null);
});

// ---------------------------------------------------------------- the soft layer measures it

const on = (changes: (t: DeformKnobs) => void = () => {}): DeformKnobs => { const t = defaultDeformKnobs(); t.enabled = true; changes(t); return t; };
const spotAt = (model: ReturnType<typeof deformModel>, side: 1 | -1): PinchSpot => { const { x, y } = model.onCanvas(model.cheek(side)); return { x, y, u: 0, v: 0, width: 100 }; };

function harness(fps: number, tuning: DeformKnobs | null = on()) {
  const model = deformModel('mmd'), layer = new SoftLayer(model.context);
  layer.configure(tuning);
  const frame = (over: Partial<SoftLayerFrame> = {}) => { model.root.updateMatrixWorld(true); layer.update({ dt: 1 / fps, view: model.view, pinch: null, ...over }); };
  for (let i = 0; i < fps; i++) frame();
  /** One pinch: pressed, dragged `x` (and `y`) head widths in a third of a second, held, let go (`back`: dragged out and then back to the press). */
  const pinch = (x: number, spot: PinchSpot, y = 0, back = false) => {
    const held = Math.round(fps * 0.8);
    for (let i = 1; i <= held; i++) {
      const out = Math.min(1, i / (fps / 3)), reach = back && i > held / 2 ? 0 : out;
      frame({ pinch: { pinching: true, x: x * reach, y: y * reach, spot } });
    }
    const at = layer.pinchStrength();
    frame({ pinch: { pinching: false, x: 0, y: 0 } });
    return at;
  };
  return { model, layer, frame, pinch };
}

test('the soft layer: strength is the hand\'s drag by the ruler: held still is 0, then linear to 1 at 0.5 head widths; the same at 30 and 60 fps, on every feel and amount', () => {
  const read = (fps: number, x: number, y = 0, tuning?: DeformKnobs) => { const h = harness(fps, tuning); return h.pinch(x, spotAt(h.model, 1), y); };
  for (const fps of [60, 30]) {
    assert.equal(read(fps, 0), 0, 'held without moving');
    assert.equal(read(fps, 0.03), 0, 'a shaking hand');
    assert.ok(Math.abs(read(fps, 0.1)! - dragStrength(0.1, 0)) < 1e-9);
    assert.ok(Math.abs(read(fps, 0.2)! - dragStrength(0.2, 0)) < 1e-9);
    assert.ok(Math.abs(read(fps, 0.3)! - dragStrength(0.3, 0)) < 1e-9);
    assert.equal(read(fps, 0.5), 1);
    assert.equal(read(fps, 1.2), 1, 'never more than 1');
    assert.ok(Math.abs(read(fps, 0, 0.3)! - dragStrength(0, 0.3)) < 1e-9, 'up and down count too');
  }
  for (const feel of ['real', 'soft', 'toon'] as const) for (const amount of [1, 0.4]) {
    const tuning = on(t => { Object.assign(t.grab, FEELS[feel]); t.grab.amount *= amount; });
    assert.ok(Math.abs(read(60, 0.3, 0, tuning)! - dragStrength(0.3, 0)) < 1e-9, `${feel} × ${amount}: the feel and the slider do not change it`);
  }
});

test('the soft layer: the largest of the pinch counts (back at the press it stays), and a new press starts again', () => {
  const h = harness(60), spot = spotAt(h.model, 1);
  assert.equal(h.pinch(0.3, spot, 0, true), dragStrength(0.3, 0), 'dragged out and back: still the farthest it went');
  for (let i = 0; i < 240; i++) h.frame(); // it rings out
  assert.equal(h.pinch(0.1, spotAt(h.model, -1)), dragStrength(0.1, 0), 'the next pinch reads its own');
});

test('the soft layer: off (the layer, or only the pinch tool) there is no strength, even right after a pinch while it was on; a press that took nothing is 0', () => {
  const live = harness(60);
  assert.equal(live.pinch(1.2, spotAt(live.model, 1)) !== null, true);
  live.layer.configure(null);
  assert.equal(live.layer.pinchStrength(), null, 'switched off: stale numbers are not given');
  live.layer.configure(on(t => { t.grab.enabled = false; }));
  assert.equal(live.layer.pinchStrength(), null, 'the pinch tool off');
  assert.equal(harness(60, null).layer.pinchStrength(), null);
  assert.equal(harness(60, defaultDeformKnobs()).layer.pinchStrength(), null, 'the master switch is off by default');
  // A press that is nowhere near a cheek takes nothing: no hold, strength 0 (the pinch then counts as before).
  const far = harness(60);
  assert.equal(far.pinch(1.2, { x: 5000, y: 5000, u: 0, v: 0, width: 100 }), 0);
});

test('the soft layer: her own 「试一下」 pull is no pinch: it adds nothing to the strength', () => {
  const h = harness(60);
  assert.equal(h.layer.tryOut('grab', 1), true);
  for (let i = 0; i < 40; i++) h.frame();
  assert.ok(h.layer.state().showing, 'she pulls her own cheek');
  assert.equal(h.layer.pinchStrength(), 0);
});


// ---------------------------------------------------------------- the scores she already has

const BASE: MoodValues = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const CALM: Dispositions = deriveDispositions(null);
const fixed = (r = 0.5) => () => r;
const now = (over: Partial<ReactionNow> = {}): ReactionNow => ({ characterId: 'gene', dispositions: CALM, mood: 'calm', sleepy: false, at: 1_000_000, recent: [], values: { ...BASE },
  baseline: { ...BASE }, evidence: 1, boredom: 0, longing: 0, A: 0.5, ...over });
const score = (pick: ReturnType<typeof pickTouchFace>, id: string) => pick.scores.find(item => item.id === id)!.score;

test('the face: no strength, 0 and a missing one score exactly as before; a harder pull raises 皱眼躲 and lowers the soft faces', () => {
  const plain = pickTouchFace('pinch', now(), { random: fixed() });
  const zero = pickTouchFace('pinch', now({ strength: 0 }), { random: fixed() });
  assert.deepEqual(zero.scores, plain.scores, 'strength 0 is no strength');
  assert.equal(plain.face, 'smile');
  let last = score(plain, 'wince');
  for (const strength of [0.25, 0.5, 0.75, 1]) {
    const pick = pickTouchFace('pinch', now({ strength }), { random: fixed() });
    assert.ok(score(pick, 'wince') > last, `${strength}`); last = score(pick, 'wince');
  }
  const hard = pickTouchFace('pinch', now({ strength: 1 }), { random: fixed() });
  assert.equal(hard.face, 'wince');
  assert.ok(score(hard, 'beam') < score(plain, 'beam') && score(hard, 'smile') < score(plain, 'smile'), 'the soft faces lose');
  assert.equal(score(hard, 'wince') - score(plain, 'wince'), TOUCH_FACES.wince.strength, 'by the face table\'s own number, nothing new');
  // The same for a click: strength is not read there unless it is given (clicks carry none).
  assert.deepEqual(pickTouchFace('click', now(), { random: fixed() }).scores, pickTouchFace('click', now({ strength: undefined }), { random: fixed() }).scores);
});

const speech = (over: Partial<TouchSpeechInput> = {}): TouchSpeechInput => ({ kind: 'pinch', part: 'face', count: 1, strength: 0, heldMs: 0, values: { ...BASE }, baseline: { ...BASE },
  evidence: 1, boredom: 0, longing: 0, dispositions: CALM, sleepy: false, asleep: false, sinceSpokeMs: null, ...over });

test('speak: a pinch with strength 0, none or odd is as before; a hard one raises the chance by the existing strength term', () => {
  const plain = touchSpeechChance(speech());
  assert.equal(plain.chance, TOUCH_RESPONSE_KNOBS.speak.base.pinch);
  assert.deepEqual(touchSpeechChance(speech({ strength: undefined as never })), plain);
  assert.deepEqual(touchSpeechChance(speech({ strength: NaN })), plain);
  const hard = touchSpeechChance(speech({ strength: 1 })), half = touchSpeechChance(speech({ strength: 0.5 }));
  assert.ok(hard.chance > half.chance && half.chance > plain.chance);
  assert.equal(hard.strength, TOUCH_RESPONSE_KNOBS.speak.strength);
  // Other kinds are untouched: a click ignores a strength it never carries; a pat and a snack stay silent.
  assert.equal(touchSpeechChance(speech({ kind: 'click', strength: 1 })).strength, 0);
  assert.equal(touchSpeechChance(speech({ kind: 'pat', strength: 1 })).chance, 0);
});

// ---------------------------------------------------------------- the brain: face, speech, journal

function brain(options: { values?: MoodValues; random?: number; expressions?: boolean | (() => boolean) } = {}) {
  let clock = 1_000_000;
  const timers: { at: number; run: () => void; id: number }[] = [];
  let serial = 0;
  const calls = { lifts: [] as unknown[], faces: 0, attention: [] as string[], journal: [] as any[], touched: [] as string[] };
  const view = (): MoodView => ({ characterId: 'gene', expressions: typeof options.expressions === 'function' ? options.expressions() : options.expressions ?? true, revision: 1, token: 't', developerMode: false, parameters: { ...DEFAULT_MOOD_PARAMETERS }, gesture: null,
    snapshot: { values: options.values ?? { ...BASE }, primary: 'calm', boredom: 0, longing: 0 }, fatigue: { phase: 'awake', A: 0.4 } } as unknown as MoodView);
  let ref: TouchBrain;
  const mood: TouchMoodPort = {
    get: view, lift: lift => { calls.lifts.push(lift); return true; },
    touchAttention: mode => { calls.attention.push(mode); return ref.claims({ id: 'cue', kind: 'speech', at: clock } as MoodCue); },
    touchFaceChanged: () => { calls.faces++; },
  };
  const b = new TouchBrain({ mood: () => mood, dispositions: () => CALM, clock: () => clock, random: fixed(options.random ?? 0.5),
    reactions: () => ({ touched: (event, _c, key) => { calls.touched.push(`${event}:${key}`); return { id: 'blush', level: 'light' }; } }),
    journal: row => { calls.journal.push(row); },
    timers: { set: (run, ms) => { const id = ++serial; timers.push({ at: clock + ms, run, id }); return id; }, clear: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } } });
  ref = b;
  const advance = (ms: number) => { clock += ms; for (;;) { timers.sort((x, y) => x.at - y.at); const due = timers[0]; if (!due || due.at > clock) break; timers.shift(); due.run(); } };
  return { b, calls, advance, at: () => clock };
}

/** One pinch as the host tells the brain: it begins, steps are crossed while it is held (each once), and its release is accepted (with a strength or without). */
function pinchOnce(h: ReturnType<typeof brain>, session: string, strength?: number, steps: (1 | 2)[] = []) {
  h.b.moodPort.started!('pinch', session, 'gene');
  const first = h.b.moodPort.face!('gene', h.at(), session)!;
  const shown: string[] = [first.face];
  for (const step of steps) { h.advance(250); h.b.moodPort.stepped!(session, step, 'gene'); shown.push(h.b.moodPort.face!('gene', h.at(), session)!.face); }
  h.advance(400);
  if (strength === undefined) h.b.moodPort.contacted!('pinch', h.at(), 'gene', session);
  else h.b.moodPort.contacted!('pinch', h.at(), 'gene', session, strength);
  const onScreen = h.b.moodPort.face!('gene', h.at(), session)?.face;
  h.advance(TOUCH_RESPONSE_KNOBS.decideAfterMs + 10);
  return { first, shown, onScreen, row: h.calls.journal.at(-1) };
}

test('brain: a pinch with no strength, 0, or a number that is none is exactly as before (face, row, random use)', () => {
  const reference = brain({ random: 0.5 }), want = pinchOnce(reference, 'p1');
  assert.equal(want.row.face, want.first.face);
  assert.ok(!('strength' in want.row));
  for (const strength of [0, NaN, Infinity, 'x' as never, null as never]) {
    const other = brain({ random: 0.5 }), got = pinchOnce(other, 'p1', strength);
    assert.deepEqual(got.row, want.row, String(strength));
    assert.deepEqual(other.b.moodPort.face!('gene', other.at(), 'p1'), reference.b.moodPort.face!('gene', reference.at(), 'p1'), `the face view stays the first pick (${String(strength)})`);
  }
  // The release does not pick another face by itself, whatever strength it carries: only steps do.
  const released = brain({ random: 0.5 }), late = pinchOnce(released, 'p1', 1);
  assert.equal(late.row.face, late.first.face, 'a strength at the release alone changes nothing about her face');
  assert.equal(late.row.strength, 10);
});

test('brain: the face on the screen, in the journal and in what she is told are one, and they follow the steps she crossed', () => {
  const h = brain({ random: 0.5 });
  const { first, shown, onScreen, row } = pinchOnce(h, 'p1', 1, [1, 2]);
  assert.notEqual(first.face, 'wince', 'the pinch began with a softer face');
  assert.equal(shown.at(-1), 'wince', 'with the second step the face she shows is the wince (the face table\'s own strength numbers)');
  assert.equal(onScreen, 'wince', 'what the stage still shows when it is let go');
  assert.equal(row.face, 'wince', 'the journal keeps the one on the screen');
  assert.equal(h.b.chatWords(['pinch']), `用户刚才捏了捏你的脸，你${TOUCH_FACES.wince.words}。`, 'and she is told the same one');
  assert.equal(row.strength, 10);
  assert.equal(h.calls.journal.length, 1, 'one decision');
  assert.equal(h.calls.faces, 2, 'each step publishes her face once, for the stage to ease to');
  assert.equal(h.calls.lifts.length, 0, 'a pinch has its own mood event: no lift from here, whatever the strength');
  assert.equal(h.calls.touched.length, 0, 'the body reaction for a pinch is the host\'s, not asked here');
  // One pinch is one face at a time: every earlier pick\'s "just showed it" mark is taken back.
  const marks = (h.b as unknown as { faceMarks: Map<string, { id: string; at: number }[]> }).faceMarks.get('gene') ?? [];
  assert.deepEqual(marks.map(mark => mark.id), ['wince']);
  // The view the stage reads while it is held carries the latest pick (the pinch layer's smile and squint).
  const live = brain({ random: 0.5 });
  live.b.moodPort.started!('pinch', 's', 'gene');
  const before = live.b.moodPort.face!('gene', live.at(), 's')!;
  live.b.moodPort.stepped!('s', 2, 'gene');
  const after = live.b.moodPort.face!('gene', live.at(), 's')!;
  assert.equal(after.face, 'wince');
  assert.equal(after.eyelids, TOUCH_FACES.wince.eyelids);
  assert.ok(after.eyelids > before.eyelids, 'a squint the stage eases to');
});

test('brain: not dragged, no step: she does not pick again and uses no more randomness; odd steps, other sessions and 自动表现 off are ignored', () => {
  let draws = 0;
  const counted = brain({ random: 0.5 });
  const plain = pinchOnce(counted, 'p', undefined, []);
  void draws;
  const other = brain({ random: 0.5 });
  other.b.moodPort.started!('pinch', 'p', 'gene');
  for (const odd of [0, 3, -1, NaN, '1' as never, null as never]) other.b.moodPort.stepped!('p', odd as never, 'gene');
  other.b.moodPort.stepped!('nobody', 1, 'gene');
  other.b.moodPort.stepped!('p', 2, 'someone-else');
  assert.equal(other.calls.faces, 0, 'nothing was published');
  assert.equal(other.b.moodPort.face!('gene', other.at(), 'p')!.face, plain.first.face, 'the first pick stands');
  const off = brain({ random: 0.5, expressions: false });
  off.b.moodPort.started!('pinch', 'p', 'gene'); off.b.moodPort.stepped!('p', 2, 'gene');
  assert.equal(off.calls.faces, 0);
  // 自动表现 turned off while it is held: the step picks nothing.
  let showing = true;
  const toggled = brain({ random: 0.5, expressions: () => showing });
  toggled.b.moodPort.started!('pinch', 'p', 'gene');
  const first = toggled.b.moodPort.face!('gene', toggled.at(), 'p')!.face;
  showing = false; toggled.b.moodPort.stepped!('p', 2, 'gene');
  assert.equal(toggled.calls.faces, 0);
  assert.equal(toggled.b.moodPort.face!('gene', toggled.at(), 'p')!.face, first);
});

test('brain: a strength value above 1 is cut to 1 and below 0 is none at the release', () => {
  const over = brain({ random: 0.5 }), above = pinchOnce(over, 'p', 7).row;
  assert.equal(above.strength, 10);
  const under = brain({ random: 0.5 }), below = pinchOnce(under, 'p', -2).row;
  assert.ok(!('strength' in below), 'a negative strength is 0: no strength worth a word');
  assert.equal(below.face, pinchOnce(brain({ random: 0.5 }), 'p').row.face, 'as with no strength');
});



test('brain: the chance to speak after a pinch rises with the strength (the existing term), nothing else', () => {
  const chance = (strength?: number) => pinchOnce(brain({ random: 0.5 }), 'p', strength).row.chance as number;
  assert.ok(chance(1) > chance(0), `${chance(1)} > ${chance(0)}`);
  assert.equal(chance(0), chance(undefined));
});

// ---------------------------------------------------------------- the journal

test('journal: a touch row may carry strength in tenths (1–10); old rows still read; bad ones are refused; the words exist in English', () => {
  const base = { type: 'touch', characterId: 'gene', kind: 'pinch', part: 'face', where: 'unbound', count: 1, face: 'wince', reaction: null, speak: 'quiet', chance: 2 };
  const old = buildJournalEntry(base, 1)!;
  assert.ok(old && !('strength' in old));
  const withStrength = buildJournalEntry({ ...base, strength: 7 }, 1)!;
  assert.equal((withStrength as { strength?: number }).strength, 7);
  for (const bad of [0, 11, 0.5, -1, '7', NaN, null]) assert.equal(buildJournalEntry({ ...base, strength: bad }, 1), null, String(bad));
  const zh = describeJournalEntry(withStrength, (text: string, ...rest: unknown[]) => rest.reduce<string>((line, value, i) => line.replace(`{${i}}`, String(value)), text));
  assert.match(zh, /拉得力度 7\/10/);
  assert.ok('拉得力度 {0}/10' in JOURNAL_EN);
});

// ---------------------------------------------------------------- the host

const withHost = async (run: (host: MoodHost, port: { calls: unknown[][]; steps: unknown[][] }, clock: { now: number }) => Promise<void> | void) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-pinch-strength-'));
  const clock = { now: 1_000_000 };
  const host = new MoodHost(directory, () => {}, () => clock.now, { touchFeedEffect: new FixedTouchFeedEffect() });
  try {
    await host.load(); host.activate('gene');
    const port = { calls: [] as unknown[][], steps: [] as unknown[][] };
    host.setTouchPort({ contacted: (...args) => { port.calls.push(args); }, stepped: (...args) => { port.steps.push(args); } });
    await run(host, port, clock);
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
};
const release = (host: MoodHost, session: string, extra: Record<string, unknown> = {}) => host.interaction({ token: host.get().token, type: 'cheek', sessionId: session, id: `${session}-release`, activeMs: 400, ...extra });
const begin = (host: MoodHost, session: string) => host.interaction({ token: host.get().token, type: 'phase', phase: 'cheek', sessionId: session });

test('host: the strength is cut to 0–1, a thing that is no number is none; the pinch rewards the same once and a second report is refused', async () => {
  const values: Record<string, unknown> = {};
  for (const [name, extra, expected] of [['none', {}, undefined], ['half', { strength: 0.5 }, 0.5], ['over', { strength: 9 }, 1], ['under', { strength: -4 }, 0],
    ['text', { strength: 'hard' }, undefined], ['nan', { strength: NaN }, undefined], ['object', { strength: { x: 1 } }, undefined]] as const) {
    await withHost(async (host, port, clock) => {
      begin(host, 's'); clock.now += 500;
      const view = release(host, 's', extra);
      values[name] = view.snapshot.values;
      assert.equal(port.calls.length, 1, `${name}: one report to the brain`);
      assert.equal(port.calls[0][0], 'pinch');
      assert.equal(port.calls[0][4], expected, `${name}: what the brain gets`);
      assert.equal(port.calls[0].length, expected === undefined ? 4 : 5, `${name}: no strength is the old call`);
      assert.throws(() => release(host, 's', extra), /过期或已接受/, `${name}: once`);
      assert.equal(port.calls.length, 1);
    });
  }
  for (const name of Object.keys(values)) assert.deepEqual(values[name], values.none, `${name}: the reward does not read it`);
});

test('host: a pinch input still takes only its own fields (an unknown key is refused, strength is the one more allowed)', async () => {
  await withHost(async (host, _port, clock) => {
    begin(host, 's'); clock.now += 500;
    assert.throws(() => release(host, 's', { weight: 1 }), /捏脸输入字段不正确/);
    assert.throws(() => release(host, 's', { strength: 0.5, weight: 1 }), /捏脸输入字段不正确/);
    assert.ok(release(host, 's', { strength: 0.5 }).snapshot.values.O > 50);
  });
});

test('host: the reactions\' note for a pinch carries the strength only when there is one', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-pinch-strength-'));
  const clock = { now: 1_000_000 };
  const host = new MoodHost(directory, () => {}, () => clock.now, { touchFeedEffect: new FixedTouchFeedEffect() });
  try {
    await host.load(); host.activate('gene');
    const notes: Record<string, unknown>[] = [];
    host.setReactionPort({ observe: (note: object) => { notes.push({ ...note }); } } as never);
    host.setExpressions(true);
    for (const [session, extra] of [['a', {}], ['b', { strength: 0.6 }]] as const) {
      begin(host, session); clock.now += 500; release(host, session, extra);
      host.interaction({ token: host.get().token, type: 'phase', phase: 'idle', sessionId: session });
    }
    // A pat after the pinch with a strength: its note must not carry it.
    host.interaction({ token: host.get().token, type: 'phase', phase: 'rua', sessionId: 'pat' });
    clock.now += 300;
    host.interaction({ token: host.get().token, type: 'rua', sessionId: 'pat', id: 'pat-1', activeMs: 300 });
    const pinches = notes.filter(note => note.pinch === true);
    assert.equal(pinches.length, 2, 'both pinches told the reactions');
    assert.ok(!('strength' in pinches[0]), 'no strength: the note is the old one');
    assert.equal(pinches[1].strength, 0.6);
    const pats = notes.filter(note => note.type === 'rua' && note.pinch !== true);
    assert.ok(pats.length >= 1 && pats.every(note => !('strength' in note)), 'a pat never carries a pinch\'s strength');
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- full-screen: the touch input to the brain

class Style { [key: string]: unknown; cursor = ''; getPropertyValue(name: string) { return typeof this[name] === 'string' ? this[name] as string : ''; }
  getPropertyPriority() { return ''; } setProperty(name: string, value: string) { this[name] = value; } removeProperty(name: string) { this[name] = ''; return ''; } }
class Node extends EventTarget {
  children: Node[] = []; style = new Style(); textContent = ''; hidden = false; dataset: Record<string, string> = {}; readonly captured = new Set<number>();
  constructor(readonly ownerDocument: DocumentFixture) { super(); }
  append(...nodes: Node[]) { this.children.push(...nodes); } remove() {} setAttribute() {} contains(node: unknown) { return node === this; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1536, height: 912 }; }
  setPointerCapture(id: number) { this.captured.add(id); } hasPointerCapture(id: number) { return this.captured.has(id); } releasePointerCapture(id: number) { this.captured.delete(id); }
}
class DocumentFixture extends EventTarget {
  readonly body: Node; readonly documentElement: Node; hidden = false;
  constructor(readonly defaultView: EventTarget & { performance: { now(): number } }) { super(); this.body = new Node(this); this.documentElement = this.body; }
  createElement() { return new Node(this); }
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

async function fullScreen(t: TestContext, strengthOf: () => number | null) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-pinch-full-'));
  let at = 10_000;
  const host = new MoodHost(directory, () => {}, () => at, { touchFeedEffect: new FixedTouchFeedEffect() });
  await host.load(); host.activate('gene');
  const faces: { speakRows: any[] } = { speakRows: [] };
  const brainPorts = new TouchBrain({ mood: () => host, dispositions: () => CALM, clock: () => at, random: fixed(0.99), timers: { set: () => 0, clear: () => {} },
    journal: row => { faces.speakRows.push(row); } });
  host.setTouchPort(brainPorts.moodPort);
  const sent: MoodInput[] = [];
  const view = Object.assign(new EventTarget(), { performance: { now: () => at } });
  const owner = new DocumentFixture(view), surface = owner.createElement(); owner.body.append(surface);
  const touch = new HerOutTouch(surface as unknown as HTMLElement, {
    getMood: async () => host.get(), onMood: () => () => {}, moodInteraction: async input => { sent.push(input); return host.interaction(input); },
  }, {
    region: () => ({ x: 700, y: 200, radius: 40, referenceWidth: 80, mouthX: 700, mouthY: 260, mouthRadius: 20,
      cheeks: [{ side: 'left', x: 670, y: 245, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 80 }] }),
    canTouch: () => true, view: () => {}, contact: () => {}, pinchStrength: strengthOf,
  });
  touch.start(); await settle();
  t.after(async () => { touch.dispose(); await host.flush(); await rm(directory, { recursive: true, force: true }); });
  // The host's clock follows the page's, and each input is sent before the next one (the queue is asynchronous).
  const pointer = async (type: string, x: number, y: number, when: number, buttons = 0) => {
    at = when;
    surface.dispatchEvent(Object.assign(stamped(new Event(type, { cancelable: true }), at), { clientX: x, clientY: y, pointerId: 1, button: 0, buttons, pointerType: 'mouse', isPrimary: true }));
    await settle();
  };
  return { host, brain: brainPorts, sent, pointer };
}

for (const [name, strength] of [['a hard pull', 1], ['no soft pinch', null], ['a pull of 0', 0]] as const)
  test(`full-screen: ${name} on her cheek reaches the host once, with the strength only when there is one; the face she is left with follows it`, async t => {
    const f = await fullScreen(t, () => strength);
    await f.pointer('pointermove', 670, 245, 11_000); await f.pointer('pointerdown', 670, 245, 11_010, 1);
    for (let i = 1; i <= 6; i++) await f.pointer('pointermove', 670 + i * 5, 245 + i, 11_010 + i * 60, 1);
    if (strength === 1) await until(() => f.sent.some(input => input.type === 'cheek-step'));
    await new Promise(resolve => setTimeout(resolve, 250)); // pause-ok: no step of a soft pull, no second one (the touch input looks every 100 ms; a step at most every 250 ms)
    await settle();
    const steps = f.sent.filter(input => input.type === 'cheek-step');
    assert.deepEqual(steps.map(input => (input as { step?: number }).step), strength === 1 ? [2] : [], 'a step told once, only when the pull is strong');
    const held = f.host.get().touchFace, screen = held?.face;
    assert.equal(screen === 'wince', strength === 1, `the face on the screen while held: ${screen}`);
    await f.pointer('pointerup', 700, 251, 11_500, 0);
    const cheek = f.sent.filter(input => input.type === 'cheek');
    assert.equal(cheek.length, 1, 'one report');
    assert.equal(f.sent.filter(input => input.type === 'cheek-step').length, steps.length, 'the release adds no step');
    if (strength === null) assert.ok(!('strength' in cheek[0]), 'none: the report is the old one');
    else assert.equal((cheek[0] as { strength?: number }).strength, strength);
    assert.equal(f.host.get().snapshot.reason, '有效捏脸', 'the one reward');
    const told = f.brain.chatWords(['pinch']);
    assert.ok(told.startsWith('用户刚才捏了捏你的脸，你'), told);
    assert.equal(told.includes(TOUCH_FACES.wince.words), strength === 1, `${told}`);
    assert.ok(told.includes(TOUCH_FACES[screen!].words), `what she is told is the face that was on the screen (${screen}): ${told}`);
  });

// ---------------------------------------------------------------- the steps at the host, and the face's ease

const step = (host: MoodHost, session: string, value: unknown, extra: Record<string, unknown> = {}) =>
  host.interaction({ token: host.get().token, type: 'cheek-step', sessionId: session, id: `${session}-step-${String(value)}`, step: value, ...extra });

test('host: a step is 1 or 2 and nothing else, only these fields, each once and only upward; late ones, other sessions and 自动表现 off are ignored; no reward', async () => {
  await withHost(async (host, port, clock) => {
    begin(host, 's');
    for (const bad of [0, 3, -1, '1', NaN, null, undefined, {}]) assert.throws(() => step(host, 's', bad), /捏脸力度台阶不正确|捏脸输入字段不正确/, String(bad));
    assert.throws(() => step(host, 's', 1, { weight: 1 }), /捏脸输入字段不正确/);
    assert.throws(() => host.interaction({ token: host.get().token, type: 'cheek-step', sessionId: 's', step: 1 }), /捏脸输入字段不正确/, 'it carries its own id');
    assert.equal(port.steps.length, 0, 'nothing refused reached her');
    const before = structuredClone(host.get().snapshot.values);
    step(host, 's', 1); step(host, 's', 1); assert.deepEqual(port.steps, [['s', 1, 'gene']], 'step 1 once');
    step(host, 's', 2); step(host, 's', 2); step(host, 's', 1);
    assert.deepEqual(port.steps, [['s', 1, 'gene'], ['s', 2, 'gene']], 'step 2 once, and 1 never again after it');
    assert.deepEqual(host.get().snapshot.values, before, 'a step gives and takes nothing');
    step(host, 'other', 2); assert.equal(port.steps.length, 2, 'another session is no pinch of hers');
    clock.now += 500;
    const accepted = release(host, 's', { strength: 1 });
    assert.equal(accepted.snapshot.reason, '有效捏脸');
    step(host, 's', 2); assert.equal(port.steps.length, 2, 'after it was accepted: ignored, not an error');
    host.interaction({ token: host.get().token, type: 'phase', phase: 'idle', sessionId: 's' });
    // A pinch that only reached step 1, accepted, and then a late step 2: ignored (it is no longer held).
    begin(host, 'late'); clock.now += 500; step(host, 'late', 1); release(host, 'late'); step(host, 'late', 2);
    assert.deepEqual(port.steps.slice(2), [['late', 1, 'gene']], 'the late step reached nobody');
    // The same pinch without steps rewards exactly the same.
    await withHost(async (plain, _port, plainClock) => {
      begin(plain, 's'); plainClock.now += 500;
      assert.deepEqual(release(plain, 's', { strength: 1 }).snapshot.values, accepted.snapshot.values);
    });
  });
  await withHost(async (host, port) => {
    host.setExpressions(false);
    begin(host, 's'); step(host, 's', 2);
    assert.equal(port.steps.length, 0, '自动表现 off: no face to pick again');
  });
});

test('the face eases to the new pick at every frame rate: no jump, no overshoot (R29)', () => {
  for (const fps of [30, 60, 144]) {
    const motion = new CheekPinchMotion(), dt = 1 / fps;
    const style = (pick: { smile: number; eyelids: number }) => ({ posture: 50, face: 50, playful: 50, mood: 'calm', sensitivity: 1, pick });
    const input = { pinching: true, x: 0.2, y: 0.1, side: 'left' as const };
    const soft = { smile: TOUCH_FACES.smile.smile, eyelids: TOUCH_FACES.smile.eyelids }, hard = { smile: TOUCH_FACES.wince.smile, eyelids: TOUCH_FACES.wince.eyelids };
    let frame = motion.frame(dt, input, style(soft));
    for (let i = 0; i < fps; i++) frame = motion.frame(dt, input, style(soft)); // held with the soft face
    const eyelids = [frame.eyelids], smile = [frame.smile];
    for (let i = 0; i < fps; i++) { frame = motion.frame(dt, input, style(hard)); eyelids.push(frame.eyelids); smile.push(frame.smile); } // the step: the face is picked again
    const jump = (values: number[]) => Math.max(...values.slice(1).map((v, i) => Math.abs(v - values[i])));
    const toEyelids = Math.abs(hard.eyelids - soft.eyelids), toSmile = Math.abs(hard.smile - soft.smile);
    assert.ok(jump(eyelids) < 0.25 * toEyelids && jump(smile) < 0.25 * toSmile, `${fps} fps: a frame's step ${jump(eyelids).toFixed(4)} of ${toEyelids.toFixed(3)} / ${jump(smile).toFixed(4)} of ${toSmile.toFixed(3)}`);
    assert.ok(Math.max(...smile) <= soft.smile * 1.0001 && Math.min(...smile) >= -1e-9, 'it goes down to the new smile without overshooting');
    assert.ok(Math.abs(frame.eyelids - hard.eyelids) < 0.01 && frame.smile < 0.01, 'and arrives within a second');
  }
});
