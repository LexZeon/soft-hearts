// 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md), the small window: her answer as the engine plays it (the real performer and arm layer,
// real models, 60 and 30 fps), a model that cannot raise the fingers, the taps that stay as they were, and her line without a paid voice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3, type Bone } from 'three';
import { ArmReach } from '../src/unbound/arm-reach';
import { WindowBeats } from '../src/unbound/window-mode/window-beats';
import { WindowBody } from '../src/unbound/window-mode/window-body';
import { handAtHerFace, secretBeats } from '../src/unbound/window-mode/window-secret';
import { answerSecretSignal } from '../src/initiative/secret-signal';
import { chooseSignalAnswer, type SecretSignalCue, type SignalStep } from '../shared/behaviors/secret-signal';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { loadModel } from './helpers/finger-owner-rigs';
import { standRun } from '../scripts/dev/i292-standing/run';
import { armSurpriseDeg, runReach } from './helpers/wrist3a-run';

const MM = MMD_UNIT_M * 1000;
const gates = { shown: true, asleep: false, armsHeld: false };
const answer = chooseSignalAnswer('hush-pinky', { mood: null, hurt: false, character: null }, () => 0.5);
const only = (side: 'left' | 'right' | null) => (s: 'left' | 'right') => s === side;

test('Gene and Mumi: a finger to her lips, then her little finger, either hand, 60 and 30 fps: in place, never through her face, no jump', { timeout: 240_000 }, async () => {
  for (const name of ['gene', 'mumi'] as const) for (const side of ['right', 'left'] as const) for (const fps of [60, 30]) {
    const { mesh, close } = await loadModel(name), reach = new ArmReach(mesh), what = `${name}, ${side}, ${fps} fps`;
    try {
      assert.ok(reach.can(side, 'hush') && reach.can(side, 'pinky'), what);
      const inner = reach as unknown as { head: Bone; shape: { mouth: Vector3 }; sides: { s: number; shapeJoints: { bone: Bone; finger: number; joint: number }[] }[] };
      const joints = inner.sides.find(s => s.s === (side === 'left' ? 1 : -1))!.shapeJoints;
      const tip = (finger: number) => {
        const last = joints.filter(j => j.finger === finger).sort((a, b) => b.joint - a.joint)[0].bone;
        const at = last.getWorldPosition(new Vector3()).add(last.position.clone().multiplyScalar(0.95).applyQuaternion(last.getWorldQuaternion(new Quaternion())));
        return inner.head.worldToLocal(at).sub(inner.shape.mouth).multiplyScalar(MM);
      };
      const seen: { hush?: Vector3[]; pinky?: Vector3[] } = {};
      let now = 0;
      const apply = reach.apply.bind(reach);
      reach.apply = remember => { apply(remember); mesh.updateMatrixWorld(true); const key = now > 1.9 && now < 2.4 ? 'hush' : now > 3.3 && now < 4.2 ? 'pinky' : null; if (key) seen[key] ??= [1, 2, 3, 4].map(tip); };
      const r = runReach(mesh, side, fps, 5.5, { target: t => { now = t; return t <= 2.4 ? { pose: 'hush', weight: 1, wave: 0 } : t <= 4.4 ? { pose: 'pinky', weight: 1, wave: 0.5 * (1 - Math.cos(8 * (t - 2.4))) } : null; } }, reach);
      const [index, ...others] = seen.hush!;
      assert.ok(Math.abs(index.x) < 16 && index.y > -8 && index.y < 25 && index.z > 0 && index.z < 50, `${what}: the index over her lips, ${index.toArray().map(Math.round)}`);
      assert.ok(others.every(o => index.y - o.y > 60), `${what}: only that finger`);
      const little = seen.pinky![3];
      assert.ok(seen.pinky!.slice(0, 3).every(o => little.y - o.y > 40), `${what}: only the little finger is up`);
      assert.ok(!r.frames.some(f => f.crossing), `${what}: through her face`);
      for (const [from, to] of [[0.05, 1.5], [2.3, 3.4], [4.3, 5.4]] as const) { const step = armSurpriseDeg(r, from, to); assert.ok(step < (fps === 60 ? 1 : 3), `${what}: unexpected step ${step.toFixed(2)} degrees`); }
    } finally { close(); }
  }
});

