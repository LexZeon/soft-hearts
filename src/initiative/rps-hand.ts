/**
 * G1 猜拳: which of her hands the game shows, as a state the stage keeps and the overlay reads every time it draws (2026-12-14, DeepSeek
 * C-560 一.1–一.3; docs/claude/2026-12-14-codex-c520-t820.md). It used to be a yes/no the overlay kept from the last view the host sent, so
 * a game begun before her body was loaded, or a model swapped mid-game, left the reveal showing neither her hand nor what she played (or
 * both). Now the stage answers from the body shown and the game's own rig, which is rebuilt whenever the body changes.
 */
import { Vector3, type Camera } from 'three';

/**
 * 'right' / 'left': that hand rises for the game on the body shown. 'none': no hand of this body can (her arms stay down; at the reveal
 * the buttons show what she played). 'later': not known yet (no body loaded, or the body shown is not the one posed here): neither a hand
 * nor the no-hand line.
 */
export type RpsHandShown = 'right' | 'left' | 'none' | 'later';

/** Her raised hand (wrist) and elbow on a window (CSS px), for the buttons to sit below the arm (RpsOverlay.place). */
export interface RaisedHandOnScreen { x: number; y: number; elbowX: number; elbowY: number }

const at = new Vector3();
/**
 * The raised arm the game's own rig reports (RpsPerformance.raisedArm, world space; null while the arm is mostly down) through `camera` on a
 * window of `width` × `height`; undefined when there is none or it is behind the camera. Both windows (the companion's face anchor, full
 * screen's out-games.ts) use this, so the buttons follow the hand the game actually raised, whichever side and whatever its bones are named.
 */
export function raisedHandOnScreen(arm: { elbow: Vector3; wrist: Vector3 } | null, camera: Camera, width: number, height: number): RaisedHandOnScreen | undefined {
  if (!arm) return undefined;
  const project = (p: Vector3) => {
    at.copy(p).project(camera);
    return [at.x, at.y].every(Number.isFinite) && at.z <= 1 ? { x: (at.x + 1) / 2 * width, y: (1 - at.y) / 2 * height } : null;
  };
  const wrist = project(arm.wrist), elbow = project(arm.elbow);
  return wrist && elbow ? { x: wrist.x, y: wrist.y, elbowX: elbow.x, elbowY: elbow.y } : undefined;
}
