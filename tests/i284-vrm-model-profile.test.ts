// I-284 (docs/claude/2026-12-06-i284-vrm-model-profile.md): a VRM gets a model check-up (模型档案) like an MMD model.
// Until now a VRM (萤, One, any VRM the user drops in) had none: every one of her 23 small actions said "缺模型档案", the character page's
// switches and the internal channel's list_model_capabilities said "没有", and a pinch had no cheeks when the VRM's blush probe failed.
// These tests start where the user felt it: a VRM the app has never seen, loaded by today's window engine (loadWindowModel, with the synthetic
// VRM: nothing from a real model), and end in the host's REAL profile store and its REAL "what can she do" rule; then they check the
// check-up says only what really plays on the VRM (the stage plays what the host offers, and refuses with the same parts what it lacks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Quaternion, type Bone } from 'three';
import { loadWindowModel, measureWindowModel, type WindowLoadedModel } from '../src/unbound/window-mode/window-model';
import { ModelProfileStore } from '../electron/stage/model-profile-store';
import { modelOfRead } from '../electron/brain/chat-actions-host';
import { CHAT_ACTION_WORDS, offeredChatActions } from '../shared/brain/chat-actions';
import { HER_ACTIONS, HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, HER_BODY_ACTIONS, herActionSupport, type HerActionCue, type HerActionId,
  type HerActionOutcome } from '../shared/actions/her-actions';
import { deriveModelCapabilities } from '../shared/stage/model-capability';
import { STANDARD_PART_WORDS, type StandardBone } from '../shared/foundation/universal-skeleton';
import type { BodyMotionPlan } from '../shared/actions';
import type { LoadedModel } from '../src/stage/model-adapter/types';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { StandardBody } from '../src/unbound/model/standard-body';
import { pinchCheeks } from '../src/unbound/window-mode/window-blush';
import { ModelCapabilitySync } from '../src/stage/model-capability-sync';
import { missingNeeds } from '../shared/stage/model-capability-check';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { standardFaceOf } from '../src/unbound/model/standard-face';
import { UnboundFigure } from '../src/unbound/figure';
import { WindowBody } from '../src/unbound/window-mode/window-body';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { faceView } from './helpers/window-face-fixture';
import { frameSteps, surprises } from './helpers/unbound-window';
import { max } from './helpers/unbound-gene';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const REPORT = process.env.I284_REPORT === '1';
const KEY = 'c'.repeat(64), URL_ = 'asset://her/model.vrm';
const refuse = async (): Promise<never> => { throw new Error('not in this test'); };

const ONE_FILE = 'assets/bundled/one/one.vrm';
/**
 * A VRM: the bundled One (the real VRoid model, read only), else the synthetic VRM (full face, a body with volume, index fingers and thumbs).
 * `without`: standard parts the VRM's humanoid map does not give (a VRM with no chest, no eye bones …); `noFaceNormals`: its face primitives
 * have no normals, so the blush probe cannot be built on it.
 */
async function vrm(options: { one?: boolean; without?: StandardBone[]; noFaceNormals?: boolean } = {}): Promise<LoadedModel> {
  const bytes = options.one ? new Uint8Array(await readFile(ONE_FILE)) : syntheticVrm({ face: 'full', body: 'full' });
  const loaded = await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false });
  if (options.noFaceNormals) for (const mesh of loaded.meshes) if (mesh.morphTargetDictionary?.Fcl_MTH_A !== undefined) mesh.geometry.deleteAttribute('normal');
  const without = new Set(options.without ?? []);
  return without.size ? { ...loaded, bone: slot => without.has(slot) ? undefined : loaded.bone(slot) } : loaded;
}

/** The host as far as a load reaches it, over the REAL store (electron/wiring/stage-model-wiring.ts: only the current model's key is stored). */
function hostFor(store: ModelProfileStore) {
  const calls = { reads: 0, saves: 0 };
  const host = {
    isBehaviorModelSupported: async () => false,
    getModelProfile: async () => { calls.reads++; await store.flush(); return { modelKey: KEY, modelUrl: URL_, profile: store.get(KEY), haiku: null, motionFits: null }; },
    saveModelProfile: async (key: string, profile: unknown) => { calls.saves++; return key === KEY && store.set(key, profile); },
    resolveChatGesture: refuse, resolveHerAction: refuse, reportHerAction: async () => {}, getBehaviorBodyPlan: refuse, resolveBehaviorBody: refuse,
    resolveBehaviorMotion: refuse, resolveHerLifeMotion: refuse, getRestStand: async () => null,
  };
  return { host, calls };
}

