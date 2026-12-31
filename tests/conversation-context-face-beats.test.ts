// Round 3E (DeepSeek c613 §3; docs/claude/2026-12-20-one-wrist-one-owner.md): "the same context" is one predicate, her character, her mood
// token and her conversation (shared/mood/mood-context.ts), read by every stage check that lets go of what belonged to the last context.
// Round 3D made the mood token stay when the user starts a new conversation, and several checks still read the token alone: the window face
// kept the old conversation's held face beat, full screen's speech beats had no conversation reset at all (an unplayed beat of the old reply,
// or a late piece of it, still played), and a view of another conversation at the same revision was taken as the same one. The face is
// measured in its own frame loop at 30 and 60 fps: the beat lets go by easing (never a jump), as a new character or token already did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowFace, type WindowFaceEnv } from '../src/unbound/window-mode/window-face';
import { UnboundSpeechBeats, unboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { HerOut } from '../src/unbound/her/out-page';
import { Scene } from 'three';
import { REST_TARGETS, type MotionRequest } from '../src/unbound/motion/generator';
import { MoodViewLifetime } from '../src/mood/mood-view-lifetime';
import { sameMoodContext } from '../shared/mood/mood-context';
import type { MoodView } from '../shared/mood';
import type { UnboundBubble } from '../shared/unbound/scene';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

const view = (conversation?: string, token = 'same-token', characterId = 'char-a'): MoodView =>
  ({ ...faceView({ primary: 'calm', companion: null, characterId, token }), ...(conversation ? { conversation } : {}) });

test('the predicate: character, token and conversation; a key that appears or goes is another context', () => {
  assert.equal(sameMoodContext(view('c1'), view('c1')), true);
  assert.equal(sameMoodContext(view('c1'), view('c2')), false, 'a new conversation keeps the token');
  assert.equal(sameMoodContext(view('c1'), view('c1', 'another-token')), false);
  assert.equal(sameMoodContext(view('c1'), view('c1', 'same-token', 'char-b')), false);
  assert.equal(sameMoodContext(view('c1'), view()), false);
  assert.equal(sameMoodContext(view(), view()), true);
  assert.equal(sameMoodContext(null, null), true);
  assert.equal(sameMoodContext(view('c1'), null), false);
});

/** The held 'line' shy beat on the window face, then `next` one second on: the frames its shy shape stays up, and its largest step per frame. */
function heldBeat(next: MoodView, fps: number): { frames: number; maxStep: number } {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view('conv-1'));
  const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
  const dt = 1 / fps, shy = () => (face.frame(dt, env).expr as Record<string, number>).shy ?? 0;
  assert.equal(face.speechBeat('shy', true, false, 'line'), true, 'fixture: the beat plays in conv-1');
  for (let i = 0; i < fps; i++) shy();
  let last = shy();
  assert.ok(last > 0.1, `fixture: her shy face is up (${last.toFixed(3)})`);
  face.setMood(next);
  let frames = 0, maxStep = 0;
  for (let i = 0; i < fps * 4; i++) { const now = shy(); maxStep = Math.max(maxStep, Math.abs(now - last)); last = now; if (now > 0.02) frames = i + 1; }
  return { frames, maxStep };
}

for (const fps of [30, 60]) {
  test(`${fps} fps: a new conversation lets the old conversation's held face beat go, eased (DeepSeek c613 §3)`, () => {
    const moved = heldBeat(view('conv-2'), fps), same = heldBeat(view('conv-1'), fps), token = heldBeat(view('conv-1', 'another-token'), fps);
    console.log(`[3E face ${fps} fps] new conversation: up ${moved.frames} frames, max step ${moved.maxStep.toFixed(3)}; same: up ${same.frames}; new token: up ${token.frames}, max step ${token.maxStep.toFixed(3)}`);
    assert.ok(moved.frames < fps * 4, `the old conversation left: her shy face goes down (${moved.frames} frames)`);
    assert.equal(moved.frames, token.frames, 'exactly as a new mood token lets it go');
    assert.ok(moved.maxStep <= token.maxStep + 1e-9, 'eased the same way, never a jump');
    assert.equal(same.frames, fps * 4, 'the control: the same conversation keeps it held, up the whole time');
  });
}

// ---- full screen's speech beats -----------------------------------------------------------------------------------------------------
const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const home = { x: 0, z: -0.85 };
const gates = { shown: true, asleep: false, armsHeld: false };

function beatsStage(fps: number) {
  const asked: MotionRequest[] = [];
  const generator = { generate: (request: MotionRequest) => { asked.push(request); return { ...REST_TARGETS }; }, reset() {} };
  const body = { sense: {} as never, setPoseTargets() {} };
  const player = new UnboundSpeechBeats(generator as never, () => {});
  const tilt = (r: MotionRequest) => (r.intent as { tilt?: number }).tilt ?? 0;
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * fps); i++) player.frame(1 / fps, lens, home, body, true, gates); };
  return { player, asked, run, tilt };
}

