/**
 * The programs of what she sleeps on, compiled ahead (docs/claude/2026-12-28-sleepy-way-round13.md): the shadow on the floor, her pillow and her desk were
 * first drawn as she set off to bed, and the page waited for the graphics card a tenth to a fifth of a second just then. The same way as the jelly's
 * (jelly-warm.ts): off to the side, against the scene she is drawn in, in a task after a frame, and kept while she has a bed. Nothing is drawn by it.
 */
import { Group, Mesh, PlaneGeometry, type Camera, type Material, type Mesh as Drawn, type Scene } from 'three';
import { programsReady, type WarmRenderer } from './jelly-warm';

export class SleepWarmer {
  private readonly ghosts = new Group();
  private readonly undo: (() => void)[] = [];
  private asked = false; private gone = false;
  /** Compiled and ready to draw with. */
  ready = false;

  /** `drawn`: her own meshes (the first of them drawn says with what and where); `materials`: what she sleeps on is drawn with. */
  constructor(drawn: readonly Drawn[], materials: readonly Material[], private readonly later: (run: () => void) => void = run => { setTimeout(run, 0); }) {
    const flat = new PlaneGeometry(1, 1); for (const material of materials) this.ghosts.add(new Mesh(flat, material));
    for (const mesh of drawn) {
      const previous = mesh.onBeforeRender, self = this;
      const hook: Drawn['onBeforeRender'] = function (this: Drawn, renderer, scene, camera, ...rest) { previous.call(this, renderer, scene, camera, ...rest); self.noticed(renderer as unknown as WarmRenderer, scene, camera); };
      mesh.onBeforeRender = hook; this.undo.push(() => { if (mesh.onBeforeRender === hook) mesh.onBeforeRender = previous; });
    }
  }
  private noticed(renderer: WarmRenderer, scene: Scene, camera: Camera): void {
    if (this.asked || this.gone) return; this.asked = true;
    this.later(() => { this.release(); if (!this.gone) void programsReady(renderer, this.ghosts, camera, scene).then(ready => { this.ready = ready; }, () => { /* made when they are first drawn, as before */ }); });
  }
  private release(): void { for (const undo of this.undo.splice(0)) undo(); }
  dispose(): void { this.gone = true; this.release(); (this.ghosts.children[0] as Drawn | undefined)?.geometry.dispose(); }
}