async function load(store: ModelProfileStore) {
  const { host, calls } = hostFor(store);
  const loaded = await loadWindowModel(URL_, { host: host as never, current: () => true, idle: Promise.resolve(null), random: () => 0.5, breath: 0.5,
    loadVrm: () => vrm({ one: true }), log: () => {} } as never) as WindowLoadedModel | null;
  assert.ok(loaded, 'the VRM loaded');
  try {
    const outcome = await loaded.profileSaved;
    await store.flush();
    return { profile: loaded.profile, standard: !!loaded.standard, calls, outcome };
  } finally { loaded.body.dispose(); loaded.standard?.dispose(); }
}
const viewOf = (store: ModelProfileStore) => ({ view: { modelKey: KEY, modelUrl: URL_, profile: store.get(KEY), record: null }, fits: null });
const tempProfile = () => mkdtemp(path.join(os.tmpdir(), 'i284-vrm-'));

test('a VRM the app has never seen (the bundled One): loaded by the window engine, its check-up lands in model-profiles.json and she is offered what it can do', async () => {
  const dir = await tempProfile();
  try {
    const store = new ModelProfileStore(dir); await store.load();
    assert.deepEqual(offeredChatActions(modelOfRead(viewOf(store))), [], 'before: no check-up, nothing offered (the reported state)');
    const first = await load(store);
    assert.ok(first.standard, 'loaded as a VRM, on the standard skeleton');
    assert.equal(first.calls.reads, 1, 'the VRM reads the host\'s stored check-up, as an MMD model does');
    assert.equal(first.profile?.source, 'computed');
    assert.deepEqual(first.outcome, { status: 'saved' });
    assert.equal(first.calls.saves, 1, 'saved once');
    const stored = store.get(KEY);
    assert.ok(stored, 'the host has it');
    // The host's own rules over what it stored: her chat actions, the 23 actions on the character page, the capability card.
    assert.deepEqual(offeredChatActions(modelOfRead(viewOf(store))), [...CHAT_ACTION_WORDS], 'wave, nod, tilt, heart, clap, wink, pout');
    const support = herActionSupport(stored);
    const lacking = HER_ACTIONS.filter(id => !support[id].ok).map(id => `${id}: ${support[id].missing.join('、')}`);
    // 21 of the 23: One has no cheek-puff and no tongue shape of her own (the card says so, as it would on an MMD model without them).
    assert.deepEqual(lacking, ['cheek-puff: 鼓腮的表情（cheekPuff）', 'tongue-out: 吐舌的表情（tongueOut）']);
    const card = deriveModelCapabilities(stored);
    for (const id of ['closeEyes', 'lidShape', 'mouth', 'sleepPose', 'gesture', 'drowsyFace', 'tears'] as const) assert.equal(card[id].detected, true, `${id}: ${card[id].missing.join('、')}`);
    assert.deepEqual(card.blush.missing, ['脸红表情'], 'no blush shape of her own: not claimed (her blush is painted)');
    // The next start: a new store reads the file; the stage takes the stored copy and nothing is written again.
    const again = new ModelProfileStore(dir); await again.load();
    const second = await load(again);
    assert.equal(second.profile?.source, 'cache', 'the stored check-up is the one in use');
    assert.deepEqual(second.outcome, { status: 'kept' });
    assert.equal(second.calls.saves, 0, 'kept, not rewritten');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

/** The check-up of a VRM as the window measures it (no host: full-screen Unbound measures the same way). */
async function measured(options: Parameters<typeof vrm>[0] = {}) {
  const standard = StandardBody.of(await vrm(options));
  const measure = measureWindowModel(standard.mesh, standard, false);
  return { standard, measure, profile: measure.profile?.profile ?? null };
}

test('the check-up is honest: a part counts only when a motion on it really moves the VRM; parts the VRM lacks are missing, never guessed', async () => {
  const full = await measured({ one: true });
  try {
    const map = full.profile!.bones.map;
    // Every standard part the VRM's humanoid map gives, at the standard skeleton's own bone (the one motion tracks bind to).
    for (const slot of ['lowerBody', 'upperBody', 'upperBody2', 'neck', 'head', 'eyeLeft', 'eyeRight', 'shoulderLeft', 'armLeft', 'elbowLeft', 'wristLeft',
      'armRight', 'elbowRight', 'wristRight', 'legLeft', 'kneeLeft', 'ankleLeft', 'legRight', 'kneeRight', 'ankleRight'] as const) {
      assert.ok(map[slot], `${slot} is mapped`);
      assert.equal(full.measure.profile!.bone(slot), full.standard.standardBone(slot), `${slot}: the standard skeleton's bone`);
    }
    // The bones that only steer the ones below them (センター, グルーブ, the leg IKs) reach the VRM through them, as on an MMD model.
    for (const slot of ['root', 'center', 'groove', 'legIkLeft', 'legIkRight'] as const) assert.ok(map[slot], `${slot} steers the VRM's bones below it`);
    // Twist bones and toes drive nothing on a VRM (its skin has no twist share; the standard toe only aims the toe IK): not there.
    for (const slot of ['armTwistLeft', 'armTwistRight', 'wristTwistLeft', 'wristTwistRight', 'toeLeft', 'toeRight', 'waist'] as const) assert.equal(map[slot], undefined, `${slot} is not claimed`);
    assert.deepEqual(full.profile!.bones.duplicates, []);
    assert.deepEqual([full.profile!.bones.features.armTwist, full.profile!.bones.features.wristTwist, full.profile!.bones.features.eyes], [false, false, 'pair']);
    // Her face: each slot her VRoid expressions give, checked by where its vertices really move (the MMD rule), the standard face's own morph.
    for (const slot of ['a', 'i', 'u', 'e', 'o', 'blink', 'blinkLeft', 'blinkRight', 'smileEyes', 'sad', 'jitome', 'mouthPucker'] as const) {
      const entry = full.profile!.morphs[slot];
      assert.ok(entry.index >= 0, `${slot}: found (${JSON.stringify(entry.rejected)})`);
      assert.equal(full.standard.mesh.morphTargetDictionary![entry.name!], entry.index, `${slot}: the standard face's own morph`);
    }
    assert.equal(full.profile!.morphs.shy.index, -1, 'no blush shape: not claimed');
    assert.equal(full.profile!.proportions.mouth.source, 'morph', 'her mouth: where her "aa" moves');
    assert.equal(full.profile!.proportions.eyes?.source, 'bones');
    assert.equal(full.profile!.proportions.restPose, 'A', 'the arms as the engine rests them (laid in at Gene\'s angle), not the file\'s T pose');
    assert.ok(full.profile!.counts.vertices > 30_000, `every vertex of the VRM (${full.profile!.counts.vertices})`);
    assert.equal(Object.keys(full.profile!.bones.fingers).length, 30, 'all her finger joints');
  } finally { full.standard.dispose(); full.measure.painter?.dispose(); }

  // The synthetic VRM's own named shapes (a custom cheekPuff expression, a raw tongueOut target) are found as her face actions use them.
  const synthetic = await measured();
  try {
    assert.ok(synthetic.profile!.faceShapes.cheekPuff && synthetic.profile!.faceShapes.tongueOut);
    // Its lids sit higher above its eye bones than a real face's (a tiny synthetic head): the eye rule rejects them, and says why.
    assert.equal(synthetic.profile!.morphs.blink.index, -1);
    assert.match(synthetic.profile!.morphs.blink.rejected[0]?.reason ?? '', /not at the eyes/);
  } finally { synthetic.standard.dispose(); synthetic.measure.painter?.dispose(); }

  // A VRM with no chest of its own: 上半身2 drives nothing, so the bows and the lean say so; the arm actions still play.
  const chestless = await measured({ without: ['upperBody2'] });
  try {
    assert.equal(chestless.profile!.bones.map.upperBody2, undefined);
    const support = herActionSupport(chestless.profile);
    for (const id of ['bow', 'apology-bow', 'lean'] as const) assert.deepEqual(support[id].missing, [STANDARD_PART_WORDS.upperBody2], id);
    for (const id of ['hello-wave', 'nod', 'clap', 'two-hand-heart'] as const) assert.equal(support[id].ok, true, id);
  } finally { chestless.standard.dispose(); chestless.measure.painter?.dispose(); }

  // A VRM with no eye bones: no eyes claimed (the standard skeleton only places them), so no tears; the eye line from her blink's two clusters.
  const eyeless = await measured({ without: ['eyeLeft', 'eyeRight'] });
  try {
    const p = eyeless.profile!;
    assert.deepEqual([p.bones.map.eyeLeft, p.bones.map.eyeRight, p.bones.map.eyes], [undefined, undefined, undefined]);
    assert.equal(p.bones.features.eyes, 'none');
    assert.notEqual(p.proportions.eyes?.source, 'bones', 'the eye line is not read off bones the VRM does not have');
    assert.deepEqual(deriveModelCapabilities(p).tears.missing, [STANDARD_PART_WORDS.eyeLeft, STANDARD_PART_WORDS.eyeRight]);
  } finally { eyeless.standard.dispose(); eyeless.measure.painter?.dispose(); }
});

test('a pinch on a VRM whose blush probe cannot be built still finds her cheeks: from her eyes and mouth, the MMD rule', async () => {
  const bare = await measured({ one: true, noFaceNormals: true });
  const fine = await measured({ one: true });
  try {
    assert.equal(bare.measure.painter, null, 'no face the blush probe can use (before: the pinch had no cheeks at all)');
    const fallback = bare.measure.profile?.cheekAnchors ?? null;
    assert.ok(fallback, 'the check-up\'s cheeks, from her eye bones and where her "aa" moves');
    assert.equal(pinchCheeks(bare.measure.painter ?? null, fallback, false, null).anchors, fallback, 'the pinch uses them');
    // In the VRM head's own space (the pinch projects them through it): one cheek each side of her face's midline, on the side of the eye
    // it is named with (cheekAnchorsFrom's order), mirror images, below the eyes and above the mouth, in front of the eyes.
    const [l, r, eyeL, mouth] = [fallback.leftCheek, fallback.rightCheek, fallback.leftEye, fallback.mouth];
    assert.ok(Math.sign(l[0]) === -Math.sign(r[0]) && Math.sign(l[0]) === Math.sign(eyeL[0]), `left ${l[0].toFixed(4)} right ${r[0].toFixed(4)}`);
    assert.ok(Math.abs(l[0] + r[0]) < 1e-4 && Math.abs(l[1] - r[1]) < 1e-4, 'mirror images');
    assert.ok(l[1] < eyeL[1] && l[1] > mouth[1], 'between the eyes and the mouth');
    assert.ok(l[2] > eyeL[2], 'on the face, in front of the eyes');
    // The same anchors as on the same VRM with a face the probe can read (its profile does not depend on the probe).
    assert.deepEqual(fine.measure.profile?.cheekAnchors, fallback);
    if (REPORT) console.log(JSON.stringify({ fallback: { leftCheek: l, rightCheek: r }, probe: fine.measure.painter?.cheeks ?? null }));
  } finally { bare.standard.dispose(); fine.standard.dispose(); bare.measure.painter?.dispose(); fine.measure.painter?.dispose(); }
});

test('the character page\'s switches reach a VRM now, and its check never asks haiku (its part names are the standard skeleton\'s, not the model\'s own)', async () => {
  const { standard, measure } = await measured({ one: true });
  try {
    const profile = measure.profile!;
    assert.equal(profile.checkNames(), null, 'nothing of the model\'s own to show haiku');
    assert.ok(missingNeeds(profile.namedProfile).morphs.length > 0, 'One lacks a blush morph: an MMD model in its place would have been asked about');
    let asked = 0;
    const cards: (ReturnType<typeof deriveModelCapabilities> | null)[] = [];
    // The host has this VRM's check-up (as saved by the load) and a record whose check has not run, with the user's 能流泪 off.
    const record = { checkVersion: 1, checkedAt: null, choices: { tears: 'off' as const }, haiku: {}, asked: null, updatedAt: 0 };
    const sync = new ModelCapabilitySync({ api: {
      getModelCapabilities: async () => ({ modelKey: KEY, modelUrl: URL_, profile: JSON.parse(JSON.stringify(profile.namedProfile)), record }) as never,
      askModelCapabilityNames: async () => { asked++; return { status: 'unavailable' } as never; },
      saveModelCapabilityCheck: async () => record as never }, apply: card => cards.push(card), retryDelaysMs: [], wait: async () => {} });
    sync.profileBuilt(profile);
    await sync.settled();
    assert.equal(asked, 0, 'no haiku call for a VRM (blush is missing, so an MMD model would have been asked)');
    const card = cards.at(-1)!;
    assert.deepEqual([card.tears.detected, card.tears.enabled], [true, false], 'the user\'s 能流泪 off is followed on the VRM');
    assert.equal(card.closeEyes.enabled, true);
    sync.dispose();
  } finally { standard.dispose(); measure.painter?.dispose(); }
});

// ---- the stage plays what the host offers ---------------------------------------------------------------------------------------

const env = (): WindowMotionEnv => ({ shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
  hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
  view: faceView(), blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false });
const stageHost = (cues: Map<string, HerActionCue>, outcomes: HerActionOutcome[]): WindowStageHost => ({ isBehaviorModelSupported: async () => false,
  resolveChatGesture: refuse, reportHerAction: async outcome => { outcomes.push(outcome); },
  resolveHerAction: async cueId => { const cue = cues.get(cueId)!; return { cueId, action: cue.action, packId: HER_ACTION_PACK, motionId: cue.action, sha256: HER_ACTION_SPECS[cue.action].sha256,
    durationMs: HER_ACTION_SPECS[cue.action].durationFrames / 30 * 1000, url: `mmd-asset://${'d'.repeat(32)}/${cue.action}.vmd` }; },
  getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as BodyMotionPlan,
  resolveBehaviorBody: refuse, resolveBehaviorMotion: refuse, resolveHerLifeMotion: refuse });

/** The VRM's own bones a frame records (what is drawn): the body chain and both arms. */
const VRM_BONES: StandardBone[] = ['lowerBody', 'upperBody', 'upperBody2', 'neck', 'head', 'shoulderLeft', 'shoulderRight', 'armLeft', 'armRight',
  'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'];

/**
 * Her window body on a VRM, her own motions attached the way the window stage attaches them (the measure's check-up, the standard face), on
 * the real frame loop at `fps`. `cues`: action → when (s). Records the VRM's own bones each frame and every answer she gives.
 */
async function vrmActionRun(fps: number, seconds: number, cues: [HerActionId, number][], options: Parameters<typeof vrm>[0] = {}) {
  const bytes = settledVmdBytes(url => catalogMotionFile(HER_ACTION_PACK, /\/([a-z-]+)\.vmd$/.exec(url)![1]), { delayMs: 3 });
  const { standard, measure } = await measured(options);
  const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 });
  const idle = await shippedIdle();
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random, standard);
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  const rig = windowFaceRig(standard.mesh, null, false, figure.head, standard);
  const face = new WindowFace(); face.attach(rig); body.bindFace(slotBindings(rig, face.blushMorph()));
  let clock = 1_000_000;
  const now = () => clock, outcomes: HerActionOutcome[] = [], sent = new Map<string, HerActionCue>(), e = env();
  const motions = new WindowMotions(stageHost(sent, outcomes), () => e, now);
  motions.attach({ figure, mesh: standard.mesh, reviewed: false, retarget: measure.retarget, transform: measure.transform, profile: measure.profile, standard: true,
    standardFace: standardFaceOf(standard) });
  motions.setMood(e.view);
  const bones = VRM_BONES.map(slot => standard.model.bone(slot)).filter((bone): bone is Bone => !!bone);
  const frames: Quaternion[][] = [], at: number[] = [];
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0;
      clock += dt * 1000;
      for (const [action, when] of cues) if (i === Math.round(when * fps)) {
        const cue: HerActionCue = { id: `vrm-${action}-${i}`, action, at: now(), expiresAt: now() + HER_ACTION_CUE_MS };
        sent.set(cue.id, cue); at.push(outcomes.length); void motions.playHerAction(cue);
      }
      face.setMood(e.view);
      motions.frame();
      const goals = face.frame(dt, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: figure.heightM });
      body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false, face: goals });
      motions.afterBody(dt);
      standard.mesh.updateMatrixWorld(true);
      frames.push(bones.map(bone => bone.getWorldQuaternion(new Quaternion())));
      void t;
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); body.dispose(); measure.painter?.dispose(); standard.dispose(); }
  const span = (from: number, to: number) => frames.slice(Math.round(from * fps), Math.round(to * fps) + 1);
  const row = (from: number, to: number) => ({ step: +max(frameSteps(span(from, to))).toFixed(3), surprise: +max(surprises(span(from, to)).perFrame).toFixed(3) });
  /** How far a VRM bone turned from where it was at `from` (degrees, the most over the span). */
  const reach = (slot: StandardBone, from: number, to: number) => {
    const k = VRM_BONES.indexOf(slot), list = span(from, to);
    return max(list.map(f => f[k].angleTo(list[0][k]) * 180 / Math.PI));
  };
  return { outcomes, row, reach };
}

