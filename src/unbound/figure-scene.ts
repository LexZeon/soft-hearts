/**
 * What a scene asks of a figure on the full-screen page (moved out of src/unbound/main.ts unchanged on 2026-11-24, I-209 step 1, so the page
 * file only shrinks and the others on stage use the same steps): her motion clips for a mesh, and her walk, stance and who she turns to.
 */
import type { AnimationClip } from 'three';
import type { VmdDataTransform } from '../foundation/vmd';
import { UNBOUND_BODY_DEFAULTS, type UnboundMotion, type UnboundScene } from '../../shared/unbound/scene';
import { loadClip, type UnboundFigure } from './figure';
import type { FigurePhysicsSync } from './figure-physics';
import { loadPoseClip } from './rest-pose';
import { releaseHeldOnCharacter, type HeldOnHer } from './character-change';

export const keyOfFigure = (s: UnboundScene) => JSON.stringify([s.modelUrl, s.reviewed]);
export const keyOfMotion = (s: UnboundScene) => JSON.stringify(s.motion);

/** Her motion layers as clips for this mesh (`transform`: a VRM's, or the retarget of a model that is not the reviewed Gene). */
export async function clipsFor(target: UnboundFigure, motion: UnboundMotion, transform: VmdDataTransform | undefined): Promise<{ pose: AnimationClip | null; gesture: AnimationClip | null; expression: AnimationClip | null }> {
  const load = (url: string | null) => url ? loadClip(url, target.mesh, transform) : Promise.resolve(null);
  const [pose, gesture, expression] = await Promise.all([loadPoseClip(motion, load), load(motion.gesture), motion.legacy ? Promise.resolve(null) : load(motion.expression)]);
  return { pose, gesture, expression };
}

/** Targets only: how she walks, how she stands, and who she turns to (your eye, on her floor's plane). */
export function applyBody(target: UnboundFigure, s: Pick<UnboundScene, 'body' | 'world'>): void {
  const body = s.body ?? UNBOUND_BODY_DEFAULTS;
  target.setGait({ speedMps: body.walkSpeedMps, stepLengthM: body.stepLengthM });
  target.setStance(body.stance);
  target.faceToward({ x: 0, z: s.world.viewerDistanceM });
}

interface FigureScenePorts {
  placementHeld: boolean;
  /** The model asked for last. */
  figureKey: string;
  /** The model on screen, while another is prepared (absent: the one asked for). */
  shownKey?: string;
  /** The character the figure shown now belongs to ('' or absent: not known); a scene naming another one is a switch of her. */
  characterId?: string;
  motionKey: string;
  loadModel(scene: UnboundScene): void;
  loadMotion(scene: UnboundScene): void;
  physics: Pick<FigurePhysicsSync, 'differs'>;
  syncPhysics(figure: UnboundFigure, scene: UnboundScene): void;
  /**
   * The page's own things held on the character before (the hand on her: C465-B; the press's glass fog and the walk back to the face
   * station: C468-A). A scene that names another character, on the same model file or not, is another her: they end with the one before,
   * whether or not the figure is reloaded (src/unbound/character-change.ts). Absent: nothing of the kind is held (a host on its own).
   */
  held?: HeldOnHer;
}

/**
 * Apply a scene to the already loaded full-screen figure, including the body targets shared with a physics-only update. A scene that names
 * another model asks for that one and leaves the figure as it is: it is still her on screen until the next one is ready (review c632).
 */
export function refreshLoadedFigure(figure: UnboundFigure, scene: UnboundScene, ports: FigureScenePorts): void {
  if (ports.characterId && scene.characterId && ports.characterId !== scene.characterId && ports.held) releaseHeldOnCharacter(ports.held);
  if (keyOfFigure(scene) !== ports.figureKey) { ports.loadModel(scene); return; }
  if (ports.figureKey !== (ports.shownKey ?? ports.figureKey)) return;
  if (!ports.placementHeld && !scene.start) figure.place(scene.world.placement);
  figure.setBreath(scene.breath);
  applyBody(figure, scene);
  if (keyOfMotion(scene) !== ports.motionKey) ports.loadMotion(scene);
  if (ports.physics.differs(scene)) ports.syncPhysics(figure, scene);
}
