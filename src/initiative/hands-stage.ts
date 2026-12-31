/**
 * I-087 牵手、拉钩、击掌 on the stage: the reach (hand-reach.ts) and its abstract input (hand-input.ts) as one layer, so
 * src/stage/MmdStage.ts only adds wiring. The stage gives it the latest cursor reading (the same 100 ms reading the gaze follows) and
 * whether 跟随鼠标 is on; a pose source can replace the mouse (`input.use`) without anything else changing.
 */
import type { Bone, Camera, SkinnedMesh } from 'three';
import type { LifeActivity } from '../stage';
import { HandInput } from '../senses';
import { HandReach, type HandReachCue, type HandReachState } from './hand-reach';
import type { HandsStageCommand } from '../../shared/behaviors/hands/session';

/** After the window last moved, the cursor is still the drag's for this long (s). */
const CARRIED_S = 0.6;
const windowAt = () => typeof window === 'undefined' || !Number.isFinite(window.screenX) ? null : { x: window.screenX, y: window.screenY };

export class HandsStageLayer {
  readonly input = new HandInput();
  readonly reach = new HandReach();

  get active(): boolean { return this.reach.active; }

  private seenAt: { x: number; y: number } | null = null;
  private carriedFor = 0;
  /** `place`: where her window is on the desktop now (null: no window to ask). */
  constructor(private readonly place: () => { x: number; y: number } | null = windowAt) {}

  /**
   * One display frame, before the writers: the reading of "where your hand is" and the reach's own clocks. While her window is being moved the
   * cursor is your grip on the window, not a hand to meet: she keeps her hand where she would hold it by herself, or it flails after the drag.
   */
  frame(delta: number, owner: SkinnedMesh | null, pointer: Readonly<{ x: number; y: number }> | null, follow: boolean): void {
    const at = this.place(), before = this.seenAt;
    this.carriedFor = at && before && (at.x !== before.x || at.y !== before.y) ? CARRIED_S : Math.max(0, this.carriedFor - delta);
    this.seenAt = at;
    const reading = this.input.frame(pointer, follow);
    this.reach.frame(delta, owner, this.carriedFor > 0 ? null : reading);
  }

  applyPose(port: { remember(bone: Bone): void }, camera: Camera | null): void { this.reach.applyPose(port, camera); }
  activity(base: LifeActivity | null): LifeActivity | null { return this.reach.activity(base); }

  /** `side`: the arm to reach with (Codex T-820: the high five's, picked by what the body can raise); null: the right one, else the left. */
  start(cue: HandReachCue, side: 'left' | 'right' | null = null): void { this.reach.start(cue, side); }
  command(command: HandsStageCommand): void {
    if (command === 'hold') this.reach.hold();
    else if (command === 'touch') this.reach.touch();
    else if (command === 'squeeze') this.reach.squeeze();
    else if (command === 'wave') this.reach.wave();
    else this.reach.release();
  }
  anchor(camera: Camera | null, width: number, height: number) { return this.reach.anchor(camera, width, height); }
  near(camera: Camera | null, owner: SkinnedMesh | null): boolean { return this.reach.near(this.input.read(), camera, owner); }
  state(): HandReachState { return this.reach.getState(); }
}
