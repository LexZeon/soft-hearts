// The small window while nobody sees her, and what a page that stays open for days keeps (DeepSeek c640 items 1, 4, 5, 8 and its read-only
// notes; docs/claude/2026-12-24-audit-c639-640-window.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowArbiter, type WindowLifeOverlay } from '../src/unbound/window-mode/window-arbiter';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { WindowReactions } from '../src/unbound/window-mode/window-reactions';
import { WindowFog } from '../src/unbound/window-mode/window-stage-fog';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { BEAT_CLAIM_MS, LOWER_DOWN_MS, TurnHands } from '../src/unbound/window-mode/window-turn-hands';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { HerOut } from '../src/unbound/her/out-page';
import { HerOutMotions } from '../src/unbound/her/out-motions';
import { HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';
import type { ShowCapabilities } from '../src/stage';
import { touchSurface } from './helpers/touch-dom';
import { faceView } from './helpers/window-face-fixture';
import { FakeDocument } from './helpers/pet-window-dom'; // no-pet-ok: the test helper's own file name

// ---- her own small things ---------------------------------------------------------------------------------------------------------------
function window1(fps = 60) {
  const clock = { now: 1_000_000 }, started: { at: number; action: string }[] = [];
  let beat: (() => void) | null = null, seed = 3, beats = 0;
  const a = new WindowArbiter({ clock: () => Math.round(clock.now), random: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; },
    every: (_ms, run) => { beat = run; return () => { beat = null; }; } });
  const command = a.player.command.bind(a.player);
  a.player.command = value => { const c = value as { type: string; plan?: { action: string } }; if (c.type === 'start') started.push({ at: clock.now, action: c.plan!.action }); command(value); };
  const situation = { shown: true, typing: false, waiting: false, speaking: false, playing: false, view: faceView({ primary: 'calm', companion: null }) as never };
  const second = () => { beats += beat ? 1 : 0; beat?.(); };
  return { a, clock, started, beats: () => beats, ticking: () => beat !== null,
    /** Drawn, as the stage does it each frame. */
    drawn(seconds: number): WindowLifeOverlay[] {
      const out: WindowLifeOverlay[] = [];
      for (let f = 1; f <= seconds * fps; f++) {
        clock.now += 1000 / fps;
        a.situation(situation); a.start(); out.push(a.frame(1 / fps, { sense: null, heightM: 1.55 }, false));
        if (f % fps === 0) second();
      }
      return out;
    },
    /** Hidden: the page's frames stop, its timers go on. */
    hidden(seconds: number) { for (let s = 0; s < seconds; s++) { clock.now += 1000; second(); } } };
}

test('an hour hidden: none of her small things starts, the scheduler rests, nothing old plays when she is back, and they come again later', () => {
  const w = window1();
  w.drawn(30);
  const before = w.started.length, beats = w.beats();
  w.hidden(3600);
  assert.equal(w.started.length, before, `started while nobody saw her: ${w.started.length - before}`);
  assert.ok(w.beats() - beats <= 3, `woke ${w.beats() - beats} times in the hour`);
  const back = w.clock.now;
  w.drawn(1);
  assert.equal(w.a.player.stage === 'playing', false, 'the first second back plays nothing old');
  w.drawn(1200);
  assert.ok(w.started.some(s => s.at > back), 'her small things go on once she is seen');
});

for (const fps of [60, 30]) test(`hidden in the middle of a weight shift: it eases out from where it was, no jump (${fps} fps)`, () => {
  const w = window1(fps);
  assert.equal(w.a.host.trial('shift'), false, 'not before she is shown');
  w.drawn(1);
  assert.equal(w.a.host.trial('shift'), true);
  const going = w.drawn(1.5), last = going.at(-1)!.lateral;
  assert.ok(Math.abs(last) > 0.005, `she leans over one foot (${last})`);
  w.hidden(600);
  const back = w.drawn(3), path = [last, ...back.map(o => o.lateral)];
  const step = (list: number[]) => Math.max(...list.slice(1).map((v, i) => Math.abs(v - list[i]!)));
  const usual = step(going.map(o => o.lateral));
  console.log(`  ${fps} fps: ${(last * 1000).toFixed(1)} mm when hidden; largest step ${(step(path) * 1000).toFixed(2)} mm back, ${(usual * 1000).toFixed(2)} mm on the way in`);
  assert.ok(step(path) <= usual * 2 && step(path) < Math.abs(last) / 4, `eased: ${step(path)} against ${usual}`);
  assert.ok(Math.max(...path.map(Math.abs)) <= Math.abs(last) + 1e-9, 'it does not go on where it stopped');
  assert.equal(back.at(-1)!.lateral, 0);
});

