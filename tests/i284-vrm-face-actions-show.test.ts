// I-284 follow-up (docs/claude/2026-12-06-i284-vrm-model-profile.md, "VRM 的脸部动作显不出来"): with a check-up (模型档案) a VRM's face
// actions (wink, pout, cheek puff, tongue out) were reported "played" while the VRM's own face shapes stayed at 0. This plays them on the
// window's real frame loop WITH the profile attached (the way the window stage attaches it; tests/unbound-vrm-gaps-loop.test.ts attaches none)
// and reads the VRM's own morph targets (the ones its expressions bind), not a screenshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { MorphBind } from '../src/stage';
import { HER_ACTION_CUE_MS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionCue, type HerActionId, type HerActionOutcome } from '../shared/actions/her-actions';
import type { BodyMotionPlan } from '../shared/actions';
import { loadWindowModel } from '../src/unbound/window-mode/window-model';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { NO_MOTION_BLOCKS, slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { standardFaceOf } from '../src/unbound/model/standard-face';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { faceView } from './helpers/window-face-fixture';
import { max } from './helpers/unbound-gene';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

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

/** What a face action should make the VRM's own shapes do: the expression slots it stands on (one is enough; the sum of the binds' own values). */
const WATCH: Record<'wink' | 'pout', readonly ('blinkLeft' | 'blinkRight' | 'mouthPucker' | 'u')[]> = { wink: ['blinkLeft', 'blinkRight'], pout: ['mouthPucker', 'u'] };
const level = (binds: readonly MorphBind[]) => binds.reduce((sum, bind) => sum + (bind.mesh.morphTargetInfluences?.[bind.index] ?? 0) / (bind.weight || 1), 0);

async function run(source: 'one' | 'synthetic', action: 'wink' | 'pout') {
  const bytes = settledVmdBytes(url => catalogMotionFile(HER_ACTION_PACK, /\/([a-z-]+)\.vmd$/.exec(url)![1]), { delayMs: 3 });
  const file = source === 'one' ? new Uint8Array(await readFile('assets/bundled/one/one.vrm')) : syntheticVrm({ face: 'full', body: 'full' });
  const parsed = await parseVrmModel(file, { textureLoader: inertTextures, relaxArms: false });
  const outcomes: HerActionOutcome[] = [], sent = new Map<string, HerActionCue>();
  // The window engine's own load (lid repair included), as the stage does it.
  const measure = (await loadWindowModel('asset://her/model.vrm', { host: { ...stageHost(sent, outcomes), getRestStand: async () => null } as never, current: () => true,
    idle: shippedIdle(), random: () => 0.5, breath: 0.5, loadVrm: async () => parsed, log: () => {} } as never))!;
  const standard = measure.standard!, figure = measure.figure, body = measure.body;
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  const rig = windowFaceRig(standard.mesh, null, false, figure.head, standard);
  const face = new WindowFace(); face.attach(rig); body.bindFace(slotBindings(rig, face.blushMorph()));
  let clock = 1_000_000;
  const now = () => clock, e = env();
  const motions = new WindowMotions(stageHost(sent, outcomes), () => e, now);
  motions.attach({ figure, mesh: standard.mesh, reviewed: false, retarget: measure.retarget, transform: measure.transform, profile: measure.profile, standard: true,
    standardFace: standardFaceOf(standard) });
  motions.setMood(e.view);
  const watched = WATCH[action].map(slot => ({ slot, binds: standard.model.expression(slot) }));
  const values: Record<string, number[]> = Object.fromEntries(watched.map(w => [w.slot, []]));
  const fps = 30;
  try {
    for (let i = 0; i <= fps * 5; i++) {
      const dt = i ? 1 / fps : 0;
      clock += dt * 1000;
      if (i === fps) { const cue: HerActionCue = { id: `${action}-1`, action: action as HerActionId, at: now(), expiresAt: now() + HER_ACTION_CUE_MS }; sent.set(cue.id, cue); void motions.playHerAction(cue); }
      face.setMood(e.view);
      motions.frame();
      const goals = face.frame(dt, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: figure.heightM });
      body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false, face: goals });
      motions.afterBody(dt);
      for (const w of watched) values[w.slot].push(level(w.binds));
      await bytes.settle();
    }
  } finally { bytes.restore(); motions.dispose(); body.dispose(); measure.painter?.dispose(); standard.dispose(); }
  return { outcomes, values, watched };
}

for (const source of ['synthetic', 'one'] as const) for (const action of ['wink', 'pout'] as const) if (!(source === 'synthetic' && action === 'wink')) { // the synthetic VRM has no single-eye shape
  test(`VRM (${source}) with its check-up: "${action}" is reported played AND shows on the VRM's own face shapes, then goes back`, { timeout: 300_000 }, async () => {
    const r = await run(source, action);
    assert.deepEqual(r.outcomes.map(o => o.status), ['played'], JSON.stringify(r.outcomes));
    const peak = max(Object.values(r.values).map(v => max(v.slice(30))));
    assert.ok(peak > 0.3, `${action}: a face shape of the VRM's own moves (peaks ${JSON.stringify(Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, +max(v).toFixed(3)])))})`);
    for (const [slot, v] of Object.entries(r.values)) assert.ok(v.at(-1)! < 0.05, `${slot} back to rest (${v.at(-1)!.toFixed(3)})`);
  });
}