test('the window plays the whole answer: both signs on one hand in order, the wait before a held-back one kept, everything back down after', () => {
  const run = (steps: readonly SignalStep[], fps = 60, warm = false) => {
    const beats = new WindowBeats(); beats.canDraw = only('left');
    if (warm) { beats.play('smile-warm', gates); for (let i = 0; i < fps; i++) beats.frame(1 / fps, { armsHeld: false, naturalBlink: 0 }); }
    assert.equal(beats.playSecret(steps, gates, { held: [], off: false }), true);
    const poses: string[] = [], first: Record<string, number> = {};
    for (let i = 0; i < 10 * fps; i++) {
      const hands = beats.frame(1 / fps, { armsHeld: false, naturalBlink: 0 }).hands;
      assert.ok(!hands?.right, 'the hand it can draw');
      const pose = hands?.left && hands.left.weight > 0 ? hands.left.pose : '';
      if (pose && !(pose in first)) first[pose] = i / fps;
      if (pose !== (poses.at(-1) ?? '')) poses.push(pose);
    }
    assert.equal(poses.at(-1), '', 'her hand is down again'); assert.equal(beats.frame(1 / fps, { armsHeld: false, naturalBlink: 0 }).hands ?? null, null);
    return { poses, first, played: beats.played };
  };
  for (const fps of [60, 30]) for (const warm of [false, true]) {
    const usual = run(answer.steps, fps, warm);
    assert.deepEqual(usual.poses.filter(Boolean), ['hush', 'pinky']); assert.ok(usual.played.includes('secret:hush+pinky'));
    const hurt = chooseSignalAnswer('hush-pinky', { mood: null, hurt: true, character: null }, () => 0.5);
    const held = run(hurt.steps, fps, warm);
    assert.ok(held.first.hush - usual.first.hush > 0.8, `${fps} fps${warm ? ', after a smile' : ''}: the beat first is kept (${held.first.hush} / ${usual.first.hush})`);
  }
});

test('a model that cannot raise those fingers, your gesture switch off, her arms in use: a nod and a slow blink with the same line; asleep or hidden: nothing', () => {
  const plain = { canDraw: only('right'), held: [], off: false } as const;
  assert.deepEqual(secretBeats(answer.steps, plain, 'left').signs, ['hush', 'pinky']);
  for (const hands of [{ ...plain, canDraw: only(null) }, { ...plain, off: true }, { ...plain, held: ['right'] as const }]) {
    const { beats, signs } = secretBeats(answer.steps, hands, 'left');
    assert.deepEqual(signs, []); assert.ok(!beats.some(b => b.kind === 'hand-sign')); assert.ok(beats.some(b => b.name === 'confirm-smile') && beats.some(b => b.kind === 'blink-style'));
  }
  const noLittle = secretBeats(answer.steps, { canDraw: (_s, pose) => pose !== 'pinky', held: [], off: false }, 'left');
  assert.deepEqual(noLittle.signs, [], 'never half of it');
  const beats = new WindowBeats();
  for (const g of [{ ...gates, asleep: true }, { ...gates, shown: false }]) assert.equal(beats.playSecret(answer.steps, g, { held: [], off: false }), false);
  assert.equal(beats.active, false);
});

test('she already has a hand at her face (thinking): that hand answers, the other arm does not go through it; Gene and Mumi, by their own size', { timeout: 120_000 }, async () => {
  const both = { canDraw: () => true, held: [], off: false } as const, hands = (near: 'left' | 'right' | null, canDraw = both.canDraw as (s: 'left' | 'right') => boolean) => [...new Set(secretBeats(answer.steps, { ...both, canDraw, near }, 'left').beats.filter(b => b.kind === 'hand-sign').map(b => b.side))];
  assert.deepEqual([hands(null), hands('left'), hands('right'), hands('left', only('right'))], [['right'], ['left'], ['right'], ['right']]);
  for (const name of ['gene', 'mumi'] as const) {
    const { mesh, close } = await loadModel(name);
    try {
      const head = mesh.skeleton.bones.find(b => b.name === '頭')!, elbow = (s: string) => mesh.skeleton.bones.find(b => b.name === `${s}ひじ`)!, wrist = (s: string) => mesh.skeleton.bones.find(b => b.name === `${s}手首`)!;
      mesh.updateMatrixWorld(true); assert.equal(handAtHerFace(mesh, head), null, `${name}: arms down`);
      const lift = (s: string) => { const face = head.getWorldPosition(new Vector3()).add(new Vector3(0, -0.05 / MMD_UNIT_M, 0.05 / MMD_UNIT_M)); wrist(s).position.copy(elbow(s).worldToLocal(face)); mesh.updateMatrixWorld(true); };
      lift('左'); assert.equal(handAtHerFace(mesh, head), 'left', name);
      lift('右'); assert.equal(handAtHerFace(mesh, head), null, `${name}: both: as usual`);
      assert.equal(handAtHerFace({ skeleton: { bones: [] } } as never, head), null); assert.equal(handAtHerFace(mesh, null), null);
    } finally { close(); }
  }
});

