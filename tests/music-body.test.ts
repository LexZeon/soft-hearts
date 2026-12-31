/**
 * Early feature music-body (docs/claude/2026-12-23-music-body.md): what she does in a song. Synthetic songs only (tests/helpers/music-fixtures.ts),
 * through the real analysers' samples and the real window code; the last tests on the real Gene frame loop.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { setEarlyOn } from '../shared/foundation/early-features';
import type { MoodView } from '../shared/mood';
import { MusicBody, musicBodyKeep } from '../src/stage/music-body/music-body';
import { MUSIC_BODY_KNOBS } from '../src/stage/music-body/knobs';
import { EVEN_TEMPER, musicTemper } from '../src/stage/music-body/temper';
import { springAt } from '../src/stage/music-body/moves';
import { musicShoulders, withMusicFace, writeMusicBody } from '../src/unbound/window-mode/window-music-body';
import { musicEnvOf } from '../src/unbound/window-mode/window-own-life';
import type { WindowMusic, WindowMusicEnv } from '../src/unbound/window-mode/window-music';
import { HerOutSenses } from '../src/unbound/her/out-senses';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { loadMusicForEngine } from '../src/stage';
import { geneFigure } from './helpers/unbound-gene';
import { WindowUnderLayer } from '../src/unbound/window-mode/window-under-layer';
import { stillMove } from '../src/stage/music-body/moves';
import { Quaternion, Vector3 } from 'three';
import { landings, musicWriteRun, type MusicWriteRun, type WrittenFrame } from './helpers/music-landing';
import { structuredSong } from './helpers/music-fixtures';
import { analyserSamples } from './helpers/listen-audio';
import { listenRun } from './helpers/window-listen-run';
import { DEG, musicBaseEnv, windowMusicRun } from './helpers/window-music-run';
import { faceView } from './helpers/window-face-fixture';

afterEach(() => setEarlyOn([]));
const chin = (f: WrittenFrame) => f.head[0]!, low = (f: WrittenFrame) => -f.lift;
interface Now { t: number; drive: number; quiet: number; lids: number; atYou: number; down: number; smile: number; pulse: number; hit: number }
const log = (out: Now[]) => (t: number, music: WindowMusic) => { const s = (music.readout() as { body?: { drive: number; quiet: number; hit: number } }).body, f = music.face; if (s) out.push({ t, drive: s.drive, quiet: s.quiet, hit: s.hit, lids: f?.lids ?? 0, atYou: f?.atYou ?? 0, down: f?.down ?? 0, smile: f?.smile ?? 0, pulse: f?.pulse ?? 0 }); };
const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
/** Top to bottom of `pick` over one stretch. */
const span = (run: MusicWriteRun, pick: (f: WrittenFrame) => number, from: number, to: number) => { const v = run.frames.filter(f => f.t >= from && f.t < to).map(pick); return Math.max(...v) - Math.min(...v); };
/** The largest change of speed between two frames (per s²): a step in where she is would stand far out of it. */
const jerk = (run: MusicWriteRun, pick: (f: WrittenFrame) => number, from: number, to: number) => { const f = run.frames.filter(x => x.t >= from && x.t < to); let top = 0;
  for (let i = 2; i < f.length; i++) { const dt = f[i]!.t - f[i - 1]!.t; top = Math.max(top, Math.abs(pick(f[i]!) - 2 * pick(f[i - 1]!) + pick(f[i - 2]!)) / dt / dt); } return top; };

test('off: nothing of it exists, her dance and nod as before; "always dance" keeps the confirmed dance with it on', async () => {
  const off = await musicWriteRun('pop', { seconds: 20 });
  assert.equal((off.music.readout() as { body?: unknown }).body, undefined); assert.equal(off.music.face, null);
  const always = await musicWriteRun('pop', { seconds: 20, settings: { alwaysDance: true, strength: 1 } });
  setEarlyOn(['music-body']);
  const on = await musicWriteRun('pop', { seconds: 20, settings: { alwaysDance: true, strength: 1 } });
  assert.deepEqual(on.frames, always.frames, 'always dance: the same frames with the feature on');
  assert.equal(on.music.face, null);
});

