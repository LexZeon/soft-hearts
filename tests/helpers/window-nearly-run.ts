// 话到嘴边 on a real bundled model through the small window's own frame loop (docs/claude/2026-12-25-more-fresh.md): you write for a while, empty the
// box at t = 0; where her face and eyes point and how her head moves on the screen, with her listening (window-listening.ts) as it is in the app.
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { herMoodNow, NearlyScript, type MoodView, type NearlyBeat, type NearlyCharacter, type NearlyManner } from '../../shared/mood';
import { headFacing } from '../../src/unbound/her/head-facing';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { WindowListening } from '../../src/unbound/window-mode/window-listening';
import { WindowNearlySaid } from '../../src/unbound/window-mode/window-nearly-said';
import { NO_LIFE_OVERLAY } from '../../src/unbound/window-mode/window-arbiter';
import { herView, type Her } from './mood-body-view';
import { poutRig, type PoutModel } from './pout-talk-run';
import { card } from './window-face-fixture';
import { seeded } from './window-caught-run';

export interface NearlyShot { t: number; beat: NearlyBeat; /** How much of her look the overlay asks for. */ look: number; /** Degrees off you. */ face: number; eyes: number; /** Degrees: her head's tilt, + down for the pitch. */ roll: number; pitch: number; head: [number, number] }
export interface NearlyRun { shots: NearlyShot[]; manner: NearlyManner; /** The largest change of her head's move in a thirtieth of a second (px). */ jerk: number; headPx: number; seen: boolean }
export interface NearlyPlan { on?: boolean; seconds?: number; her?: Her; character?: Partial<NearlyCharacter>; random?: () => number; view?(v: any): any; input?(t: number, beat: NearlyBeat): Record<string, unknown>; /** You begin to write again at this second. */ again?: number }

export async function nearlyRun(model: PoutModel, fps: number, plan: NearlyPlan = {}): Promise<NearlyRun> {
  const rig = await poutRig(model, false), { body, face } = rig, figure = body.figure, W = 400, H = 560;
  try {
    face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
    const base = herView(plan.her), view: MoodView = plan.view?.(base) ?? base;
    const camera = new PerspectiveCamera(32, W / H, 0.1, 3000), tall = figure.heightUnits;
    camera.position.set(0, tall * 0.5, tall * 0.56 / Math.tan(16 * Math.PI / 180)); camera.lookAt(0, tall * 0.5, 0); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
    const lively = new WindowLiveliness(() => {}, seeded(41)), listening = new WindowListening(true), nearly = new WindowNearlySaid(plan.random ?? seeded(7), () => plan.on !== false);
    (lively as any).nearly = nearly; lively.style = { ...lively.style, values: { ...lively.style.values, ...plan.character } };
    const px = (up: number): [number, number] => { const e = figure.face!.eyes, v = figure.head!.localToWorld(new Vector3(0, e.y + up, e.z).divideScalar(MMD_UNIT_M)).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
    const shots: NearlyShot[] = [], lead = 7, up = new Vector3(), out = new Vector3(); let seen = false, key = -Infinity, emptied = false;
    for (let k = 0; k <= fps * (lead + (plan.seconds ?? 12)); k++) {
      const t = k / fps - lead, writing = t >= -5 && t < 0 || plan.again !== undefined && t >= plan.again && t < plan.again + 1.5;
      if (writing && t - key >= 0.25) { key = t; listening.cue('typing'); if (t > 0) nearly.cue('over', view, true); }
      if (t >= 0 && !emptied) { emptied = true; listening.cue('typing-cleared'); seen = nearly.cue('emptied', view, true); }
      face.setMood(view);
      const given = plan.input?.(t, nearly.script.beat) ?? {};
      listening.frame(1 / fps, { activity: { dancing: false, nodding: false, showing: false, herLife: null, acting: false }, answering: false, nowMs: (t + lead) * 1000, owner: figure.mesh, character: 'x' });
      let look = 0; const own = nearly.frame.bind(nearly); (nearly as any).frame = (...a: Parameters<typeof own>) => { const life = own(...a); look = life?.look ?? 0; return life; };
      lively.frame(k ? 1 / fps : 0, body, face, { view, rig: null, env: { shown: true, adjusting: false, voiced: false, speaking: false }, pointer: { x: 0.9, y: -0.9 }, eyes: { x: 0, y: 0.6 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false,
        adjusting: false, thinking: false, camera, lift: 0, width: W, height: H, scene: null, ownLife: listening.over(NO_LIFE_OVERLAY), ...given } as never);
      (nearly as any).frame = own;
      figure.mesh.updateMatrixWorld(true);
      const facing = headFacing(figure.head) ?? 0, eyeYaw = (figure.eyeInHead()[0]?.yaw ?? 0) * Math.PI / 180, m = figure.head!.matrixWorld.elements;
      up.set(m[4]!, m[5]!, m[6]!).normalize(); out.set(m[8]!, m[9]!, m[10]!).normalize();
      shots.push({ t, beat: nearly.script.beat, look, face: facing * 180 / Math.PI, eyes: (facing + eyeYaw) * 180 / Math.PI, roll: Math.asin(up.x) * 180 / Math.PI, pitch: Math.atan2(up.z, up.y) * 180 / Math.PI, head: px(0) });
    }
    let jerk = 0; const step = Math.round(fps / 30);
    for (let k = lead * fps; k < shots.length; k++) { const a = shots[k]!.head, b = shots[k - step]!.head, c = shots[k - 2 * step]!.head; jerk = Math.max(jerk, Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1])); }
    return { shots: shots.filter(s => s.t >= 0), manner: nearly.script.manner, jerk, headPx: Math.abs(px(0.1)[1] - px(-0.1)[1]), seen };
  } finally { rig.close(); }
}

/** One scene without a model: how long she waits, whether she looks once more, how far she leans in (tests/mood-links.test.ts). */
export function nearlyWaited(view: MoodView): { waits: number; looksAgain: number; lean: number } {
  const script = new NearlyScript(() => 0.5), character = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
  let waits = 0, looksAgain = 0, lean = 0; script.emptied();
  for (let k = 0; k < 30 * 60; k++) { script.frame({ dt: 1 / 30, may: true, character, mood: herMoodNow(view) }); if (script.beat === 'later') looksAgain ||= k / 30; else if (!looksAgain && script.beat !== 'idle' && script.beat !== 'ease') waits += 1 / 30; lean = Math.max(lean, script.pose.lean); }
  return { waits: Math.round(waits * 10) / 10, looksAgain: Math.round(looksAgain), lean: Math.round(lean * 1000) / 1000 };
}
