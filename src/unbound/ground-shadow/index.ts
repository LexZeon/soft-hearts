/**
 * The shadow under her feet while she stands or walks (README.md). Kneeling, sitting and lying: none of hers is drawn, only
 * the small spots under the desk's legs. The stage calls `draw` after her frame and after the click-through probe; with the
 * setting off it returns at once and nothing is made or drawn.
 */
import { Matrix4, Vector3, type Camera, type Object3D, type Scene, type SkinnedMesh, type WebGLRenderer } from 'three';
import { blobOf, eased, GROUND_SHADOW_KNOBS, groundShadowOn, strongest, uprightBySpan, uprightOf, type Blob, type GroundShadowKnobs } from '../../../shared/unbound/ground-shadow';
import { FloorShadow } from './floor';
import { measureOutline, outlineMeshes, placeGroup, type PointGroup } from './points';
import { deskLegs } from './props';

export interface ShadowedFigure { mesh: SkinnedMesh; heightUnits: number; floorUnits: number }

interface Leg { bone: Object3D; rest: number }

/** The named bones with their height above the floor in the bind pose (both MMD models and the standard skeleton use these names). */
function legBones(figure: ShadowedFigure, names: readonly string[]): Leg[] {
  const skeleton = figure.mesh.skeleton, out: Leg[] = [], bind = new Matrix4(), at = new Vector3();
  for (const name of names) {
    const i = skeleton.bones.findIndex(bone => bone.name === name);
    if (i < 0 || !skeleton.boneInverses[i]) return [];
    at.setFromMatrixPosition(bind.copy(skeleton.boneInverses[i]).invert());
    out.push({ bone: skeleton.bones[i], rest: at.y * figure.mesh.scale.y + figure.floorUnits });
  }
  return out;
}

export class GroundShadow {
  private floor: FloorShadow | null = null;
  private measured: SkinnedMesh | null = null;
  private outline: PointGroup[] = [];
  /** Each group's points this frame. */
  private placed: { points: Float32Array; count: number }[] = [];
  /** Her hip and knee bones with their height above the floor at rest; empty when the model names none. */
  private knees: Leg[] = [];
  private hips: Leg[] = [];
  private shown: number | null = null;
  private drawnAt = 0;
  private readonly eye = new Vector3();
  /** What the last frame drew (developer readout and tests). `upright`: how much of her own shadow is shown. */
  last = { floor: 0, groups: 0, upright: 0, ms: 0 };
  /** Live values: the shipped knobs (a developer may try others in the running window). */
  knobs: GroundShadowKnobs = GROUND_SHADOW_KNOBS;

  constructor(private readonly renderer: WebGLRenderer) {}

  /** Call after the frame with her was rendered (matrices current) and after the pixel probe read it. */
  draw(figure: ShadowedFigure | null | undefined, camera: Camera, scene: Scene): void {
    if (!groundShadowOn()) { this.shown = null; this.forget(); return; } // on again: at once, not faded from what was last drawn
    if (!figure || !figure.mesh.parent || !figure.mesh.visible) return;
    const started = performance.now(), knobs = this.knobs;
    if (figure.mesh !== this.measured) {
      this.measured = figure.mesh; this.outline = measureOutline(outlineMeshes(figure.mesh));
      this.placed = this.outline.map(group => ({ points: new Float32Array(group.local.length), count: 0 }));
      this.knees = legBones(figure, ['左ひざ', '右ひざ']); this.hips = legBones(figure, ['左足', '右足']); this.shown = null; // ui-zh-ok: MMD bone names inside the model file, not interface text
    }
    const height = figure.heightUnits, floorY = figure.mesh.position.y - figure.floorUnits;
    const up = (legs: Leg[]) => legs.map(leg => [leg.bone.matrixWorld.elements[13] - floorY, leg.rest] as const);
    const target = this.knees.length && this.hips.length ? uprightOf(up(this.knees), up(this.hips)) : uprightBySpan(this.jointSpan(), height);
    const upright = this.shown = eased(this.shown, target, (started - this.drawnAt) / 1000, knobs.fadeS);
    this.drawnAt = started;
    const onFloor: Blob[] = [];
    if (upright > 0.002) {
      const ceiling = floorY + knobs.lift * height;
      this.outline.forEach((group, i) => {
        const here = this.placed[i];
        here.count = placeGroup(group, ceiling, here.points);
        const blob = here.count ? blobOf(here.points, here.count, floorY, height, knobs) : null;
        if (blob) { blob.s *= upright; onFloor.push(blob); }
      });
    }
    camera.getWorldPosition(this.eye);
    const cx = figure.mesh.position.x, cz = figure.mesh.position.z;
    const across = Math.hypot(this.eye.x - cx, this.eye.z - cz), down = this.eye.y - floorY;
    // Seen nearly edge-on a blob is drawn thicker along the view.
    const sine = down / Math.max(1e-6, Math.hypot(across, down));
    const stretch = Math.min(3.5, Math.max(1, knobs.tilt / Math.max(0.02, sine)));
    const blobs = strongest([...onFloor, ...deskLegs(scene, height)]);
    const floor = this.floor ??= new FloorShadow();
    floor.draw(this.renderer, camera, blobs, knobs.strength, this.eye, stretch, knobs.edgePx);
    this.last = { floor: blobs.length, groups: this.outline.length, upright, ms: performance.now() - started };
    floor.note(this.last);
  }

  /** Nothing of a model is held while the setting is off: a model changed meanwhile can be let go. */
  private forget(): void { this.measured = null; this.outline = []; this.placed = []; this.knees = []; this.hips = []; }

  private jointSpan(): number {
    let low = Infinity, high = -Infinity;
    for (const group of this.outline) { const y = group.bone.matrixWorld.elements[13]; if (y < low) low = y; if (y > high) high = y; }
    return high - low;
  }

  dispose(): void { this.floor?.dispose(); this.floor = null; this.forget(); }
}