test('she comes down on the beat, at 60 and 30 frames a second and four tempos (before: 87-175 ms off in the middle)', async () => {
  setEarlyOn(['music-body']);
  for (const [kind, tempo, fps] of [['pop', 1, 60], ['pop', 1, 30], ['pop', 1.12, 60], ['bright', 1, 60], ['bright', 1, 30], ['bright', 0.9, 60], ['pop', 0.8, 60]] as const) {
    const song = structuredSong(kind, 77, { tempo }), verse = song.sections[1]!, chorus = song.sections[2]!, run = await musicWriteRun(song, { fps, seconds: chorus.to });
    for (const [what, pick] of [['chin', chin], ['body', low]] as const) {
      const l = landings(run, pick, (verse.from + verse.to) / 2, chorus.to), name = `${kind} ${Math.round(song.bpm)} at ${fps}: ${what} ${JSON.stringify(l)}`;
      assert.ok(l.n >= 20, name); assert.ok(l.abs <= 25, name); assert.ok(l.within50 >= 0.9, name);
    }
  }
});

test('the sections differ: small in the verse, open and looking at you in the chorus, slow with her eyes shut in the quiet part, up to you at the end', async () => {
  setEarlyOn(['music-body']);
  const seen: Now[] = []; let ended = 0;
  const run = await musicWriteRun('pop', { tail: 6, each: log(seen), ended: () => ended++ });
  const [, verse, chorus, bridge] = run.song.sections, over = (from: number, to: number, pick: (n: Now) => number) => mean(seen.filter(n => n.t >= from && n.t < to).map(pick));
  const v = [verse!.from + 8, verse!.to] as const, c = [chorus!.from + 5, chorus!.to] as const, b = [bridge!.from + 4, bridge!.to] as const, last = run.song.sections.at(-1)!.to;
  assert.ok(over(...c, n => n.drive) > over(...v, n => n.drive) + 0.25);
  // Side to side, down and the twist together (which one leads changes every two bars).
  const wide = (from: number, to: number) => span(run, f => f.side, from, to) / 0.3 + span(run, low, from, to) / 0.1 + span(run, f => f.chest[1]!, from, to) / 0.09;
  assert.ok(wide(...c) > 1.4 * wide(...v), `wider in the chorus: ${wide(...c)} ${wide(...v)}`);
  assert.ok(over(...c, n => n.atYou) > 0.35 && over(...c, n => n.smile) > 0.1 && over(...c, n => n.lids) < 0.05);
  assert.ok(over(...b, n => n.quiet) > 0.7 && Math.max(...seen.filter(n => n.t >= b[0] && n.t < b[1]).map(n => n.lids)) > 0.8 && over(...b, n => n.atYou) < 0.1);
  // Quiet: no more beat on her, only the slow sway.
  assert.ok(span(run, chin, b[0] + 1, b[1]) < 0.45 * span(run, chin, ...c)); assert.ok(span(run, f => f.side, ...b) > 0.05);
  // The end: her eyes stay shut a moment, then she looks at you, and it is told once.
  const shut = seen.filter(n => n.t > last + 0.3 && n.t < last + 1.4).map(n => n.lids), look = seen.filter(n => n.t > last + 2 && n.t < last + 4);
  assert.ok(Math.max(...shut) > 0.6); assert.ok(Math.max(...look.map(n => n.atYou)) > 0.7); assert.ok(Math.min(...look.map(n => n.lids)) < 0.1);
  assert.equal(ended, 1);
  const rest = run.frames.at(-1)!;
  assert.deepEqual([...rest.head, ...rest.chest, ...rest.center, rest.lift, rest.side].map(x => Math.abs(x) < 1e-5), new Array(11).fill(true), 'still again');
});

test('I-227: while she speaks she keeps moving, smaller, and nothing jumps on the way in or out', async () => {
  setEarlyOn(['music-body']);
  for (const fps of [60, 30]) {
    const speaking = (t: number) => ({ speaking: t >= 36 && t < 42 }), run = await musicWriteRun('pop', { fps, seconds: 48, env: speaking }), free = await musicWriteRun('pop', { fps, seconds: 48 });
    for (const [name, pick, from, to] of [['body', (f: WrittenFrame) => f.side, 0.3, 0.75], ['head', chin, 0.12, 0.6]] as const) {
      const share = span(run, pick, 38, 42) / span(free, pick, 38, 42);
      assert.ok(share > from && share < to, `${name} at ${fps}: ${share}`);
      assert.ok(jerk(run, pick, 35, 47) <= 1.15 * jerk(free, pick, 30, 47), `${name} at ${fps}: no step`);
    }
    const l = landings(run, low, 37.5, 42); assert.ok(l.n >= 6 && l.abs <= 25, `still on the beat: ${JSON.stringify(l)}`);
  }
});

