// I-128 接上她的心情 (the table 读哪些、改哪些 in docs/claude/2026-12-22-i128-body-words.md). Read: the same word at different numbers looks
// different, always against her own baseline, no steps in it; at her baseline exactly the plain act. Write: done, not done, praised, answered,
// unanswered each move her numbers by what the table says, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { DEFAULT_MOOD_PARAMETERS, MOOD_CHANNELS } from '../shared/foundation/mood';
import { herMoodNow, type MoodView } from '../shared/mood';
import type { UnboundBubble } from '../shared/unbound/scene';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { unboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { MOOD_MOMENTS } from '../shared/foundation/mood-moments';
import { bodyActLine, parseBodyActReport } from '../shared/unbound/body-acts';
import { MoodHost } from '../electron/mood/mood';
import { respondedSince } from '../electron/mood';
import { BODY_ACT_TIMING, BodyActsHost, takeBodyAct } from '../electron/unbound/body-acts';
import { bodyStyleOf, NEUTRAL_BODY_STYLE } from '../src/unbound/body-acts/character';
import { NEUTRAL_POINT_STYLE, pointStyleFor } from '../src/unbound/body-acts/point';
import { nearerBy } from '../src/unbound/body-acts/port';
import { turnSpecFor } from '../src/unbound/body-acts/turn';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { BODY_MOODS, bodyMoodView, bodyStage } from './helpers/body-acts-stage';

const EYE = { x: 0, z: 0.55 }, HOME = { x: 0.9, z: -8 };
const spec = (view: Parameters<typeof bodyStyleOf>[0]) => { const s = bodyStyleOf(view); return { ...turnSpecFor(s.energy, 1, s), near: nearerBy(s, HOME, EYE) }; };

test('at her own baseline, wherever it is, the plain act and nothing else', () => {
  const plain = spec(bodyMoodView());
  assert.equal(plain.extra, 0); assert.equal(plain.hesitateS, 0); assert.equal(plain.settle, 1); assert.deepEqual(plain.near, { x: 0, z: 0 });
  for (const baseline of [{ D: 30, N: 30, O: 70 }, { D: 72, N: 65, C: 25, E: 80 }]) {
    const at = bodyStyleOf(bodyMoodView({ baseline })), s = turnSpecFor(at.energy, 1, at);
    assert.deepEqual(at.mood, NEUTRAL_BODY_STYLE.mood, JSON.stringify(baseline)); // the raw numbers are far from 50: it is the baseline that counts
    assert.equal(at.reluctant, 0); assert.equal(s.extra, 0); assert.equal(s.hesitateS, 0);
    assert.deepEqual({ ...pointStyleFor(at), tempo: 1 }, NEUTRAL_POINT_STYLE);
  }
  assert.equal(bodyStyleOf(bodyMoodView({ A: 0.25 })).mood.sleepy, 0, 'rested');
});

test('the same number is glad for one character and low for another', () => {
  const D = 60, N = 60;
  const at = (base: number) => { const v = bodyMoodView({ baseline: { D: base, N: base } }); v.snapshot.values.D = D; v.snapshot.values.N = N; return bodyStyleOf(v).mood.excited; };
  assert.ok(at(45) > 0.3 && at(75) < -0.2, `${at(45)} ${at(75)}`);
});

test('each number changes its own part, a little more with every point (no tiers)', () => {
  const sweep = (levels: (k: number) => Parameters<typeof bodyMoodView>[0], read: (s: ReturnType<typeof spec>) => number, up: 1 | -1, label: string) => {
    const got = [0, 5, 10, 15, 20].map(k => read(spec(bodyMoodView(levels(k)))));
    for (let i = 1; i < got.length; i++) assert.ok((got[i] - got[i - 1]) * up > 0, `${label}: ${got.map(v => v.toFixed(3))}`);
  };
  sweep(k => ({ levels: { D: k, N: k } }), s => s.extra!, 1, 'D, N: half a step further');
  sweep(k => ({ levels: { D: k, N: k } }), s => s.mainS, -1, 'D, N: quicker');
  sweep(k => ({ levels: { D: -k, N: -k } }), s => s.mainS, 1, 'D, N low: slower');
  sweep(k => ({ levels: { O: k } }), s => Math.hypot(s.near!.x, s.near!.z), 1, 'O: nearer');
  sweep(k => ({ longing: k }), s => Math.hypot(s.near!.x, s.near!.z), 1, 'M: nearer');
  sweep(k => ({ levels: { E: k } }), s => s.settle!, 1, 'E: a softer end');
  sweep(k => ({ levels: { C: k } }), s => s.hesitateS!, 1, 'C: a slump first');
  sweep(k => ({ A: 0.35 + k / 50 }), s => s.hesitateS!, 1, 'A: a slump first');
  sweep(k => ({ A: 0.35 + k / 50 }), s => s.mainS, 1, 'A: slower');
  sweep(k => ({ boredom: k }), s => s.mainS, -1, 'B: livelier');
  const near = nearerBy(bodyStyleOf(bodyMoodView({ levels: { O: 60 } })), { x: 0, z: -5.6 }, EYE);
  assert.deepEqual(near, { x: 0, z: 0 }, 'near enough already: she comes no nearer by turning');
});

test('pointing: sleepy later, lower and shorter; glad with a second push; close looks back sooner', () => {
  const base = pointStyleFor(bodyStyleOf(BODY_MOODS.base())), happy = pointStyleFor(bodyStyleOf(BODY_MOODS.happy())), sleepy = pointStyleFor(bodyStyleOf(BODY_MOODS.sleepy()));
  assert.ok(sleepy.lateS > 0.2 && sleepy.riseS > 0.3 && sleepy.bend > 0.08 && sleepy.holdS < -0.3 && sleepy.tempo < base.tempo - 0.15, JSON.stringify(sleepy));
  assert.ok(happy.again > 0.5 && happy.soonerS > 0.2 && happy.tempo > base.tempo, JSON.stringify(happy));
});

test('drawn: the same word, three moods, and she ends nearer to you without a step of hers sliding', async () => {
  const stage = await bodyStage('gene');
  try {
    const run = async (mood: keyof typeof BODY_MOODS) => {
      stage.port.mood(BODY_MOODS[mood]());
      const before = (await stage.run(30, 1)).at(-1)!;
      assert.ok(stage.port.spin());
      const frames = await stage.run(30, 7), last = frames.at(-1)!, went = (x: number) => Math.abs(x - before.heading) * 180 / Math.PI;
      const eye = Math.hypot(EYE.x - before.root.x, EYE.z - before.root.z);
      return { seconds: frames.findIndex(f => !f.busy) / 30, begins: frames.findIndex(f => went(f.heading) > 15) / 30, furthest: Math.max(...frames.map(f => went(f.heading))), nearer: eye - Math.hypot(EYE.x - last.root.x, EYE.z - last.root.z), end: went(last.heading), wasFar: frames[Math.round(6.9 * 30)].feet[0].ankle.distanceTo(last.feet[0].ankle) };
    };
    const base = await run('base'), happy = await run('happy'), sleepy = await run('sleepy');
    assert.ok(Math.abs(base.nearer) < 1e-6 && Math.abs(sleepy.nearer) < 1e-6 && happy.nearer > 0.15, `nearer: ${base.nearer} ${happy.nearer} ${sleepy.nearer}`);
    assert.ok(happy.furthest > base.furthest + 10, `half a step too far: ${happy.furthest} against ${base.furthest}`);
    assert.ok(happy.seconds < base.seconds - 0.15 && sleepy.seconds > base.seconds + 1, `${happy.seconds} ${base.seconds} ${sleepy.seconds}`);
    assert.ok(sleepy.begins > base.begins + 0.5, `she takes her time first: ${sleepy.begins} against ${base.begins}`);
    for (const r of [base, happy, sleepy]) assert.ok(Math.abs(Math.sin(r.end * Math.PI / 180)) < 0.03 && r.wasFar < 0.002, JSON.stringify(r)); // no walk back afterwards
    assert.ok(Math.abs(stage.reports[1].place!.depthM - -stage.figure.rootM.z) < 1e-6, 'the host is told where she stands now');
  } finally { stage.dispose(); }
});

test("the way of the app: the mood host's own view reaches her body through the page's hook, and a sleepy one turns later and slower", () => world(async w => {
  const view = w.mood.get();
  assert.equal(typeof view.fatigue?.A, 'number', 'the host view carries her sleep pressure');
  assert.ok(herMoodNow(view), 'and is read by the one reading every feature takes');
  const stage = await bodyStage('gene');
  try {
    const her = { dropWaitingMouth() {}, moodFollows: null as ((next: MoodView | null) => void) | null };
    const player = unboundSpeechBeats({ generate: () => ({ ...REST_TARGETS }), reset() {} } as never, her, null, () => stage.figure, stage.camera);
    const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } }, body = { sense: {} as never, setPoseTargets() {} };
    const turn = async (id: string, A: number) => {
      her.moodFollows!({ ...view, fatigue: { ...view.fatigue!, A } });
      await stage.run(30, 1); // she stands first
      player.receive({ id, type: 'delta', text: '好', rev: 1 } as UnboundBubble);
      player.receive({ id, type: 'beats', text: '', speechBeats: { beats: [{ word: 'spin', at: 0 }] } } as unknown as UnboundBubble);
      const frames = await stage.run(30, 8, () => { player.frame(1 / 30, lens, { x: 0, z: -0.85 }, body, true, { shown: true, asleep: false, armsHeld: false }); });
      const from = frames.findIndex(f => f.busy), to = frames.findIndex((f, i) => i > from && !f.busy);
      assert.ok(from >= 0 && to > from, 'she turned');
      return (to - from) / 30;
    };
    const rested = await turn('a', 0.2), sleepy = await turn('b', 0.85);
    assert.ok(sleepy > rested + 1, `sleepy ${sleepy} s against rested ${rested} s`);
  } finally { stage.dispose(); }
}));

