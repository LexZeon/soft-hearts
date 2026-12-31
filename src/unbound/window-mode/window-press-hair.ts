/**
 * A press on her cheek that lands on a strand of hair does not start a pinch (Codex C-520 T-763/T-770, round 5; the check is src/stage/cheek-occlusion.ts).
 * This is the window stage's part: it knows the shown model's meshes, prepares them in the background once the model is up (the hair's pictures
 * read into memory, the working memory made, one dry press so the code is warm: the first real press then does none of that), and answers the
 * pinch's question with the camera as it is now. A check that fails for any reason lets the press through.
 */
import type { Camera, Mesh, Object3D } from 'three';
import { hairAtPress, warmHairPress } from '../../stage';

export interface PressView { camera: Camera; width: number; height: number }
const later = (run: () => void): void => {
  const idle = (globalThis as { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 2000 }); else setTimeout(run, 50);
};
/** Shown now: the mesh and everything it hangs from. */
const drawn = (mesh: Object3D): boolean => { for (let o: Object3D | null = mesh; o; o = o.parent) if (!o.visible) return false; return true; };

export class WindowPressHair {
  private meshes: Mesh[] = [];
  /** Which attach is the live one: a later attach or a clear ends an earlier one's background queue. */
  private token = 0;
  /** The model is in the scene and its pictures are in: collect its meshes and prepare them in the background, one mesh at a time. */
  attach(root: Object3D, current: () => boolean, view: () => PressView): void {
    const meshes: Mesh[] = [];
    root.traverse(object => { if ((object as Mesh).isMesh) meshes.push(object as Mesh); });
    this.meshes = meshes;
    const mine = ++this.token;
    const queue = meshes.slice();
    const step = async (): Promise<void> => {
      if (!current() || mine !== this.token) return;
      const mesh = queue.shift();
      try {
        if (mesh) await warmHairPress([mesh]);
        else { const { camera, width, height } = view(); hairAtPress(camera, meshes.filter(drawn), width, height, width / 2, height * 0.4); return; } // the dry press
      } catch { /* the press prepares its memory itself; hair it has no picture for lets the press through */ }
      later(() => { void step(); });
    };
    later(() => { void step(); });
  }
  /** The model is gone (not merely hidden: a hidden window keeps its model and its hair): forget its meshes and stop the preparing. */
  clear(): void { this.meshes = []; this.token++; }
  blocks(view: PressView, x: number, y: number): boolean {
    try { return this.meshes.length > 0 && hairAtPress(view.camera, this.meshes.filter(drawn), view.width, view.height, x, y); } catch { return false; }
  }
}