test('who else holds her: a touch and sleep take it all, the mouse resting on her nothing, the least of several wins', () => {
  assert.deepEqual(musicBodyKeep([]), { body: 1, head: 1, face: 1 });
  assert.deepEqual(musicBodyKeep(['speech', 'direct-interaction']), { body: 0, head: 0, face: 0 });
  assert.deepEqual(musicBodyKeep(['asleep']), { body: 0, head: 0, face: 0 });
  assert.equal(musicBodyKeep(['hover', 'speech']).body, MUSIC_BODY_KNOBS.keep.speech.body);
  const env = (over: object) => musicEnvOf({ ...musicBaseEnv(), ...over } as never) as WindowMusicEnv;
  assert.equal(env({ hover: true }).hoverOnly, true); assert.equal(env({ hover: true, pat: true }).hoverOnly, undefined); assert.equal(env({ hover: true, pat: true }).touched, true);
});

const mood = (over: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C', number>> = {}): MoodView => { const view = faceView({ primary: 'playful', companion: null }); const values = { ...view.snapshot.values }; for (const [k, d] of Object.entries(over)) values[k as 'D'] += d!; view.snapshot = { ...view.snapshot, values }; return view; };
test('her mood: exactly even at her own baseline; the same song in other moods is measurably another dance', () => {
  const at = mood(); at.snapshot = { ...at.snapshot, values: { ...at.snapshot.values, ...at.parameters.baseline } };
  assert.deepEqual(musicTemper(null), EVEN_TEMPER);
  const even = musicTemper(at), t = (over: Parameters<typeof mood>[0]) => { const v = mood(over); v.snapshot.values = { ...at.snapshot.values, ...Object.fromEntries(Object.entries(over ?? {}).map(([k, d]) => [k, at.snapshot.values[k as 'D'] + d!])) } as never; return musicTemper(v); };
  for (const [key, value] of Object.entries(even)) if (key !== 'nature' && key !== 'sleepy') assert.ok(Math.abs(value - 1) < 1e-9, `${key} ${value}`);
  assert.ok(t({ D: 25, N: 20 }).size > 1.15 * even.size && t({ D: -25, N: -20 }).size < 0.9 * even.size, 'D and N');
  assert.ok(t({ C: 40 }).size < 0.92 * even.size && t({ C: 40 }).look < 0.8, 'C');
  assert.ok(t({ E: 30 }).shut > 1.1 && t({ E: 30 }).slow > 1.05, 'E'); assert.ok(t({ O: 30 }).look > 1.1, 'O');
  // Her character: a lively card and a restrained one (the tendencies come from the card's own numbers).
  assert.ok(even.nature > 0.5 && even.nature < 1.7); assert.equal(t({ D: 25 }).nature, even.nature, 'her character is not her mood');
  const bold = mood(), shy = mood(); bold.parameters.weights.playful = 1.6; bold.parameters.intensity.expression = 70; shy.parameters.weights.playful = 0.6; shy.parameters.intensity.expression = 30;
  assert.ok(musicTemper(bold).nature > 1.4 * musicTemper(shy).nature, `${musicTemper(bold).nature} ${musicTemper(shy).nature}`);
});
test('two moods through the whole song: the brighter one moves more', async () => {
  setEarlyOn(['music-body']);
  const c = structuredSong('pop').sections[2]!, up = await musicWriteRun('pop', { seconds: c.to, view: mood({ D: 25, N: 20 }) }), down = await musicWriteRun('pop', { seconds: c.to, view: mood({ D: -8, N: -10, C: 25 }) });
  const big = span(up, low, c.from + 5, c.to), small = span(down, low, c.from + 5, c.to);
  assert.ok(big > 1.2 * small && small > 0, `${big} ${small}`);
});

test('a song without a beat: a slow sway, never a nod to a beat that is not there', async () => {
  setEarlyOn(['music-body']);
  const seen: Now[] = [], run = await musicWriteRun('ambient', { seconds: 60, each: log(seen) });
  const v = run.frames.filter(f => f.t > 25); let turns = 0;
  for (let i = 1; i + 1 < v.length; i++) if ((v[i]!.side - v[i - 1]!.side) * (v[i + 1]!.side - v[i]!.side) < 0) turns++;
  assert.ok(turns / 35 < 1.4, `${turns} turns in 35 s`);
});

test('the face: laid on what she has, never over a stronger one; none: the very same frame', () => {
  const base = { expr: { smileEyes: 0.6 }, softLids: 0.1, gaze: { allowed: true, pull: 0.8, x: 0.5, y: 0.2 }, softFace: { stress: 0 } } as never, rig = { slots: { smileEyes: 1, mouthSmile: 2 }, scales: new Map([[1, 1], [2, 0.5]]) } as never;
  assert.equal(withMusicFace(base, null, rig), base);
  const out = withMusicFace(base, { smileEyes: 0.3, smile: 0.4, brow: 0.5, wide: 0, lids: 0.9, atYou: 1, down: 0, aside: 0, pulse: 0.7 }, rig) as unknown as { expr: Record<string, number>; softLids: number; gaze: { x: number; pull: number }; softFace: { beat: number } };
  assert.equal(out.expr.smileEyes, 0.6); assert.equal(out.expr.mouthSmile, 0.2); assert.equal(out.expr.browUp, undefined, 'no such shape on this model'); assert.equal(out.softLids, 0.9);
  assert.equal(out.gaze.x, 0); assert.equal(out.softFace.beat, 0.7);
});

test('the springs: what they are late by is what the goal runs ahead by', () => {
  const at = springAt({ hz: 3, damping: 0.7 }, 0.6); assert.ok(at.lateS > 0.05 && at.lateS < 0.12 && at.share > 0.6 && at.share < 1.1);
  const body = new MusicBody(); assert.equal(body.still, true); body.frame(1 / 60, { now: 1, view: null, on: false, tier: 'none', owners: [], strength: 0.7, period: 0 }); assert.equal(body.still, true);
});

test('on Gene, the real frame loop at 60 and 30: she moves with it more than she nodded before, on the same smooth terms', async () => {
  const run = (fps: number) => windowMusicRun(fps, 26, (t, c) => { if (t === 1) c.own.music.setEnabled(true); c.hearing = t >= 1; c.env = { ...c.env, speaking: t >= 18 && t < 22 }; }, { view: mood(), settings: {} });
  const step = (frames: Awaited<ReturnType<typeof run>>['frames'], fps: number, from: number, to: number) => { let top = 0; // the unexpected step: this frame's turn against the last one's, degrees
    for (let i = Math.max(2, from * fps); i < Math.min(frames.length, to * fps); i++) frames[i]!.forEach((q, b) => { const a = frames[i - 1]![b]!, z = frames[i - 2]![b]!; const want = a.clone().multiply(z.clone().invert()).multiply(a); top = Math.max(top, want.angleTo(q) * DEG); }); return top; };
  const travel = (frames: Awaited<ReturnType<typeof run>>['frames'], fps: number, from: number, to: number) => { let sum = 0; for (let i = from * fps; i < to * fps; i++) sum += frames[i]![0]!.angleTo(frames[i - 1]![0]!) * DEG + frames[i]![1]!.angleTo(frames[i - 1]![1]!) * DEG; return sum / (to - from); };
  for (const fps of [60, 30]) {
    setEarlyOn([]); const before = await run(fps);
    setEarlyOn(['music-body']); const after = await run(fps);
    const b = { step: step(before.frames, fps, 2, 26), talk: travel(before.frames, fps, 19, 22), sing: travel(before.frames, fps, 12, 18) }, a = { step: step(after.frames, fps, 2, 26), talk: travel(after.frames, fps, 19, 22), sing: travel(after.frames, fps, 12, 18) };
    if (process.env.SHOW) console.log(fps, 'before', b, 'after', a);
    assert.ok(a.sing > b.sing, `${a.sing} ${b.sing}`); assert.ok(a.talk > b.talk, `talking: ${a.talk} ${b.talk}`);
    assert.ok(a.step < (fps === 60 ? 0.6 : 2), `unexpected step ${a.step}° (before ${b.step})`);
  }
});

test('on Gene: a shrug lifts her shoulders and leaves her folded hands together (before: the arms turned with them and the fingers went through each other)', async () => {
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 4 }), mesh = fixture.mesh, at = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
  try {
    for (let i = 0; i < 30; i++) figure.frame(1 / 30);
    const read = () => { mesh.updateMatrixWorld(true); const l = at('左手首').getWorldPosition(new Vector3()), r = at('右手首').getWorldPosition(new Vector3());
      return { apart: l.clone().sub(r), left: l, turn: at('左腕').getWorldQuaternion(new Quaternion()), shoulder: at('左肩').getWorldQuaternion(new Quaternion()) }; };
    const rest = read(), layer = new WindowUnderLayer([]), knobs = MUSIC_BODY_KNOBS.body;
    writeMusicBody(layer.port, { center: null, chest: null, head: null, height: 20, shoulders: musicShoulders(mesh) }, { ...stillMove(), shoulderLeft: 1.6 * knobs.shoulder, shoulderRight: 0.6 * knobs.shoulder }, 0);
    const up = read(), cm = 160 / 20, slid = up.apart.clone().sub(rest.apart).length() * cm;
    assert.ok(up.shoulder.angleTo(rest.shoulder) > 0.07, 'the shoulder does lift');
    assert.ok(up.turn.angleTo(rest.turn) < 1e-3, `her arm keeps its own turn: ${up.turn.angleTo(rest.turn)}`);
    assert.ok(slid < 0.8, `her hands stay on each other: ${slid.toFixed(2)} cm`);
    layer.restore(); assert.ok(read().left.distanceTo(rest.left) < 1e-6, 'and all of it is put back');
  } finally { figure.dispose(); fixture.close(); }
});