// ---- write ----------------------------------------------------------------------------------------------------------------------

async function world(run: (w: ReturnType<typeof make> extends Promise<infer W> ? W : never) => void | Promise<void>) { const w = await make(); try { await run(w); } finally { await w.close(); } }
async function make() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-body-acts-')), clock = { now: Date.UTC(2026, 11, 22, 4) };
  const mood = new MoodHost(directory, () => {}, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  await mood.load();
  mood.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS));
  const facts: string[] = [], timers = new Set<{ run(): void; at: number }>();
  const host = new BodyActsHost({ clock: () => clock.now, characterId: () => mood.get().characterId || null, moment: (kind, id) => mood.moments.note(kind, id), happened: item => facts.push(bodyActLine(item)), respondedSince: (id, at) => respondedSince(mood, id, at),
    setTimer: (run, ms) => { const t = { run, at: clock.now + ms }; timers.add(t); return t; }, clearTimer: t => timers.delete(t as never) });
  const values = () => ({ ...mood.get().snapshot.values });
  /** What the act moved, exactly. */
  const moved = (act: () => void) => { const was = values(); act(); const now = values(); return Object.fromEntries(MOOD_CHANNELS.map(c => [c, Math.round((now[c] - was[c]) * 10) / 10]).filter(([, v]) => v !== 0)); };
  /** Time passes (her numbers drift home meanwhile, which is not what is measured), then what was waiting that long comes. */
  const later = (ms: number) => { clock.now += ms; mood.get(); };
  const due = () => { for (const t of [...timers]) if (t.at <= clock.now) { timers.delete(t); t.run(); } };
  return { mood, host, facts, moved, later, due, timers, close: async () => { await mood.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); } };
}
/** The table's amounts, less a little where she is already above her baseline (relativeMomentDelta). */
const about = (got: Record<string, number>, want: Record<string, number>) => { assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort()); for (const c of Object.keys(want)) assert.ok(Math.abs(got[c] - want[c]) <= 0.15, JSON.stringify({ got, want })); };
const verdict = (message: string | null) => ({ characterId: 'gene', event: 'praise', decider: 'haiku', message });
const message = (id: string) => ({ characterId: 'gene', type: 'chat', id, applied: { D: 0, O: 0 } });
const tail = (responseTo: string, context: string, D: number, O: number) => ({ characterId: 'gene', type: 'appraisal', id: `t-${responseTo}`, responseTo, context, applied: { D, O } });

