/**
 * Full screen while her model changes (docs/claude/2026-12-24-review-c632-swap.md): which model stands on screen, which was asked for last,
 * and what a scene from the host means for the one still shown. Pure, so the page (main.ts) keeps only the loading and the drawing.
 *
 *  - Until the next one is ready, the one on screen goes by her own scene: a scene that names another model changes the room (the screen,
 *    the lights, the camera's distance), nothing of hers: not where she stands, how she breathes, walks or moves.
 *  - The next one cannot be made: she stays and stands in for her (the host's current character is the next one already), so scenes reach her
 *    again, with her own model kept in them. The model is tried again when another is picked and this one after it, or when the host says it
 *    again (host.ts sends a scene again after a failure); not when she only walked somewhere.
 *
 * The small window's half is window-mode/window-stage-model.ts loadModel.
 */
import type { UnboundScene } from '../../shared/unbound/scene';
import { keyOfFigure } from './figure-scene';
import { floorOf } from './floor-crossing';

const withoutPlace = ({ revision: _revision, senses: _senses, world: _world, ...rest }: UnboundScene) => JSON.stringify(rest);
/** Only where she stands (or the screen) changed: her own walk, a pull, the display. */
const movedOnly = (was: UnboundScene, now: UnboundScene) => JSON.stringify(was.world) !== JSON.stringify(now.world) && withoutPlace(was) === withoutPlace(now);

export class FigureSwap {
  /** The model asked for last (it may still be loading, or have failed: then hers again). */
  asked = '';
  /** The model on screen, and the card she is. */
  shown = '';
  characterId = '';
  /** The last scene the host sent: what the next one starts from. */
  newest: UnboundScene | null = null;
  /** The next one is being prepared beside her: she takes no hand, and plays no beat of the next one's words. */
  changing = false;
  private failed = '';

  /** A scene from the host: the scene the one on screen goes by from now on (`current`: the one until now). */
  take(scene: UnboundScene, current: UnboundScene | null): UnboundScene {
    const key = keyOfFigure(scene), was = this.newest;
    this.newest = scene;
    if (key !== this.failed || (was && was !== scene && !movedOnly(was, scene))) this.failed = '';
    if (!current || !this.shown || key === this.shown) return scene;
    if (this.failed) return { ...scene, modelUrl: current.modelUrl, reviewed: current.reviewed };
    return { ...scene, modelUrl: current.modelUrl, reviewed: current.reviewed, characterId: current.characterId, motion: current.motion, breath: current.breath, body: current.body, physics: current.physics,
      world: floorOf(scene) === floorOf(current) ? { ...scene.world, placement: current.world.placement } : scene.world };
  }
  /** She stands in for one that cannot be made. */
  get standsIn(): boolean { return this.failed !== ''; }

  /** `scene`'s model takes her place. */
  arrived(scene: UnboundScene): void { this.asked = this.shown = keyOfFigure(scene); this.characterId = scene.characterId ?? ''; this.failed = ''; }
  /** It could not be made: the one on screen stays. */
  gaveUp(): void { this.failed = this.asked === this.shown ? '' : this.asked; this.asked = this.shown; }
}
