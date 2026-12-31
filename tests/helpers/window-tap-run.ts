// A tap in the small window on a real bundled model, measured as it is seen: the same run with and without the tap (docs/claude/
// 2026-12-22-small-window-tap.md). Shares are of her head's height on the screen; steps are CSS px per rendered frame in a 400 x 560 window.
import { PerspectiveCamera, Vector3 } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { tapReach } from '../../shared/behaviors/touch-response/tap-move';
import type { TouchFaceId } from '../../shared/mood';
import { tapSpotOn } from '../../src/unbound/window-mode/window-tap-move';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { poutRig, type PoutModel } from './pout-talk-run';
import { card, faceView } from './window-face-fixture';

const W = 400, H = 560, WARM_S = 3;
export const TAP_SPOTS = {
  cheek: { x: 0.3, y: -0.12, part: 'face', side: null }, otherCheek: { x: -0.3, y: -0.12, part: 'face', side: null }, top: { x: 0, y: 0.5, part: 'hair', side: null },
  shoulder: { x: 0.55, y: -0.85, part: 'arm', side: 'left' }, chest: { x: 0.05, y: -1.1, part: 'torso', side: null },
} as const;
export interface TapRun {
  /** At `t` s after the tap: how far her eyes and her crown are from where they would be, in head heights; her eyes' own yaw then (rad). */
  at(t: number): { eyes: number; crown: number; eyeYaw: number };
  /** The largest move of the middle of her head in one rendered frame (px). */
  step: number;
  headPx: number;
}
/** `taps`: at these seconds. `around` changes the stage's inputs (speaking, a picked motion). */
export async function tapRun(model: PoutModel, spot: keyof typeof TAP_SPOTS, fps: number, face: TouchFaceId = 'smile', taps: readonly number[] = [0], around: { speaking?: boolean } = {}): Promise<TapRun> {
  type Shot = { eyes: number[]; crown: number[]; centre: number[]; eyeYaw: number };
  const run = async (tapped: boolean) => {
    const rig = await poutRig(model, false), { body, face: f } = rig, figure = body.figure;
    try {
      f.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
      const view = faceView({ primary: 'calm', companion: null });
      f.setMood(view);
      const camera = new PerspectiveCamera(32, W / H, 0.1, 3000), tall = figure.heightUnits;
      camera.position.set(0, tall * 0.5, tall * 0.56 / Math.tan(16 * Math.PI / 180)); camera.lookAt(0, tall * 0.5, 0); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
      let s = 41; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const lively = new WindowLiveliness(() => {}, random), reach = tapReach(figure.face, figure.heightM), eyes = figure.face!.eyes, shots: Shot[] = [];
      const px = (x: number, y: number, z: number) => { const v = figure.head!.localToWorld(new Vector3(x, y, z).divideScalar(MMD_UNIT_M)).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
      const headPx = () => Math.hypot(...px(0, eyes.y + reach.headM / 2, 0).map((v, i) => v - px(0, eyes.y - reach.headM / 2, 0)[i]) as [number, number]);
      for (let k = 0; k <= fps * (WARM_S + 4.2); k++) {
        const t = k / fps - WARM_S;
        for (const [i, tap] of taps.entries()) if (tapped && Math.abs(t - tap) < 0.5 / fps) {
          const at = TAP_SPOTS[spot], from = px(eyes.x, eyes.y, eyes.z), size = headPx();
          f.tapMove.measure(figure); f.tapMove.start(tapSpotOn({ camera, width: W, height: H }, figure, from[0] + at.x * size, from[1] - at.y * size, at)!, lively.style.values);
          f.setMood({ ...view, touchFace: { id: `touch-${i}`, kind: 'click', face, smile: 0, eyelids: 0, at: Date.now(), until: Date.now() + 2500 } } as never);
        }
        lively.frame(k ? 1 / fps : 0, body, f, { view, rig: null, env: { shown: true, adjusting: false, voiced: false, speaking: around.speaking === true }, pointer: { x: 0.8, y: -0.8 }, eyes: { x: 0, y: 0.5 }, follow: false,
          pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: 0, width: W, height: H, scene: null, still: 1 } as never);
        figure.mesh.updateMatrixWorld(true);
        shots.push({ eyes: px(eyes.x, eyes.y, eyes.z), crown: px(0, eyes.y + reach.headM / 2, 0), centre: px(0, eyes.y, 0), eyeYaw: figure.eyeInHead()[0].yaw });
      }
      return { shots, headPx: headPx() };
    } finally { rig.close(); }
  };
  const plain = await run(false), touched = await run(true), gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let step = 0;
  for (let k = WARM_S * fps; k + 1 < touched.shots.length; k++) step = Math.max(step, gap(touched.shots[k + 1].centre, touched.shots[k].centre));
  return { step, headPx: touched.headPx, at: t => {
    const k = Math.round((t + WARM_S) * fps), a = plain.shots[k], b = touched.shots[k];
    return { eyes: gap(a.eyes, b.eyes) / touched.headPx, crown: gap(a.crown, b.crown) / touched.headPx, eyeYaw: b.eyeYaw - a.eyeYaw };
  } };
}
