// How she moves when she is just standing there (docs/claude/2026-12-01-idle-rhythm.md): the window engine's real frame loop in node, one
// model at a time, 60 fps, written to JSON for scripts/dev/idle-rhythm.mjs to read. Not the app, no canvas, no real clock.
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/idle-rhythm-capture.ts --model gene|mumi|one --out DIR [--seeds 1,2,3] [--variants default,hair,follow]
//       [--seconds 64] [--step-seconds 20] [--only idle|chat] [--level off|low|mid|high]
//
// --level (I-269): the head's rhythm (「待着时头动得多少」), default off = as it was before it; what it adds is measured with mid.
//
// What runs is what the companion window runs each frame: WindowLiveliness (procedural life, her face, gaze, the sleep layer idle) ->
// WindowBody (the window's own life -> the StayStill idle layer -> the figure) with her own small things (WindowArbiter on a virtual clock)
// laid over it, on the bundled models only (Gene, Mumi, One), each built the way window-model.ts builds it. Settings are the product's:
// breath 0.5, procedural life on (its default), the shipped idle, personal-feel style 0, hair/chest physics as the product ships them
// (off; the `hair` variant turns the hair on at its default strength so the shape of what that adds can be read), the follow-through
// layer off (the `follow` variant turns it on with its default numbers). Mood: a calm snapshot, not changing. The cursor sits still.
//
// States: `idle` nobody is there. `chat` the state after she has said a sentence: she speaks 3 s in every 12 s, so the talking calm
// (I-170, the idle's own head eased to three tenths with a 15 s linger) is on for the whole run, her mouth and voice flag as in a reply.
// Stimuli: `idle` the whole run; `step` the cursor goes 0 -> +0.25 (window-normalised, as T-631) at 8 s and back at 12 s, through PointerKeys as the stage does;
// `wide` the same with +0.7 (a look of about 19 degrees: past the 12 degrees where the head starts to join, src/stage/eye-head.ts).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Euler, PerspectiveCamera, Quaternion, Scene, Vector3, type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { DEFAULT_MODEL_PHYSICS } from '../../shared/stage/model-physics';
import { defaultJellyTuning } from '../../shared/stage/jelly-tuning';
import { defaultDeformSettings } from '../../shared/stage/deform-settings';
import { PointerKeys, loadLivelinessForEngine } from '../../src/stage';
import { physicsRigSignature } from '../../src/stage/physics-rig';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { parseVmdWith, type VmdDataTransform } from '../../src/foundation/vmd';
import { parseVrmModel } from '../../src/stage/model-adapter/vrm';
import { UnboundFigure } from '../../src/unbound/figure';
import { figureBone } from '../../src/unbound/model/figure-bones';
import { StandardBody } from '../../src/unbound/model/standard-body';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { eyeBones, measureWindowModel } from '../../src/unbound/window-mode/window-model';
import { ENGINE_PHYSICS_RUNTIME, WindowPhysics } from '../../src/unbound/window-mode/window-physics';
import { loadAmmoForTests } from '../../tests/helpers/ammo-node';
import { STAND_VMD } from '../../tests/helpers/unbound-gene';
import { shippedIdle } from '../../tests/helpers/unbound-idle-stream';
import { inertTextures } from '../../tests/helpers/unbound-vrm';
import { faceView } from '../../tests/helpers/window-face-fixture';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../../tests/public-gene-fixture';

type ModelId = 'gene' | 'mumi' | 'one';
/** `box`: the soft layer's box on with its default numbers (src/stage/deform/box/): what it shows, beside the pose it follows. */
type Variant = 'default' | 'hair' | 'follow' | 'box';
type State = 'idle' | 'chat';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => { const index = args.indexOf(name); return index >= 0 && args[index + 1] ? args[index + 1] : fallback; };
const model = option('--model', '') as ModelId;
const outDir = option('--out', '');
assert.ok(['gene', 'mumi', 'one'].includes(model) && outDir, 'usage: --model gene|mumi|one --out DIR');
const seeds = option('--seeds', '1,2,3').split(',').map(Number);
const variants = option('--variants', 'default,hair,follow').split(',') as Variant[];
const SECONDS = Number(option('--seconds', '64')), STEP_SECONDS = Number(option('--step-seconds', '20'));
const only = option('--only', '') as State | '';
const LEVEL = option('--level', 'off');
assert.ok(['off', 'low', 'mid', 'high'].includes(LEVEL), '--level off|low|mid|high');
const FPS = 60, ROOT = path.resolve(import.meta.dirname, '../..');
const MUMI = path.join(ROOT, 'assets/bundled/mumi/model.pmx'), ONE = path.join(ROOT, 'assets/bundled/one/one.vrm');
const DEG = 180 / Math.PI;