test('every body action the check-up offers on a VRM (One) plays on it, and one it lacks a part for is refused with the same parts', { timeout: 600_000 }, async () => {
  const { measure, standard } = await measured({ one: true });
  const support = herActionSupport(measure.profile?.profile ?? null);
  const offered = HER_BODY_ACTIONS.filter(id => support[id].ok);
  standard.dispose(); measure.painter?.dispose();
  assert.equal(offered.length, HER_BODY_ACTIONS.length);
  const cues = offered.map((id, k) => [id, 1 + k * 7] as [HerActionId, number]);
  const run = await vrmActionRun(30, 1 + offered.length * 7, cues, { one: true });
  assert.deepEqual(run.outcomes.map(o => `${o.status}${o.missing.length ? ' ' + o.missing.join('、') : ''}`), offered.map(() => 'played'),
    `each answered played (before I-284: "missing" every part): ${offered.join(', ')}`);
  // A VRM with no chest: the host does not offer the bow, and the stage refuses it with the same part.
  const chestless = await vrmActionRun(30, 2, [['bow', 1]], { without: ['upperBody2'] });
  assert.deepEqual(chestless.outcomes.map(o => [o.status, o.missing]), [['missing', [STANDARD_PART_WORDS.upperBody2]]]);
});

test('her face actions on a VRM (One): the ones the check-up offers play, the others are refused with the same words the host shows', { timeout: 600_000 }, async () => {
  const { measure, standard } = await measured({ one: true });
  const support = herActionSupport(measure.profile?.profile ?? null);
  standard.dispose(); measure.painter?.dispose();
  const faces = HER_ACTIONS.filter(id => HER_ACTION_SPECS[id].mode === 'face');
  assert.deepEqual(faces.filter(id => support[id].ok), ['pout', 'wink'], 'One has a pout (by its mouth shapes) and a wink; no cheek puff, no tongue');
  const run = await vrmActionRun(30, 1 + faces.length * 4, faces.map((id, k) => [id, 1 + k * 4] as [HerActionId, number]), { one: true });
  assert.deepEqual(run.outcomes.map(o => [o.status, o.missing]), faces.map(id => support[id].ok ? ['played', []] : ['missing', support[id].missing]));
});