test('one beat that finds no frame (a busy moment) cuts nothing', () => {
  const w = window1();
  w.drawn(1);
  assert.equal(w.a.host.trial('shift'), true);
  w.drawn(1); w.hidden(1); w.drawn(1);
  assert.equal(w.a.player.stage, 'playing');
});

// ---- the shows --------------------------------------------------------------------------------------------------------------------------
const ALL: ShowCapabilities = { head: true, upperBody: true, eyes: true, lids: true, browUp: true, browSad: true, eyeWide: true, smileEyes: true, mouthSmile: true, mouthOpen: true, blush: true };
const support = (recipe: 'surprise' | 'shy') => WindowReactions.support(recipe, ALL, true, '');

test('a surprise asked for while she is hidden starts nothing, and a shy cue is answered busy; shown, both play', () => {
  const page = { shown: false }, owner = {};
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), { reactions: new WindowReactions(), gameView: () => page, motionOwner: () => owner,
    showCapabilities: () => ALL, lifeOn: () => true, wakePace() {} });
  const shy = { kind: 'shy', level: 'mid', id: 'r1' };
  assert.equal(stage.playExpression('surprise').usable, true, 'what she could show is still said');
  assert.equal(stage.reactions.showing, false);
  assert.equal(stage.playReaction(shy), 'busy', 'the host asks again for a moment');
  assert.equal(stage.reactions.showing, false);
  page.shown = true;
  assert.equal(stage.playReaction(shy), 'played');
  assert.equal(stage.reactions.showing, true);
});

test('a show half played when she was hidden is over when she is back; a short gap goes on', () => {
  for (const [away, goesOn] of [[600_000, false], [500, true]] as const) {
    const reactions = new WindowReactions(), owner = {};
    let nowMs = 1_000_000;
    const frames = (n: number) => { for (let i = 0; i < n; i++) { nowMs += 1000 / 60;
      reactions.frame(1 / 60, { owner: owner as never, pose: null, yawn: null, sleepCue: () => null, gates: null, game: false, proxy: null, fullBody: true, cover: () => {}, nowMs }, null); reactions.preview(); } };
    frames(10);
    assert.equal(reactions.playExpression('shy', 1, support, owner)?.usable, true);
    frames(30);
    nowMs += away;
    frames(1);
    assert.equal(reactions.showing, goesOn, `${away} ms away`);
  }
});

// ---- one wrist, one owner ----------------------------------------------------------------------------------------------------------------
function hands() {
  let now = 0;
  const turns = new TurnHands({ scope: () => 'her\u0000t1', actionLive: () => false, now: () => now, armsDrawn: () => true });
  const told: number[] = [], left = { pose: 'cheek' as const, weight: 1, wave: 0 };
  return { turns, told,
    wave() {
      const cue: HerActionCue = { id: 'wave-a', action: 'hello-wave', at: now, expiresAt: now + 20_000, turn: 'A' };
      assert.equal(turns.held(cue, HER_ACTION_SPECS['hello-wave'], now, now, () => told.push(now), () => told.push(-1)), true);
    },
    /** `right`: the beat's request on her right hand; her left one is up all along. */
    run(ms: number, right: boolean) { for (const end = now + ms; now < end;) { now += 33; turns.animated(33); turns.settle(); turns.tick(now, true, false); turns.gate({ left, right: right ? { ...left } : null }); } } };
}

test('a hand beat that never came frees its hand when its claim is over, also while her other hand is up', () => {
  const h = hands();
  h.turns.turn('A'); h.turns.beat('A', true, [{ side: 'right', pose: 'cheek' }]);
  h.wave(); h.run(4000, false);
  console.log(`  the wave starts at ${h.told[0]} ms`);
  assert.equal(h.told.length, 1);
  assert.ok(h.told[0]! >= BEAT_CLAIM_MS && h.told[0]! <= BEAT_CLAIM_MS + 100, `${h.told[0]} ms`);
});

test('a hand that was up is still waited for until it is down, with a claim that never came on its way too', () => {
  for (const claimed of [false, true]) {
    const h = hands();
    h.turns.turn('A'); h.turns.beat('A', true, [{ side: 'right', pose: 'cheek' }]);
    h.run(990, true); h.run(990, false);
    if (claimed) h.turns.beat('A', true, [{ side: 'right', pose: 'cheek' }]);
    h.wave(); h.run(6000, false);
    assert.ok(h.told[0]! >= 990 + LOWER_DOWN_MS && h.told[0]! <= 990 + LOWER_DOWN_MS + 100, `claimed ${claimed}: ${h.told[0]} ms`);
  }
});