/** mulberry32: small seeds (1, 2, 3) give unrelated streams from the first draw (a plain Lehmer generator gives near-zero first draws for them, and every seed then looked the same). */
const seeded = (seed: number) => { let s = (seed * 0x9e3779b1) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// Each seed is another character (I-269: the head's rhythm is seeded by the character id).
const views = new Map<number, ReturnType<typeof faceView>>();
const viewOf = (seed: number) => { let v = views.get(seed); if (!v) views.set(seed, v = faceView({ primary: 'calm', characterId: option('--character', `idle-rhythm-${seed}`) })); return v; };

async function standClip(mesh: SkinnedMesh, transform: VmdDataTransform | undefined): Promise<AnimationClip> {
  const bytes = readFileSync(STAND_VMD);
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  const clip = builder.build(vmd, mesh);
  clip.duration = Math.max(clip.duration, 120 / 30);
  return clip;
}

/** The model built as window-model.ts builds it: measured before it moves, her figure at the origin, the window body with the shipped idle. */
async function build(seed: number) {
  const idle = await shippedIdle();
  assert.ok(idle, 'the shipped idle did not load');
  const random = seeded(seed);
  let mesh: SkinnedMesh, standard: StandardBody | null = null, close = () => {}, reviewed = false;
  if (model === 'gene') { const fixture = await loadPublicGeneForTargets(); mesh = fixture.mesh; close = () => fixture.close(); reviewed = true; }
  else if (model === 'mumi') { const fixture = await loadPmxForTargets(MUMI); mesh = fixture.mesh; close = () => fixture.close(); }
  else {
    const bytes = readFileSync(ONE);
    standard = StandardBody.of(await parseVrmModel(new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), { textureLoader: inertTextures, relaxArms: false }));
    mesh = standard.mesh;
  }
  const measure = measureWindowModel(mesh, standard, reviewed);
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 });
  figure.setBreath(0.5);
  figure.setClips({ pose: await standClip(mesh, measure.transform), gesture: null, expression: null }, false);
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 1 + Math.floor(random() * 1e6)), random, standard);
  const face = new WindowFace();
  const rig = windowFaceRig(mesh, measure.profile, reviewed && !standard, figure.head, standard);
  face.attach(rig);
  body.bindFace(slotBindings(rig, face.blushMorph()));
  const lively = new WindowLiveliness(undefined, random);
  lively.headRhythm.set(LEVEL);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib);
  lively.sleep.load(lib);
  await new Promise(resolve => setImmediate(resolve)); // the idle is made
  body.settle();
  return { mesh, standard, figure, body, face, rig, lively, measure, random, close: () => { body.dispose(); close(); } };
}

function hairTip(rig: Awaited<ReturnType<typeof build>>): Bone | null {
  if (rig.standard) {
    const chains = (rig.standard.springs as unknown as { chains?: { rig: { part: string }; joints: { rig: { bone: Bone } }[] }[] } | null)?.chains ?? [];
    const hair = chains.filter(chain => chain.rig.part === 'hair').sort((a, b) => b.joints.length - a.joints.length)[0];
    return hair?.joints.at(-1)?.rig.bone ?? null;
  }
  const indices = ENGINE_PHYSICS_RUNTIME.outputBones(rig.mesh).hair;
  return indices.length ? rig.mesh.skeleton.bones[indices.at(-1)!] : null;
}

