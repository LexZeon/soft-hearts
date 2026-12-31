/**
 * Early feature music-body, what the second look at it found (docs/claude/2026-12-23-music-body.md「第二个人试出来的」): her face is yours the
 * moment you talk to her, it does not smile over a hurt, it stays away while 自动表现 is paused, no half-shut lids, no stare for a whole song.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { setEarlyOn } from '../shared/foundation/early-features';
import type { MoodView } from '../shared/mood';
import { MUSIC_BODY_KNOBS } from '../src/stage/music-body/knobs';
import { MusicBody } from '../src/stage/music-body/music-body';
import { MusicFaces } from '../src/stage/music-body/face';
import { EVEN_TEMPER } from '../src/stage/music-body/temper';
import type { WindowMusic, WindowMusicEnv } from '../src/unbound/window-mode/window-music';
import { musicEnvOf } from '../src/unbound/window-mode/window-own-life';
import { Scene } from 'three';
import { bubbleLink } from '../src/unbound/bubble-link';
import { HerOut } from '../src/unbound/her/out-page';
import type { HerOutSenses } from '../src/unbound/her/out-senses';
import { UnboundIdleLayer } from '../src/unbound/motion/unbound-idle';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { geneFigure } from './helpers/unbound-gene';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { structuredSong } from './helpers/music-fixtures';
import { analyserSamples } from './helpers/listen-audio';
import { musicWriteRun } from './helpers/music-landing';
import { musicBaseEnv } from './helpers/window-music-run';
import { faceView } from './helpers/window-face-fixture';
import { listenRun } from './helpers/window-listen-run';

afterEach(() => setEarlyOn([]));
interface Seen { t: number; lids: number; smileEyes: number; smile: number; atYou: number; tier: string | null }
const NO_FACE = { lids: 0, smileEyes: 0, smile: 0, atYou: 0 };
const watch = (out: Seen[]) => (t: number, music: WindowMusic) => { const { lids, smileEyes, smile, atYou } = music.face ?? NO_FACE; out.push({ t, lids, smileEyes, smile, atYou, tier: music.getState().tier }); };
const top = (seen: Seen[], pick: (s: Seen) => number, from = 0, to = Infinity) => Math.max(...seen.filter(s => s.t >= from && s.t < to).map(pick));
const song = structuredSong('pop', 77), [, , chorus, bridge] = song.sections;

async function sung(view: MoodView, env?: (t: number) => Partial<WindowMusicEnv>, seconds = 60): Promise<{ seen: Seen[]; run: Awaited<ReturnType<typeof musicWriteRun>> }> {
  setEarlyOn(['music-body']);
  const seen: Seen[] = [], run = await musicWriteRun(song, { fps: 30, seconds, view, env, each: watch(seen) });
  return { seen, run };
}

test('you talk to her in a quiet stretch: her eyes open before anything else of hers stops (found: shut from your first key until her answer had begun)', async () => {
  const from = bridge!.from + 6, { seen, run } = await sung(faceView({ primary: 'playful', companion: null }), t => t >= from ? { answering: true } : {});
  assert.ok(top(seen, s => s.lids, from - 1, from) > 0.8, 'she was listening with her eyes shut');
  assert.ok(top(seen, s => s.lids, from + 0.8, from + 3) < 0.12, `open within 0.8 s: ${top(seen, s => s.lids, from + 0.8, from + 3)}`);
  const sway = run.frames.filter(f => f.t > from + 1).map(f => f.side); assert.ok(Math.max(...sway) - Math.min(...sway) > 0.02, 'and she still sways');
  assert.equal(musicEnvOf({ ...musicBaseEnv(), thinking: true } as never).answering, true);
  assert.equal(musicEnvOf({ ...musicBaseEnv(), preparing: true } as never).answering, true);
  assert.equal('answering' in musicEnvOf(musicBaseEnv()), false);
});

test('the first keys you type reach her face through 分级倾听\'s eyes, while her body still goes on', async () => {
  setEarlyOn(['music-body']);
  const frames = await listenRun(30, 16, { listening: true, music: 1, ownChoice: true, cues: [10, 10.4, 10.8, 11.2].map(at => ({ at, cue: 'typing' as const })) });
  const at = (t: number) => frames.find(f => f.t >= t)!;
  assert.ok(at(9.9).song!.face > 0.9, 'before: her face is in the song');
  assert.ok(at(10.9).listen.rate > 0.5, 'what she does has not stopped');
  assert.ok(at(10.9).song!.face < 0.2, `her face is yours: ${at(10.9).song!.face}`);
});

test('自动表现 paused: nothing of the song on her face or body', async () => {
  const { seen, run } = await sung(faceView({ primary: 'playful', companion: null, expressions: false }));
  for (const pick of [(s: Seen) => s.lids, (s: Seen) => s.smileEyes, (s: Seen) => s.smile, (s: Seen) => s.atYou]) assert.equal(top(seen, pick), 0);
  assert.ok(run.frames.every(f => f.side === 0 && f.lift === 0));
});

test('sad, cross or hurt: no smile with her eyes in the chorus; hurt: her face is left alone', async () => {
  const low = { D: 20, O: 40, E: 25, N: 40, C: 75 }, sad = faceView({ primary: 'sad', companion: null, values: low }), hurt = faceView({ primary: 'sad', companion: null, values: low });
  hurt.snapshot = { ...hurt.snapshot, hurt: { kind: 'sad', depth: 60, minutes: 1, coaxed: 0, cause: 'test', felt: low } } as never;
  assert.ok(top((await sung(sad)).seen, s => s.smileEyes) < 0.15);
  const h = (await sung(hurt)).seen; assert.equal(top(h, s => s.smile), 0); assert.equal(top(h, s => s.lids), 0); assert.equal(top(h, s => s.atYou), 0);
  assert.ok(top((await sung(faceView({ primary: 'playful', companion: null }))).seen, s => s.smileEyes, chorus!.from, chorus!.to) > 0.8, 'as she usually is she does');
});

test('half in it (she does not feel like moving, you move her window): her lids never hang half shut', async () => {
  const { seen } = await sung(faceView({ primary: 'playful', companion: null }), () => ({ behaviorBlocked: true }));
  assert.ok(top(seen, s => s.lids) < 0.25, `${top(seen, s => s.lids)}`);
});

test('a song that is full from end to end: she looks at you often, never for minutes, and her smile settles', () => {
  let s = 5; const random = () => { s = s * 16807 % 2147483647; return s / 2147483647; };
  const faces = new MusicFaces(random); let with_ = 0, longest = 0, run = 0, first = 0, last = 0;
  for (let i = 0; i < 180 * 30; i++) {
    const f = faces.frame(1 / 30, { drive: 1, quiet: 0, rise: 0, hit: 0, endS: -1, share: 1, temper: EVEN_TEMPER, pulse: 0 });
    if (f.atYou > 0.4) { with_++; run++; longest = Math.max(longest, run); } else run = 0;
    if (i > 60 && i < 150) first = Math.max(first, f.smile); if (i > 150 * 30) last = Math.max(last, f.smile);
  }
  assert.ok(with_ / (180 * 30) > 0.45 && with_ / (180 * 30) < 0.8, `${with_ / (180 * 30)}`);
  assert.ok(longest / 30 < MUSIC_BODY_KNOBS.face.lookS[1] + 2.5, `the longest look: ${longest / 30} s`);
  assert.ok(last < 0.7 * first && last > 0.3, `${first} ${last}`);
});

test('a break in the song is not its end: she holds still for it and goes on, no closed eyes, no look up, nothing told (found: any gap over 0.35 s played the whole ending over the chorus and counted as a song heard together)', () => {
  for (const gap of [0.4, 0.8, 1.2]) {
    const pcm = Float32Array.from(song.pcm), from = 38; pcm.fill(0, from * 48_000, Math.round((from + gap) * 48_000));
    const samples = analyserSamples(pcm, { offset: 0 }), body = new MusicBody(3); let next = 0, ended = 0, lids = 0, back = 0;
    for (let i = 0; i < (from + 8) * 60; i++) {
      const t = i / 60; while (next < samples.length && samples[next]!.time <= t) body.hear(samples[next++]!, t);
      if (body.frame(1 / 60, { now: t, view: null, on: true, tier: 'dance', owners: [], strength: 0.7, period: 0.6 }).ended) ended++;
      if (t > from) lids = Math.max(lids, body.face.lids); if (t > from + gap + 1) back = Math.max(back, body.getState().body);
    }
    assert.equal(ended, 0, `${gap} s`); assert.ok(lids < (gap > 1 ? 0.6 : 0.2), `${gap} s: ${lids}`); assert.ok(back > 0.95, 'and she goes on');
  }
});

test('a slow song whose beat she cannot find: she sways, and its chorus still turns her to you a little (found: nothing at all on her face)', async () => {
  setEarlyOn(['music-body']);
  const slow = structuredSong('dark', 31), full = slow.sections[2]!, seen: Seen[] = [];
  await musicWriteRun(slow, { fps: 30, seconds: full.to, view: faceView({ primary: 'happy', companion: null }), each: watch(seen) });
  const look = top(seen, s => s.atYou, full.from + 4, full.to); assert.ok(look > 0.15 && look < 0.6, `${look}`);
});

test('out in full screen: the line you send gives you her face at once, before her thinking look comes (found in the real app: eyes shut for three more seconds)', async () => {
  Object.assign(globalThis, { innerWidth: 1600, innerHeight: 1000 });
  const { fixture, figure } = await geneFigure({ xM: 0.3, depthM: 4 }), idle = new UnboundIdleLayer(async h => createBundledIdle(h, await shippedIdle(), 7)), world = new Scene();
  idle.attach(figure, figure.heightM); await new Promise(resolve => setTimeout(resolve, 20)); world.add(fixture.mesh);
  const her = new HerOut({} as HTMLElement, null, { camera: null as never, pixels: () => 0, canTouch: () => true, scene: world, home: () => ({ xM: 0.3, depthM: 4 }), now: () => 0 }, () => 0.5);
  try {
    her.attach(figure, measureWindowModel(fixture.mesh, null, true), { reviewed: true, url: 'gene' }, null);
    const music = (her as unknown as { senses: HerOutSenses }).senses.music, frame = music.frame.bind(music), seen: boolean[] = [];
    music.frame = (delta, env, clock) => { seen.push(env.answering === true); frame(delta, env, clock); };
    const step = () => her.frame(1 / 60, idle.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: false, walking: false, pulled: false, breath: 0.5, pointer: null });
    step(); her.userSaid(); step(); her.replyMoved(); step(); her.replyAwaited(); step(); her.replyMoved(); step();
    assert.deepEqual(seen, [false, true, false, true, false], 'typed; answered; the three dots (a spoken line has only those); answered');
  } finally { her.dispose(); figure.dispose(); fixture.close(); }
});

test('out in full screen: the three dots of a reply on its way reach her (the only word her page has of a spoken line)', () => {
  let awaited = 0; const none = () => {};
  const link = bubbleLink({ director: { currentCue: {}, setCue: none } as never, gate: { receive: none, settleBefore: none } as never, beats: { receive: none }, her: { replyMoved: none, play: null as never, replyAwaited: () => { awaited++; } } });
  link({ id: 'r1', type: 'waiting', text: '' } as never); assert.equal(awaited, 1);
  link({ id: 'r1', type: 'delta', text: 'hi' } as never); assert.equal(awaited, 1);
});