test('she did it: it is a small joy; she could not: a little embarrassed; her next turn hears which, once', () => world(w => {
  assert.deepEqual(w.moved(() => w.host.report({ bodyAct: 'spin', done: true })), { D: 1.5, E: 1, N: 1 });
  assert.deepEqual(w.moved(() => w.host.report({ bodyAct: 'point', done: true })), { D: 0.5, O: 1 });
  assert.deepEqual(w.moved(() => w.host.report({ bodyAct: 'spin', done: false })), { D: -0.5, N: 1, C: 1 });
  assert.deepEqual(w.moved(() => w.host.report({ bodyAct: 'spin', done: true })), {}, 'again at once: she did it, but it cannot be farmed');
  assert.match(w.facts[0], /真的给用户转了一圈/u); assert.match(w.facts[2], /没做成，有点窘/u);
}));

test('you praise it (the reaction table read it): her numbers go up once; your request itself never counts', () => world(w => {
  w.host.noted(message('ask')); w.host.judged(verdict('ask')); // before the act
  w.host.report({ bodyAct: 'spin', done: true });
  assert.deepEqual(w.moved(() => w.host.noted(tail('ask', 'positive', 3, 3))), {}, "the request's own tail is not the answer");
  assert.deepEqual(w.moved(() => w.host.judged(verdict('ask'))), {}, 'nor its late verdict');
  w.host.noted(message('m1'));
  assert.deepEqual(w.moved(() => w.host.judged({ ...verdict('m1'), decider: 'table' })), {}, 'only what haiku read in your words');
  assert.deepEqual(w.moved(() => w.host.judged(verdict('ask'))), {}, "the request's verdict still on its way when your next message is in: not the answer (2026-12-25)");
  assert.deepEqual(w.moved(() => w.host.judged(verdict(null))), {}, 'nor a pat read by the same table');
  about(w.moved(() => w.host.judged(verdict('m1'))), { D: 1.5, O: 1.5, E: 1 }); // praised
  assert.deepEqual(w.moved(() => { w.host.noted(tail('m1', 'positive', 3, 3)); w.due(); }), {}, 'one answer per act');
}));