test('the window: her body, then the agreed line in her bubble with her own instrument; busy is said to the host; a line not come yet is not said over you', async () => {
  const cue: SecretSignalCue = { id: 'secret-a', kind: 'secret', steps: answer.steps, line: '收到。过来。', lineAt: 2 };
  const world = (over: { free?: boolean; voice?: boolean; body?: string } = {}) => {
    const log: string[] = [], told: string[] = [], state = { free: over.free ?? true, who: 'her-a' }; let later = () => {};
    const result = answerSecretSignal(cue, { free: () => state.free, who: () => state.who, report: reply => { told.push(`${reply.id}:${reply.result}`); }, voiceOn: () => over.voice ?? true, body: () => { log.push('body'); return over.body ?? 'played'; }, show: (_id, text) => { log.push(`bubble:${text}`); },
      sound: async text => { log.push(`instrument:${text}`); }, ended: () => { log.push('ended'); }, wait: (run, ms) => { log.push(`wait:${ms}`); later = run; } });
    return { log, told, result, state, later: () => later() };
  };
  const one = world(); assert.equal(one.result, 'played'); one.later(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(one.log, ['body', 'wait:2000', 'bubble:收到。过来。', 'instrument:收到。过来。', 'ended']);
  const silent = world({ voice: false }); silent.later(); assert.deepEqual(silent.log, ['body', 'wait:2000', 'bubble:收到。过来。'], 'read-aloud off: the bubble only');
  const taken = world(); taken.state.free = false; taken.later(); assert.deepEqual(taken.log, ['body', 'wait:2000'], 'you began to type');
  assert.deepEqual([one.told, silent.told, taken.told], [[`${cue.id}.line:played`], [`${cue.id}.line:played`], [`${cue.id}.line:busy`]], 'the host hears whether she really said it');
  const other = world(); other.state.who = 'her-b'; other.later(); assert.deepEqual(other.log, ['body', 'wait:2000'], 'somebody else stands there now: your words with her are not said by another'); assert.deepEqual(other.told, [`${cue.id}.line:busy`]);
  assert.equal(world({ free: false }).result, 'busy'); assert.equal(world({ body: 'busy' }).result, 'busy');
  assert.equal(answerSecretSignal({ id: 'r', kind: 'shy', level: 'light' }, {} as never), null, 'any other cue goes to the stage as before');
  assert.equal(answerSecretSignal({ ...cue, line: 3 }, {} as never), 'invalid');
  const mute: string[] = [];
  assert.equal(answerSecretSignal({ ...cue, line: '' }, { free: () => true, who: () => 'her-a', body: () => 'played', wait: () => { mute.push('wait'); } } as never), 'played');
  assert.deepEqual(mute, [], 'quiet together: her gesture, no line to come');
});

test('her line never goes to the voice that reads replies (it may be a paid one): the wiring hands it to the instrument made in the window', () => {
  const wiring = readFileSync(new URL('../src/wiring/initiative-wiring.ts', import.meta.url), 'utf8');
  const ports = /function secretPorts\(\)[\s\S]*?\n\}/u.exec(wiring)![0];
  assert.match(ports, /sound: text => sayInHerInstrument\(text\)/u); assert.ok(!/say\.speak|speech\.speak/u.test(ports));
});

test('she says it to you: while her answer plays her own looking around gives way and her eyes come to you, eased, on the real frame loop', { timeout: 240_000 }, async t => {
  const calm: { t: number; talking: boolean }[] = [], frameOf = WindowBody.prototype.frame;
  let now = 0;
  t.after(() => { WindowBody.prototype.frame = frameOf; });
  WindowBody.prototype.frame = function (...input) { calm.push({ t: now, talking: input[1].talking === true }); return frameOf.apply(this, input); };
  const eyes = async (play: boolean, seed: number) => {
    let done = false; calm.length = 0;
    const frames = await standRun('gene', 30, { seconds: 9, before: (t, face) => {
      now = t; if (play && !done && t >= 3.6) { done = true; assert.equal(face.beats.playSecret(answer.steps, gates, { held: [], off: false }), true); }
    } }, { seed, characterId: `look${seed}` });
    let jerk = 0;
    for (let i = 2; i < frames.length; i++) if (frames[i].t > 3.4) jerk = Math.max(jerk, Math.abs(frames[i].headYaw - 2 * frames[i - 1].headYaw + frames[i - 2].headYaw));
    return { away: Math.max(...frames.filter(f => f.t > 4.8 && f.t < 8.2).map(f => Math.abs(f.eyeYaw))), jerk };
  };
  for (const seed of [41, 1234]) {
    const usual = await eyes(false, seed), told = await eyes(true, seed);
    assert.ok(told.away < 2.2 && told.away < usual.away * 0.6, `seed ${seed}: her eyes ${told.away.toFixed(1)} degrees off you (${usual.away.toFixed(1)} when she only stands)`);
    assert.ok(calm.filter(c => c.t > 4 && c.t < 7.5).every(c => c.talking) && !calm.some(c => c.t < 3.5 && c.talking), 'the turns her standing clip makes calm down, as while you talk');
    assert.ok(told.jerk < 0.3, `seed ${seed}: no snap of her head (${told.jerk.toFixed(2)})`);
  }
  const shy = new WindowBeats(), looks: number[] = [];
  shy.playSecret(chooseSignalAnswer('hush-pinky', { mood: null, hurt: false, character: { shy: 90, lively: 20, restrained: 40, clingy: 50 } }, () => 0.5).steps, gates, { held: [], off: false });
  for (let i = 0; i < 180; i++) { const last = shy.frame(1 / 60, { armsHeld: false, naturalBlink: 0 }); looks.push(Math.hypot(last.gaze.yaw, last.gaze.pitch) * 180 / Math.PI); }
  assert.ok(Math.max(...looks.slice(10, 70)) > 6 && looks[179] < 1 && shy.look > 0.99, `a shy one looks away first, then at you: ${looks[45].toFixed(1)} then ${looks[179].toFixed(1)} degrees`);
});
