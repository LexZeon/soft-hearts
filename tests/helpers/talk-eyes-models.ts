/**
 * Models that are not VRoid's, for her eyes while she talks (docs/claude/2026-12-21-eyes-shut-while-talking.md, "用户自己的模型"): the synthetic
 * VRM whose smile is one whole-face "happy", or "^ ^" arcs of their own over her eyes, or both, in the same frame loop as the bundled models
 * (talk-eyes-run.ts). What is read is the VRM's own face as drawn, each part as a share of its full smile (the lids and the arcs as closed eyes).
 */
import type { SkinnedMesh } from 'three';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import type { PoutRig } from './pout-talk-run';
import { syntheticVrm, type SyntheticVrmOptions } from './synthetic-vrm';
import { FULL_FACE, SMILE_MOVES, SMILE_POINTS, type SmileKind } from './synthetic-vrm-face';
import { windowVrm } from './unbound-vrm';
import { faceView } from './window-face-fixture';

export interface DrawnSmile { readonly lids: number; readonly arcs: number; readonly iris: number; readonly mouth: number; readonly cheek: number; readonly brow: number }

/** The synthetic VRM in its window body, as poutRig makes a bundled one (only what talkEyesRun reads), and how its face is drawn now. */
export async function smileRig(smile: SmileKind | null, more: SyntheticVrmOptions = {}): Promise<{ rig: PoutRig; drawn(): DrawnSmile; mesh: SkinnedMesh }> {
  const w = await windowVrm(syntheticVrm({ face: 'full', ...more, ...(smile ? { smile } : {}) })), standard = w.standard, mesh = standard.mesh;
  const own = windowFaceRig(mesh, null, false, w.figure.head, standard), face = new WindowFace();
  face.attach(own); face.setMood(faceView({ primary: 'calm', companion: null }));
  w.body.bindFace(slotBindings(own, face.blushMorph()));
  const drawnOn = standard.model.meshes.find(m => m.morphTargetDictionary?.Fcl_EYE_Close !== undefined)!, position = drawnOn.geometry.getAttribute('position');
  const at = (x: number, y: number, z: (v: number) => boolean = v => v > 0.05) => {
    let best = -1, far = Infinity;
    for (let v = 0; v < position.count; v++) { const d = Math.hypot(position.getX(v) - x, position.getY(v) - y); if (d < far && z(position.getZ(v))) { far = d; best = v; } }
    return best;
  };
  const surface = (x: number) => 0.09 - 3 * x * x, eye = FULL_FACE.irisX;
  const points = { lid: at(eye, FULL_FACE.irisY + FULL_FACE.irisR + 0.012), mouth: at(...SMILE_POINTS.mouth), cheek: at(...SMILE_POINTS.cheek), brow: at(...SMILE_POINTS.brow),
    arc: at(eye, FULL_FACE.irisY + 0.004, z => z < surface(eye) - 0.01 && z > 0.03), iris: at(eye, FULL_FACE.irisY, z => z > surface(eye) + 0.004) };
  const moved = (v: number, axis: 'getY' | 'getZ') => (drawnOn.morphTargetInfluences ?? []).reduce((sum, weight, i) => sum + (weight ? weight * drawnOn.geometry.morphAttributes.position[i][axis](v) : 0), 0);
  const drawn = () => ({ lids: -moved(points.lid, 'getY') / 0.012, arcs: moved(points.arc, 'getZ') / SMILE_MOVES.arc, iris: -moved(points.iris, 'getZ') / 0.015,
    mouth: moved(points.mouth, 'getY') / SMILE_MOVES.mouth, cheek: moved(points.cheek, 'getY') / SMILE_MOVES.cheek, brow: moved(points.brow, 'getY') / SMILE_MOVES.brow });
  // `model` only tells the run which bundled files a rig came from; every test of this rig reads the drawn face.
  const rig = { model: 'One', body: w.body, face, standard } as unknown as PoutRig;
  return { rig: { ...rig, close: w.close }, drawn, mesh: drawnOn };
}