test('I-227 with 分级倾听: you write to her in a song: what her hands do stops as before, the sway goes on, small while she listens and half while she answers', async () => {
  // Found in the real app (2026-12-23): the listening held the whole music clock at 0 until her answer was over, so she stood still for the seconds she spoke.
  const script = { listening: true, music: 1, ownChoice: true, cues: [{ at: 14, cue: 'sent' as const }], answering: [[16, 21]] as [number, number][], voice: 'steady' as const };
  setEarlyOn(['music-body']);
  for (const fps of [60, 30]) {
    const frames = await listenRun(fps, 26, script), at = (from: number, to: number) => frames.filter(f => f.t >= from && f.t < to);
    const sway = (from: number, to: number) => { const v = at(from, to); let sum = 0; for (let i = 1; i < v.length; i++) sum += v[i]!.turns[0]!.angleTo(v[i - 1]!.turns[0]!) * DEG; return sum / (to - from); };
    const beats = (from: number, to: number) => { const v = at(from, to); return (v.at(-1)!.song!.beat - v[0]!.song!.beat) / (to - from); };
    assert.ok(Math.min(...at(15, 20).map(f => f.listen.rate)) === 0, 'what she was doing does stop');
    for (const [from, to, what] of [[14.5, 16, 'listening'], [17, 21, 'answering']] as const) {
      assert.ok(beats(from, to) > 1.7, `${what} at ${fps}: the beat goes on: ${beats(from, to)}`);
      assert.ok(sway(from, to) > 0.2 * sway(9, 14), `${what} at ${fps}: she still sways: ${sway(from, to)} of ${sway(9, 14)}`);
    }
    assert.ok(at(15.5, 16).every(f => f.song!.body < 0.5 && f.song!.face < 0.1), 'small while you are heard, her face is yours');
    let top = 0; // the unexpected step: this frame's turn against the last one's
    for (let i = 2; i < frames.length; i++) frames[i]!.turns.forEach((q, b) => { const a = frames[i - 1]!.turns[b]!, z = frames[i - 2]!.turns[b]!; top = Math.max(top, a.clone().multiply(z.clone().invert()).multiply(a).angleTo(q) * DEG); });
    if (process.env.SHOW) console.log(fps, 'sway', sway(9, 14), sway(14.5, 16), sway(17, 21), 'step', top);
    assert.ok(top < (fps === 60 ? 0.6 : 2), `unexpected step ${top}`);
  }
});