/** `amount`: 0 = nobody moves the cursor; else how far it goes at 8 s (back at 12 s). */
async function run(variant: Variant, state: State, seed: number, amount: number) {
  const step = amount > 0;
  const rig = await build(seed), view = viewOf(seed);
  const { mesh, standard, figure, body, face, lively, random } = rig;
  const seconds = step ? STEP_SECONDS : SECONDS;
  const physics = new WindowPhysics({ ...ENGINE_PHYSICS_RUNTIME, loadAmmo: loadAmmoForTests });
  try {
    await physics.attach(figure, standard?.springs ?? null);
    if (variant === 'hair') await physics.set({ ...DEFAULT_MODEL_PHYSICS, hair: { ...DEFAULT_MODEL_PHYSICS.hair, enabled: true } });
    if (variant === 'follow') {
      const jelly = defaultJellyTuning();
      // The lab's tuning carries the layers (shared/stage/physics-tuning.ts): a neutral one for the physics, made for this model (its rig signature: a tuning for another rig is ignored), the follow-through switched on.
      await physics.set({ ...DEFAULT_MODEL_PHYSICS, tuning: { version: 1, rig: physicsRigSignature(mesh), substepHz: 65, collisions: { chestArms: false, hairBody: false }, groups: {},
        jelly: { ...jelly, follow: { ...jelly.follow, enabled: true } } } } as never);
    }
    if (variant === 'box') {
      const base = defaultDeformSettings();
      await physics.set({ ...DEFAULT_MODEL_PHYSICS, deform: { ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false }, box: { ...base.tools.box, enabled: true } } } } as never);
    }
    const boxOf = () => { const shown = (figure as unknown as { soft: { layer: { tools: { name: string; drive?: { shown: Record<string, number[]> } }[] } | null } }).soft.layer?.tools.find(tool => tool.name === 'box')?.drive?.shown; return shown ? [...shown.turn.map(v => v * DEG), ...shown.twist.map(v => v * DEG), shown.chest[2] * 100, shown.shoulder[1] * 100] : [0, 0, 0, 0, 0, 0, 0, 0]; };
    const jellyState = () => (figure as unknown as { jelly: { getState(): unknown } | null }).jelly?.getState() ?? null;
    const tip = hairTip(rig);
    const named = (names: string[]) => figureBone(mesh, names);
    const parts = {
      head: named(['頭', 'head', 'Head']), neck: named(['首', 'neck', 'Neck']), torso: named(['上半身', 'spine']), chest: named(['上半身2', 'chest']),
      shoulderL: named(['左肩']), shoulderR: named(['右肩']), pelvis: named(['下半身']), center: named(['センター', 'center']),
    } as const;
    const eyes = eyeBones(mesh);
    const lidMorph = (() => {
      const find = (target: SkinnedMesh) => ({ target, index: target.morphTargetDictionary?.['まばたき'] ?? target.morphTargetDictionary?.Fcl_EYE_Close });
      const direct = find(mesh);
      if (direct.index !== undefined) return direct;
      for (const other of standard?.model.meshes ?? []) { const found = find(other as SkinnedMesh); if (found.index !== undefined) return found; }
      return null;
    })();
    const camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000);
    const scene = new Scene();
    scene.add(mesh);
    const pointerKeys = new PointerKeys(); // the cursor as the stage hands it on: keyframes between the host's readings
    const arbiterNow = { ms: 0 }, timers: (() => void)[] = [];
    const arbiter = new WindowArbiter({ clock: () => arbiterNow.ms, random, every: (_ms, run) => { timers.push(run); return () => {}; } });
    arbiter.start();

    const e = new Euler(0, 0, 0, 'YXZ'), q = new Quaternion(), point = new Vector3();
    const rest = (bone: Bone | null) => bone ? bone.quaternion.clone().invert() : null;
    const refs = Object.fromEntries(Object.entries(parts).map(([name, bone]) => [name, rest(bone)]));
    const eyeRefs = eyes.map(rest);
    const tipRest = tip ? tip.quaternion.clone().invert() : null;
    const height = figure.heightUnits, axes = ['pitch', 'yaw', 'roll'] as const;
    const localNames = ['head', 'neck', 'torso', 'chest', 'shoulderL', 'shoulderR', 'pelvis'] as const;
    const names = ['rhythm.state', 'rhythm.own', 'rhythm.yaw', 'rhythm.pitch', 'rhythm.roll', 'input.x', 'eye.yaw', 'eye.pitch', 'gaze.headYaw', 'gaze.headPitch', 'eyeBone.yaw', 'eyeBone.pitch', 'blink.natural', 'lid',
      ...localNames.flatMap(name => axes.map(axis => `${name}.${axis}`)),
      'center.x', 'center.y', 'center.z', 'hair.rel.x', 'hair.rel.y', 'hair.rel.z', 'hair.world.x', 'hair.world.y', 'hair.world.z', 'hair.roll', 'hair.pitch',
      ...(variant === 'box' ? ['box.turnX', 'box.turnY', 'box.turnZ', 'box.twistX', 'box.twistY', 'box.twistZ', 'box.chest', 'box.shoulder'] : [])];
    const rows: number[][] = [];
    const euler = (bone: Bone | null, ref: Quaternion | null | undefined) => {
      if (!bone || !ref) return [0, 0, 0];
      e.setFromQuaternion(q.copy(ref).multiply(bone.quaternion));
      return [e.x * DEG, e.y * DEG, e.z * DEG];
    };
    for (let i = 0; i < seconds * FPS; i++) {
      const t = i / FPS, x = step && t >= 8 && t < 12 ? amount : 0;
      arbiterNow.ms = t * 1000;
      if (i % FPS === 0) for (const tick of timers) tick();
      const speaking = state === 'chat' && t % 12 < 3;
      body.setSpeaking(speaking);
      arbiter.situation({ shown: true, typing: false, waiting: false, speaking, playing: false, view });
      const ownLife = arbiter.frame(1 / FPS, { sense: null, heightM: figure.heightM }, false);
      lively.frame(1 / FPS, body, face, { view, rig: rig.rig, env: { shown: true, adjusting: false, voiced: speaking, speaking }, pointer: pointerKeys.frame(1 / FPS, x, 0), eyes: { x: 0, y: 0.3 },
        follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, camera, scene, lift: 0, width: 420, height: 640, thinking: false,
        typing: false, ownLife }, 1 / FPS);
      mesh.updateMatrixWorld(true);
      const gaze = figure.gazeShown;
      const eyeYaw = eyes.length ? eyes.reduce((sum, bone, k) => sum + euler(bone, eyeRefs[k])[1], 0) / eyes.length : 0;
      const eyePitch = eyes.length ? eyes.reduce((sum, bone, k) => sum + euler(bone, eyeRefs[k])[0], 0) / eyes.length : 0;
      const r = lively.headRhythm.last, states = ['off', 'yield', 'target', 'own'] as const, part = (axis: 'yaw' | 'pitch' | 'roll') => r ? (r.head[axis] + r.neck[axis]) * DEG : 0;
      const row = [r ? states.indexOf(r.state) : 0, r?.own ?? 0, part('yaw'), part('pitch'), part('roll'), x, gaze.eyes.yaw * DEG, gaze.eyes.pitch * DEG, gaze.head.yaw * DEG, gaze.head.pitch * DEG, eyeYaw, eyePitch, body.life.naturalBlink,
        lidMorph ? lidMorph.target.morphTargetInfluences![lidMorph.index as number] : 0];
      for (const name of localNames) row.push(...euler(parts[name], refs[name] as Quaternion | null));
      if (parts.center) { parts.center.getWorldPosition(point); row.push(point.x * 100 / height, point.y * 100 / height, point.z * 100 / height); } else row.push(0, 0, 0);
      if (tip && parts.head) {
        tip.getWorldPosition(point);
        const relative = point.clone().applyMatrix4(parts.head.matrixWorld.clone().invert()).multiplyScalar(100 / height);
        row.push(relative.x, relative.y, relative.z);
        row.push(point.x * 100 / height, point.y * 100 / height, point.z * 100 / height);
        const local = euler(tip, tipRest);
        row.push(local[2], local[0]);
      } else row.push(0, 0, 0, 0, 0, 0, 0, 0);
      if (variant === 'box') row.push(...boxOf());
      assert.ok(row.every(Number.isFinite), `nonfinite value at frame ${i}`);
      assert.equal(row.length, names.length);
      rows.push(row.map(value => Math.round(value * 1e5) / 1e5));
    }
    return { meta: { model, variant, state, seed, step, amount, fps: FPS, seconds, heightM: figure.heightM, hairTip: tip?.name ?? null, hairRunning: variant === 'hair' ? physics.running || standard?.springs?.running === true : null,
      follow: variant === 'follow' ? jellyState() : null, eyeBones: eyes.length, lidMorph: lidMorph?.index !== undefined }, names, rows };
  } finally {
    await physics.attach(null);
    rig.close();
  }
}

mkdirSync(outDir, { recursive: true });
const states: State[] = only ? [only] : ['idle', 'chat'];
for (const variant of variants) {
  for (const seed of seeds) {
    for (const state of states) {
      for (const amount of variant === 'default' ? [0, 0.25, 0.7] : [0]) {
        const started = performance.now();
        const result = await run(variant, state, seed, amount);
        const file = path.join(outDir, `${model}-${variant}-${state}-${amount === 0 ? 'idle' : amount === 0.25 ? 'step' : 'wide'}-s${seed}.json`);
        writeFileSync(file, JSON.stringify(result));
        console.log(`${path.basename(file)}  ${((performance.now() - started) / 1000).toFixed(1)} s`);
      }
    }
  }
}
process.exit(0);