// ---- what a page that stays open keeps ---------------------------------------------------------------------------------------------------
test('the record of the words she performed stays short, the newest kept (the window and full screen)', () => {
  const beats = new WindowBeats(), gates = { shown: true, asleep: false, faceOwned: false, armsHeld: false } as never;
  for (let i = 0; i < 600; i++) assert.equal(beats.play(i === 599 ? 'content' : 'smile-warm', gates), true);
  assert.ok(beats.played.length <= 64, `${beats.played.length}`);
  assert.equal(beats.played.at(-1), 'content');
  const full = new UnboundSpeechBeats({} as never), body = { sense: null, setPoseTargets() {} };
  const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
  for (let i = 0; i < 300; i++) {
    full.receive({ type: 'beats', id: `r${i}`, speechBeats: { beats: [{ word: 'tilt', at: 0 }] } } as never);
    full.receive({ type: 'delta', id: `r${i}`, text: '好呀。' } as never);
    for (let f = 0; f < 5; f++) full.frame(0.1, lens, { x: 0, z: 0 }, body, true);
  }
  assert.ok(full.played.length > 0 && full.played.length <= 64, `${full.played.length}`);
});

test('her full-screen page lets go of everything it listens to', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const on: string[] = [], off: string[] = [];
  const hears = (name: string) => () => { on.push(name); return () => { off.push(name); }; };
  const api = { onHerAction: hears('action'), onUserGaze: hears('gaze'), onModelCard: hears('card'), onBlushCalibration: hears('blush'), onSpeechFace: hears('speech'),
    onMood: hears('mood'), getMood: async () => null, moodInteraction: async () => null };
  const motions = new HerOutMotions(api as never, () => 0);
  motions.dispose();
  assert.deepEqual([on.splice(0), off.splice(0)], [['action'], ['action']]);
  const page = new HerOut(touchSurface(() => 0).surface, api as never, { camera: null as never, pixels: () => 0, canTouch: () => true });
  page.dispose();
  assert.ok(on.length >= 6, on.join());
  assert.deepEqual(off.sort(), on.sort());
});

// ---- the picture -------------------------------------------------------------------------------------------------------------------------
test('the window moved to a screen with another scale: the next picture is drawn at that screen\'s pixels, set only when it changes', () => {
  const was = (globalThis as any).window, log: string[] = [];
  let ratio = 1;
  const renderer = { getPixelRatio: () => ratio, setPixelRatio: (value: number) => { ratio = value; log.push(`pixels ${value}`); }, render: () => { log.push('picture'); } };
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), { renderer, pixelProbe: { idle: true }, scene: {}, view: { camera: {} } });
  try {
    for (const screen of [1, 1, 1.25, 1.25, 2, 1]) { (globalThis as any).window = { devicePixelRatio: screen }; stage.render(); }
  } finally { (globalThis as any).window = was; }
  assert.deepEqual(log, ['picture', 'picture', 'pixels 1.25', 'picture', 'picture', 'pixels 1.5', 'picture', 'pixels 1', 'picture']);
});

test('the glass fog\'s element goes with the stage', () => {
  const root = new FakeDocument({} as never).createElement('div');
  for (let i = 0; i < 3; i++) {
    const fog = new WindowFog(Object.assign(root, { clientWidth: 480, clientHeight: 720 }) as unknown as HTMLElement);
    fog.frame(1 / 60, null, {} as never, true);
    assert.equal(root.children.length, 1);
    fog.dispose();
    assert.equal(root.children.length, 0);
  }
});

// ---- second look (2026-12-24) -------------------------------------------------------------------------------------------------------------
test('a yawn back half played when she was hidden is over when she is back; a short gap goes on', () => {
  for (const [away, goesOn] of [[600_000, false], [500, true]] as const) {
    const reactions = new WindowReactions(), owner = {};
    let nowMs = 1_000_000;
    const gates = { expressive: true, engaged: false, asleep: false, bodyOwned: false, handsRaised: [] } as never;
    const pose = { attention: 0, boost: 1, cue: { id: 'y1', kind: 'yawn', source: 'own', at: nowMs, strength: 1 } };
    const frames = (n: number) => { for (let i = 0; i < n; i++) { nowMs += 1000 / 60;
      reactions.frame(1 / 60, { owner: owner as never, pose, yawn: null, sleepCue: () => null, gates, game: false, proxy: null, fullBody: true, cover: () => {}, nowMs }, null); } };
    frames(60);
    assert.equal(reactions.reacting, true, 'the yawn is under way');
    nowMs += away;
    frames(1);
    assert.equal(reactions.reacting, goesOn, `${away} ms away`);
  }
});