test('a page that stalls: frames seconds apart, samples late, lost or all at once: always finite, never out of bounds', () => {
  setEarlyOn(['music-body']);
  const samples = analyserSamples(structuredSong('pop').pcm, { offset: 0 });
  for (let seed = 1; seed <= 12; seed++) {
    let s = seed; const random = () => { s = s * 16807 % 2147483647; return s / 2147483647; };
    const body = new MusicBody(seed); let now = 0, next = 0;
    while (now < 95) {
      const dt = random() < 0.05 ? random() * 12 : random() < 0.3 ? random() * 0.5 : 1 / 60; now += dt;
      if (random() < 0.8) while (next < samples.length && samples[next]!.time <= now) body.hear(samples[next++]!, now);
      body.frame(dt, { now, view: null, on: true, tier: 'nod', owners: [], strength: 0.7, period: 0.6 });
      for (const v of [...Object.values(body.moves.now), ...Object.values(body.faces.now)]) assert.ok(Number.isFinite(v) && Math.abs(v) < 5, `seed ${seed} at ${now}`);
    }
  }
});

test('full screen: the same, on the page\'s own path; she keeps moving while she speaks', async () => {
  setEarlyOn(['music-body']);
  const { fixture, figure } = await geneFigure({ xM: 0.3, depthM: 4 }), samples = analyserSamples(structuredSong('pop').pcm, { offset: 0 }), listeners: Record<string, (v: unknown) => void> = {};
  let now = 0, next = 0;
  const api = { onDance: (cb: (v: unknown) => void) => { listeners.dance = cb; return () => {}; }, onMusicSettings: (cb: (v: unknown) => void) => { listeners.settings = cb; return () => {}; }, herFact: async () => true };
  const senses = new HerOutSenses(api as never, () => ({ ok: true }) as never, { musicFace: () => ({ performPick: () => null, setTint: () => {} }) as never, hasSpeechFace: false }, () => {}, () => now);
  senses.music.load(await loadMusicForEngine()); senses.attach(figure); listeners.settings!({ alwaysDance: false, strength: 0.7 });
  const view = faceView({ primary: 'calm', companion: null }), env = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false, hover: false, pinch: false, pulled: false,
    asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const seen: { t: number; move: number[]; lids: number }[] = [];
  try {
    for (let i = 0; i < 56 * 60; i++) {
      now += 1000 / 60; const t = now / 1000;
      while (next < samples.length && samples[next]!.time <= t) listeners.dance!({ id: 'cap-system-audio', source: 'system-audio', revision: 1, sample: samples[next++]! });
      const out = senses.frame(1 / 60, { env: { ...env, speaking: t >= 40 && t < 47 }, view, walking: false, base: null, game: false, proxy: null, yawn: null, sleepCue: () => null, gates: null, fullBody: true, cover: () => {} } as never);
      const body = (senses.music as unknown as { body: MusicBody | null }).body;
      seen.push({ t, move: body ? [...Object.values(body.moves.now)] : [], lids: out.musicFace?.lids ?? 0 });
    }
    // Every part together: which one she leans on changes every two bars.
    const travel = (from: number, to: number) => { const v = seen.filter(f => f.t >= from && f.t < to).map(f => f.move); return v[0]!.reduce((sum, _, c) => sum + Math.max(...v.map(m => m[c]!)) - Math.min(...v.map(m => m[c]!)), 0); };
    assert.ok(travel(33, 40) > 1.3 * travel(20, 28) && travel(20, 28) > 0, `the chorus opens up: ${travel(20, 28)} -> ${travel(33, 40)}`);
    assert.ok(travel(42, 46.5) > 0.3 * travel(33, 40) && travel(42, 46.5) < 0.8 * travel(33, 40), `speaking: ${travel(42, 46.5)}`);
    assert.ok(Math.max(...seen.filter(f => f.t > 50).map(f => f.lids)) > 0.6, 'the quiet part: her eyes close');
  } finally { senses.dispose(); figure.dispose(); fixture.close(); }
});
