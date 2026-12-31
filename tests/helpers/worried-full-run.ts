// I-313 in full screen, on a real bundled model through the page's own order (nobody drives her → her face → the idle layer → her frame): how far her
// face and her eyes are off you, whose eye is the camera, straight in front of her. The small window's: window-worried-run.ts.
import { PerspectiveCamera } from 'three';
import type { MoodView, WorryStage } from '../../shared/mood';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { headFacing } from '../../src/unbound/her/head-facing';
import { HerOutFace } from '../../src/unbound/her/out-face';
import { REST_TARGETS } from '../../src/unbound/motion/generator';
import { UnboundIdleLayer, idleWanted } from '../../src/unbound/motion/unbound-idle';
import { herView } from './mood-body-view';
import { poutRig, type PoutModel } from './pout-talk-run';
import { seeded } from './window-caught-run';
import { card } from './window-face-fixture';

export interface FullStep { /** From here on (s; you say it at 0). */ at: number; stage: WorryStage | null; view?: Record<string, unknown> }
export interface FullShot { t: number; /** Degrees off you: her face, her eyes. */ face: number; eyes: number }

export async function worriedFullRun(model: PoutModel, fps: number, plan: { steps: readonly FullStep[]; seconds: number; lead: number }): Promise<FullShot[]> {
  const rig = await poutRig(model, false), figure = rig.body.figure, mesh = figure.mesh, her = new HerOutFace(seeded(41)), idle = new UnboundIdleLayer(async () => null), gene = model === 'Gene', DEG = 180 / Math.PI;
  try {
    idle.attach(figure, figure.heightM);
    her.attach({ body: figure, mesh, profile: rig.standard ? null : new StageModelProfile(mesh, { reviewed: gene }), painter: null, reviewed: gene, standard: !!rig.standard, url: '', vrm: rig.standard } as never);
    her.loadLife(await loadLivelinessForEngine()); her.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
    const camera = new PerspectiveCamera(24, 16 / 9, 0.1, 400), y = figure.heightM * 0.9 / MMD_UNIT_M; camera.position.set(0, y, 2.6 / MMD_UNIT_M); camera.lookAt(0, y, 0); camera.updateMatrixWorld(); her.camera = camera;
    const base = herView(), shots: FullShot[] = []; let stage: WorryStage | null = null, began = 0, n = 0;
    for (let k = 0; k <= fps * (plan.lead + plan.seconds); k++) {
      const t = k / fps - plan.lead, dt = k ? 1 / fps : 0, now = plan.steps.filter(s => t >= s.at - 1e-9).at(-1);
      if ((now?.stage ?? null) !== stage) { stage = now?.stage ?? null; began = t; n++; }
      her.setMood({ ...base, ...now?.view, ...(stage ? { worry: { id: `worry-${n}-${stage}`, stage, ageMs: Math.max(0, (t - began) * 1000), strength: 1 } } : {}) } as MoodView);
      her.wrap(idle.wrap(figure)).setPoseTargets(REST_TARGETS);
      const out = her.frame(dt, idle.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, nowMs: 1_000_000 + (t + plan.lead) * 1000 });
      idle.frame(dt, idleWanted({ performing: out.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' })); figure.frame(dt); mesh.updateMatrixWorld(true);
      const face = (headFacing(figure.head) ?? 0) * DEG; shots.push({ t, face, eyes: face + (figure.eyeInHead()[0]?.yaw ?? 0) });
    }
    return shots;
  } finally { her.attach(null); rig.close(); }
}