test('a show asked for just as she comes back, before the first picture, plays; one asked for while nothing was drawn does not', () => {
  for (const [wait, plays] of [[5, true], [600_000, false]] as const) {
    let nowMs = 1_000_000;
    const reactions = new WindowReactions(null, null, () => nowMs), owner = {};
    const frame = () => { nowMs += 1000 / 60;
      reactions.frame(1 / 60, { owner: owner as never, pose: null, yawn: null, sleepCue: () => null, gates: null, game: false, proxy: null, fullBody: true, cover: () => {}, nowMs }, null); };
    frame();
    nowMs += 600_000; // away
    assert.equal(reactions.playExpression('shy', 1, support, owner)?.usable, true);
    nowMs += wait; // until the first picture
    frame();
    assert.equal(reactions.showing, plays, `${wait} ms before the first picture`);
  }
});

test('the page hidden or the window put away: her motions let go then, since no frame comes to do it (nothing plays on when she is back)', () => {
  const page = (globalThis as any).document;
  try {
    for (const way of ['page', 'window'] as const) {
      const log: string[] = [];
      const stage = Object.assign(Object.create(UnboundWindowStage.prototype), { motions: { notShown: () => log.push('motions') }, face: { arrive: () => log.push('face') }, forgetCursor() {}, tools: { modelGone() {} },
        physics: { setShown() {} }, pixelProbe: { cancel() {} }, syncPreviewPause() {}, hairPinch: null, hostVisible: true });
      (globalThis as any).document = { hidden: way === 'page' };
      if (way === 'page') stage.pageVisibility(); else stage.visibilityChanged(false);
      assert.deepEqual(log, ['face', 'motions'], `${way}: and while you are in danger her face is the worried one on the first frame back (I-313)`);
      (globalThis as any).document = { hidden: false };
      stage.pageVisibility(); stage.visibilityChanged(true);
      assert.deepEqual(log, ['face', 'motions'], 'back on screen lets go of nothing');
    }
  } finally { (globalThis as any).document = page; }
});

test('hide, cover, show, type, speak and pat in any order, thousands of times: one beat at most, none of her small things starts unseen, none plays on after being away', () => {
  let seed = 11;
  const dice = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const clock = { now: 1_000_000 }, live = new Set<() => void>();
  let starts = 0, seed2 = 5;
  const a = new WindowArbiter({ clock: () => clock.now, random: () => { seed2 = (seed2 * 16807) % 2147483647; return seed2 / 2147483647; },
    every: (_ms, run) => { live.add(run); return () => { live.delete(run); }; } });
  const command = a.player.command.bind(a.player);
  a.player.command = value => { if ((value as { type: string }).type === 'start') starts++; command(value); };
  const view = faceView({ primary: 'calm', companion: null }) as never;
  let away = 0, played = 0;
  for (let step = 0; step < 4000; step++) {
    assert.ok(live.size <= 1, `beats: ${live.size}`);
    const hidden = dice(4) === 0, seconds = 1 + dice(hidden ? 120 : 20);
    if (hidden) {
      const before = starts;
      for (let s = 0; s < seconds; s++) { clock.now += 1000; for (const run of [...live]) run(); }
      away += seconds;
      if (seconds >= 3) { assert.equal(live.size, 0, 'the beat rests'); assert.ok(starts - before <= 1, `started unseen: ${starts - before}`); }
      continue;
    }
    const speaking = dice(8) === 0, typing = dice(8) === 0;
    if (dice(10) === 0) a.touched();
    for (let f = 0; f < seconds * 10; f++) {
      clock.now += 100;
      a.situation({ shown: true, typing, waiting: false, speaking, playing: false, view }); a.start();
      a.frame(0.1, { sense: null, heightM: 1.55 }, false);
      if (away >= 3 && f === 0) assert.notEqual(a.player.stage, 'playing', 'nothing old goes on after being away');
      if (f % 10 === 9) for (const run of [...live]) run();
    }
    away = 0; played += a.player.stage === 'playing' ? 1 : 0;
  }
  assert.ok(starts > 50 && played > 0, `her small things still come (${starts})`);
  a.halt();
  assert.equal(live.size, 0);
});
