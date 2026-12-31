// 叉腰 end to end on the window (docs/claude/2026-12-08-akimbo-plan.md): the action asked for as she is asked in the app (a cue the host
// resolves, WindowMotions plays it), on the bundled One loaded the way the window stage loads a VRM. Her palms reach her waist during the
// hold, the fingers lying down and back along her side; without the contact they hung straight down beside her hips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Quaternion, Vector3, type Bone } from 'three';
import { HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionOutcome } from '../shared/actions/her-actions';
import type { BodyMotionPlan } from '../shared/actions';
import { loadWindowModel } from '../src/unbound/window-mode/window-model';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';
import { inertTextures } from './helpers/unbound-vrm';

const refuse = async (): Promise<never> => { throw new Error('not in this test'); };
const env = (): WindowMotionEnv => ({ shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
  hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
  view: faceView(), blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false });
const stageHost = (cues: Map<string, HerActionCue>, outcomes: HerActionOutcome[]): WindowStageHost => ({ isBehaviorModelSupported: async () => false,
  resolveChatGesture: refuse, reportHerAction: async outcome => { outcomes.push(outcome); },
  resolveHerAction: async cueId => { const cue = cues.get(cueId)!; return { cueId, action: cue.action, packId: HER_ACTION_PACK, motionId: cue.action, sha256: HER_ACTION_SPECS[cue.action].sha256,
    durationMs: HER_ACTION_SPECS[cue.action].durationFrames / 30 * 1000, url: `mmd-asset://${'d'.repeat(32)}/${cue.action}.vmd` }; },
  getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as BodyMotionPlan,
  resolveBehaviorBody: refuse, resolveBehaviorMotion: refuse, resolveHerLifeMotion: refuse });

test('叉腰 asked for on the window (One, a VRM): played, and her palms rest at her waist during the hold, then let go', { timeout: 300_000 }, async () => {
  const bytes = settledVmdBytes(url => catalogMotionFile(HER_ACTION_PACK, /\/([a-z-]+)\.vmd$/.exec(url)![1]), { delayMs: 3 });
  const parsed = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inertTextures, relaxArms: false });
  const outcomes: HerActionOutcome[] = [], sent = new Map<string, HerActionCue>();
  const measure = (await loadWindowModel('asset://her/model.vrm', { host: { ...stageHost(sent, outcomes), getRestStand: async () => null } as never, current: () => true,
    idle: shippedIdle(), random: () => 0.5, breath: 0.5, loadVrm: async () => parsed, log: () => {} } as never))!;
  const standard = measure.standard!, figure = measure.figure, body = measure.body;
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  let clock = 1_000_000;
  const now = () => clock, e = env();
  const motions = new WindowMotions(stageHost(sent, outcomes), () => e, now);
  motions.attach({ figure, mesh: standard.mesh, reviewed: false, retarget: measure.retarget, transform: measure.transform, profile: measure.profile, standard: true });
  motions.setMood(e.view);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const bone = (name: string) => standard.mesh.skeleton.bones.find(b => b.name === name) as Bone;
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const wrists = [bone('左手首'), bone('右手首')], knuckles = [bone('左中指１'), bone('右中指１')], hips = [bone('左足'), bone('右足')], shoulders = [bone('左腕'), bone('右腕')];
  const y = (b: Bone) => b.getWorldPosition(new Vector3()).y;
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const anchor = bone('上半身'), turn = new Quaternion();
  /** Per frame and side: the palm's height (share of hip → shoulder) and how far the hand (wrist → middle knuckle) points forward (+) or back (-) in her waist's frame. */
  const shares: number[][] = [], aheads: number[][] = [];
  const fps = 30;
  try {
    for (let i = 0; i <= fps * 7; i++) {
      const dt = i ? 1 / fps : 0;
      clock += dt * 1000;
      if (i === fps) { const cue: HerActionCue = { id: 'akimbo-1', action: 'hands-on-hips', at: now(), expiresAt: now() + HER_ACTION_CUE_MS }; sent.set(cue.id, cue); void motions.playHerAction(cue); }
      motions.frame();
      body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false });
      motions.afterBody(dt);
      standard.mesh.updateMatrixWorld(true);
      const hip = (y(hips[0]) + y(hips[1])) / 2, torso = (y(shoulders[0]) + y(shoulders[1])) / 2 - hip;
      shares.push([0, 1].map(k => ((y(wrists[k]) + y(knuckles[k])) / 2 - hip) / torso));
      anchor.getWorldQuaternion(turn).invert();
      aheads.push([0, 1].map(k => knuckles[k].getWorldPosition(new Vector3()).sub(wrists[k].getWorldPosition(new Vector3())).applyQuaternion(turn).normalize().z));
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); body.dispose(); measure.painter?.dispose(); standard.dispose(); }
  assert.deepEqual(outcomes.map(o => o.status), ['played'], JSON.stringify(outcomes));
  // The clip's hold is f50–f92 (1.7–3.1 s after it starts); the cue starts it within a frame or two of i = 30.
  const hold = shares.slice(fps + Math.round(1.9 * fps), fps + Math.round(2.9 * fps));
  for (const [left, right] of hold) assert.ok(Math.min(left, right) > 0.21 && Math.max(left, right) < 0.44, `palms at ${left.toFixed(3)} / ${right.toFixed(3)} of hip → shoulder`);
  // Without the contact the clip leaves the fingers hanging straight down, a little forward (0.13-0.16); resting on her waist they point down and back (~-0.46).
  for (const [left, right] of aheads.slice(fps + Math.round(1.9 * fps), fps + Math.round(2.9 * fps))) assert.ok(Math.max(left, right) < -0.25, `hands point back along her side ${left.toFixed(3)} / ${right.toFixed(3)}: not hanging`);
  const end = shares.at(-1)!;
  assert.ok(Math.max(...end) < 0.05, `back down at her sides after the action (${end.map(v => v.toFixed(3))})`);
});