test('two messages after the act, one right after the other: the verdict on the second counts too (the first one\'s call was given up for it)', () => world(w => {
  w.host.report({ bodyAct: 'spin', done: true }); w.host.noted(message('m1')); w.host.noted(message('m2'));
  about(w.moved(() => w.host.judged(verdict('m2'))), { D: 1.5, O: 1.5, E: 1 });
}));

test('without the reaction table her own reading of your message decides: warm words are praise, plain ones an answer', () => world(w => {
  w.host.report({ bodyAct: 'spin', done: true }); w.host.noted(message('m1'));
  about(w.moved(() => w.host.noted(tail('m1', 'positive', 2, 1))), { D: 1.5, O: 1.5, E: 1 });
  w.later(60 * 60_000);
  w.host.report({ bodyAct: 'point', done: true }); w.host.noted(message('m2'));
  assert.deepEqual(w.moved(() => w.host.noted(tail('m2', 'neutral', 0, 0))), { D: 1, O: 1 });
}));

test('you say nothing: a very small dip, never told to her as a reason; an answer with no verdict still counts', () => world(w => {
  w.host.report({ bodyAct: 'spin', done: true });
  const reason = w.mood.get().snapshot.reason;
  w.later(BODY_ACT_TIMING.answerMs - 1); assert.deepEqual(w.moved(w.due), {});
  w.later(1); assert.deepEqual(w.moved(w.due), { D: -0.5 });
  assert.equal(w.mood.get().snapshot.reason, reason);
  assert.ok(MOOD_MOMENTS['body-unanswered'].keepReason);
  w.later(60 * 60_000);
  w.host.report({ bodyAct: 'point', done: true }); w.host.noted(message('m3'));
  w.later(BODY_ACT_TIMING.verdictMs); assert.deepEqual(w.moved(w.due), { D: 1, O: 1 });
}));

test('nothing waits across characters', () => world(w => {
  w.host.report({ bodyAct: 'spin', done: true });
  w.mood.activate('other', structuredClone(DEFAULT_MOOD_PARAMETERS));
  w.later(BODY_ACT_TIMING.answerMs); assert.deepEqual(w.moved(() => { w.host.noted({ ...message('m1'), characterId: 'other' }); w.due(); }), {});
  assert.equal(w.timers.size, 0);
}));

test('the host takes only a real report, only while the switch is on, and her place only if it is a step or two away', () => {
  assert.equal(parseBodyActReport({ closeBeat: 'kiss' }), null);
  assert.equal(parseBodyActReport({ bodyAct: 'spin', done: true, more: 1 }), null);
  assert.equal(parseBodyActReport({ bodyAct: 'point', done: true, place: { xM: 0, depthM: 8 } }), null);
  assert.equal(parseBodyActReport({ bodyAct: 'jump', done: true }), null);
  const said: unknown[] = [], went: unknown[] = [], host = (on: boolean) => ({ on, place: { xM: 0.9, depthM: 8 }, arrived: (at: unknown) => went.push(at), tell: (r: unknown) => said.push(r) });
  assert.equal(takeBodyAct({ goBeat: 'go-left' }, host(true)), undefined, 'another kind goes on to its owner');
  assert.equal(takeBodyAct({ bodyAct: 'spin', done: true }, host(false)), false);
  assert.deepEqual([said, went], [[], []]);
  assert.equal(takeBodyAct({ bodyAct: 'spin', done: true, place: { xM: 0.87, depthM: 7.72 } }, host(true)), true);
  assert.equal(takeBodyAct({ bodyAct: 'spin', done: true, place: { xM: 0.87, depthM: 2 } }, host(true)), true);
  assert.deepEqual(went, [{ xM: 0.87, depthM: 7.72 }]);
  assert.equal(said.length, 2);
});