for (const fps of [30, 60]) {
  test(`${fps} fps: full screen's beats leave with the conversation: nothing unplayed of it starts, a late piece of its reply starts nothing`, () => {
    const outcome = (next: MoodView | 'stop') => {
      const s = beatsStage(fps);
      s.player.setMood(view('conv-1'));
      s.player.receive({ id: 'a', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }, { word: 'lean-in', at: 8 }] } } as unknown as UnboundBubble);
      s.player.receive({ id: 'a', type: 'delta', text: '你好呀', rev: 1 } as UnboundBubble);
      s.run(0.5);
      assert.ok(s.player.played.includes('tilt'), 'fixture: her tilt plays');
      const from = s.asked.length;
      if (next === 'stop') s.player.cancel(); else s.player.setMood(next);
      if (next !== 'stop') s.player.receive({ id: 'a', type: 'delta', text: '今天过得怎么样呢', rev: 2 } as UnboundBubble); // the rest of the old reply comes late
      s.run(3);
      const after = s.asked.slice(from).map(s.tilt);
      const steps = after.slice(1).map((t, i) => Math.abs(t - after[i]));
      return { played: [...s.player.played], after, maxStep: Math.max(0, ...steps), end: Math.abs(after.at(-1) ?? 0), active: s.player.active };
    };
    const moved = outcome(view('conv-2')), same = outcome(view('conv-1')), stop = outcome('stop');
    console.log(`[3E beats ${fps} fps] new conversation: played ${moved.played.join(',')}, ${moved.after.length} frames to rest, tilt step max ${moved.maxStep.toFixed(4)} (a stop: ${stop.maxStep.toFixed(4)}); same: ${same.played.join(',')}`);
    assert.deepEqual(moved.played, ['tilt'], 'the old reply\'s lean-in never starts in the new conversation');
    assert.equal(moved.active, false, 'her beats have handed her back');
    assert.deepEqual(moved.after, stop.after, 'her tilt comes back exactly as on a stop (the springs; nothing cut)');
    assert.deepEqual(same.played, ['tilt', 'lean-in'], 'the control: the same conversation plays the rest of its reply');
  });
}

for (const fps of [30, 60]) {
  test(`${fps} fps: beats of the old conversation playing when it changes come back as on a stop, not played out`, () => {
    const outcome = (next: MoodView | 'stop' | null) => {
      const s = beatsStage(fps);
      s.player.setMood(view('conv-1'));
      s.player.receive({ id: 'a', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }, { word: 'lean-in', at: 2 }] } } as unknown as UnboundBubble);
      s.player.receive({ id: 'a', type: 'delta', text: '你好呀', rev: 1 } as UnboundBubble); // both beats' words are in
      s.run(1 / fps * 3);
      const from = s.asked.length, playedBefore = [...s.player.played];
      if (next === 'stop') s.player.cancel(); else if (next) s.player.setMood(next);
      s.run(3);
      return { playedBefore, played: [...s.player.played], after: s.asked.slice(from).map(s.tilt) };
    };
    const moved = outcome(view('conv-2')), stop = outcome('stop'), same = outcome(view('conv-1'));
    const rest = (a: number[]) => a.findIndex((t, i) => a.slice(i).every(x => Math.abs(x) < 1e-3));
    const step = (a: number[]) => Math.max(0, ...a.slice(1).map((t, i) => Math.abs(t - a[i])));
    console.log(`[3E beats playing ${fps} fps] playing at the change: ${moved.playedBefore.join(',')}; tilt at rest after: new conversation ${rest(moved.after)} frames, a stop ${rest(stop.after)}, same conversation ${rest(same.after)}; step max ${step(moved.after).toFixed(4)} (a stop ${step(stop.after).toFixed(4)})`);
    assert.deepEqual(moved.after, stop.after, 'what was playing comes back exactly as on a stop (the springs; nothing cut)');
    assert.notDeepEqual(same.after, stop.after, 'the control: in the same conversation her beats play on, unlike a stop');
  });
}

test('one revision never names two conversations: the windows refuse a view of another conversation at the same revision', () => {
  const life = new MoodViewLifetime();
  assert.equal(life.accept({ ...view('conv-1'), revision: 4 }), true);
  assert.equal(life.accept({ ...view('conv-1'), revision: 4 }), true, 'the same context at the same revision');
  assert.equal(life.accept({ ...view('conv-2'), revision: 4 }), false, 'another conversation at the same revision');
  assert.equal(life.accept({ ...view('conv-2'), revision: 5 }), true);
});

test('full screen\'s page hands each mood view to her speech beats too: another conversation there ends the old reply\'s beats', () => {
  Object.assign(globalThis, { innerWidth: 1600, innerHeight: 1000 });
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const outcome = (next: MoodView) => {
    const her = new HerOut({} as HTMLElement, null, { camera: null as never, pixels: () => 0, canTouch: () => true, scene: new Scene(), home: () => ({ xM: 0.3, depthM: 4 }), now: () => 0 }, random);
    const generator = { generate: () => ({ ...REST_TARGETS }), reset() {} };
    const player = unboundSpeechBeats(generator as never, her, null); // as main.ts
    const body = { sense: {} as never, setPoseTargets() {} }, run = (s: number) => { for (let i = 0; i < s * 30; i++) player.frame(1 / 30, lens, home, body, true, gates); };
    try {
      her.applyMood(view('conv-1'));
      player.receive({ id: 'a', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 0 }, { word: 'lean-in', at: 8 }] } } as unknown as UnboundBubble);
      player.receive({ id: 'a', type: 'delta', text: '你好呀', rev: 1 } as UnboundBubble);
      run(0.5);
      her.applyMood(next); // a view reaches the page (the touch input hands it over)
      player.receive({ id: 'a', type: 'delta', text: '今天过得怎么样呢', rev: 2 } as UnboundBubble);
      run(2);
      return [...player.played];
    } finally { her.dispose(); }
  };
  assert.deepEqual(outcome(view('conv-2')), ['tilt'], 'another conversation: the old reply\'s lean-in never starts');
  assert.deepEqual(outcome(view('conv-1')), ['tilt', 'lean-in'], 'the control: the same conversation plays on');
});