for (const fps of [60, 30] as const) {
  test(`VRM (One), ${fps} fps: her wave, nod and heart move the VRM's own arms and head, eased in and back, no unexpected step past her idle's`, { timeout: 600_000 }, async () => {
    const T = { wave: 2, nod: 8, heart: 11, end: 18 } as const;
    const run = await vrmActionRun(fps, T.end, [['hello-wave', T.wave], ['nod', T.nod], ['two-hand-heart', T.heart]], { one: true });
    assert.deepEqual(run.outcomes.map(o => o.status), ['played', 'played', 'played'], JSON.stringify(run.outcomes));
    const rows = { idle: run.row(0.3, T.wave), wave: run.row(T.wave, T.nod), nod: run.row(T.nod, T.heart), heart: run.row(T.heart, T.end) };
    const moved = { wave: run.reach('armRight', T.wave, T.wave + 3), nod: run.reach('head', T.nod, T.nod + 1), heart: Math.min(run.reach('armLeft', T.heart, T.heart + 4), run.reach('armRight', T.heart, T.heart + 4)) };
    if (REPORT) console.log(JSON.stringify({ fps, rows, moved }));
    else console.log(`  VRM actions ${fps} fps · ${JSON.stringify(rows)} · moved ${JSON.stringify(moved)}`);
    assert.ok(moved.wave > 30, `the wave lifts her own right upper arm (${moved.wave.toFixed(1)}°)`);
    assert.ok(moved.nod > 3, `the nod turns her own head (${moved.nod.toFixed(1)}°)`);
    assert.ok(moved.heart > 20, `the heart brings both arms up (${moved.heart.toFixed(1)}°)`);
    // R29: the unexpected step during each action stays within the window's Gene limits (tests/unbound-window-motions.test.ts) and her own idle's.
    const limit = Math.max(fps === 60 ? 0.6 : 1.4, (fps === 60 ? 0.554 : 1.969) * 1.25, rows.idle.surprise * 1.5);
    for (const name of ['wave', 'nod', 'heart'] as const) assert.ok(rows[name].surprise <= limit, `${name}: unexpected step ${rows[name].surprise}° ≤ ${limit.toFixed(3)}°`);
  });
}
