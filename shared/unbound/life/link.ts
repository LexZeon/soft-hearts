/** What her life host asks of her host and window (shared/unbound/life/host.ts). */
import type { LifeSpot } from './action';
import type { ActionKind, UserEndCause } from '../action-ends'; // the one interruption arbiter
import type { GoTarget } from '../her-position'; // I-193: her reply's "go where" words
import type { LifeCommand } from './types';
export interface LifeLink {
  /** She is out and her window is on screen. */
  shown(): boolean;
  fullscreen(): boolean;
  /** She is out at all (the senses she reads exist only then). */
  out(): boolean;
  send(command: LifeCommand): void;
  /** Where she stands now (null before her world is known), and a spot on her floor. */
  here(): LifeSpot | null;
  toWorld(spot: LifeSpot): { xM: number; depthM: number } | null;
  /** Where a walk to it ends among others on stage (null: she stays); absent: toWorld. `asked`: the spot was named to you or by you (her go-word); `short`: only part of the way. */
  stand?(spot: LifeSpot, asked?: boolean): { xM: number; depthM: number; short?: true } | null;
  /** A walk you asked for (the camera preset) ends here. */
  heard?(at: { xM: number; depthM: number }): void;
  /** A walk ended: she stands here now (world m). */
  arrived(at: { xM: number; depthM: number }): void;
  /** I-193: she would stand over a window that must stay clear (the one you are using) at this spot. Absent today: the app has no reading of your windows. */
  covers?(spot: LifeSpot): boolean;
  /** I-193: how near "come-near" walks her (I-212: a size on the screen): the default place's, else a chest-up framing for her height; null: not known. */
  nearSize?(): number | null;
  /** I-193: the nearest she walks to by herself, "only the face" (her-position/reach.ts); null: not known. */
  nearestSize?(): number | null;
  /** I-193 numbers: ⟦go 30% 1.2m⟧ as a spot on this screen for her height (metres through screen-terms only); null: cannot be converted. */
  goTarget?(target: GoTarget): { across?: number; size?: number } | null;
  /** I-193: the display has a taskbar (its work area is smaller than the display): her rough-position line may name it. */
  taskbar?(): boolean;
  peekActive(): boolean;
  /** Something the arbiter says ends a peek or a close moment (today only a game: a new action of hers): it backs off. */
  interruptPeek(cause: string): void;
  /** You ended one of her own things directly (a large pull, a click): her next turn hears it once and the journal gets a row. */
  interrupted?(action: ActionKind, by: UserEndCause): void;
  changed(): void;
}
