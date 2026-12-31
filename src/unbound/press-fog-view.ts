/**
 * The press's glass fog on the full-screen window (docs/claude/2026-12-05-deform-press-v2.md): a soft white breath over her nose and mouth
 * while a kiss presses her face to the screen. Drawn by the window as one small element over the canvas, not by the soft layer (it is on the
 * glass, not on her), so it is the same on every model.
 *  - It takes no mouse (pointer-events: none) and is no part of what the hit test reads (her capsules, silhouette.ts): a press on it is a press
 *    on her wherever she is under it, and outside the fog clicks go through to the desktop exactly as before.
 *  - Where it is comes from the press tool (`FigureSoft.pressFog`: the contact centre a little below the nose's tip, world units); this file only
 *    projects it with the window's camera and sizes it by her head's width on screen. How thick and how long is press-fog.ts.
 *  - Wiped at once by `clear()` (another model, hidden, nothing drawn) and by anything the numbers wipe (the press or the layer off, a hard cut).
 */
import { Vector3, type Camera } from 'three';
import { PRESS_FOG, PressFog, type FogDraw, type FogInput, type FogSpot } from '../stage'; // the stage's door

type World = { epoch: number; spot: { at: readonly number[]; width: number; share: number } | null };

/** The fog's picture: a soft white-blue breath with two thinner clouds in it, so it is not a disc. Fades to nothing at the edge. */
const LOOK = [
  'radial-gradient(closest-side, rgba(255,255,255,0.98) 0%, rgba(250,252,255,0.8) 38%, rgba(226,236,250,0.4) 70%, rgba(226,236,250,0) 100%)',
  'radial-gradient(circle at 28% 38%, rgba(255,255,255,0.4) 0, rgba(255,255,255,0) 46%)',
  'radial-gradient(circle at 70% 64%, rgba(255,255,255,0.34) 0, rgba(255,255,255,0) 52%)',
].join(', ');

/**
 * Her fog's place on the window (px) from where the press says it forms (world), the camera and the window's size: its middle (below the nose's
 * tip) and half widths in her head's width on screen. Null when it is behind the camera or off the window by more than its own size.
 */
export function fogSpotOnWindow(world: World['spot'], camera: Camera, width: number, height: number): FogSpot | null {
  if (!world || !(world.width > 0)) return null;
  camera.updateMatrixWorld();
  const centre = new Vector3(world.at[0], world.at[1], world.at[2]), side = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize().multiplyScalar(world.width).add(centre);
  const view = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  if (!(new Vector3().setFromMatrixColumn(camera.matrixWorld, 2).dot(view.clone().sub(centre)) > 1e-3)) return null; // behind the camera
  const a = centre.clone().project(camera), b = side.project(camera);
  const x = (a.x + 1) / 2 * width, y = (1 - a.y) / 2 * height, head = Math.hypot((b.x - a.x) / 2 * width, (b.y - a.y) / 2 * height);
  if (!(head > 1) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const rx = PRESS_FOG.rx * head, ry = PRESS_FOG.ry * head;
  if (x < -rx || x > width + rx || y < -ry || y > height + ry) return null;
  return { x, y, rx, ry, share: world.share };
}

export class PressFogView {
  private readonly node: HTMLDivElement;
  private readonly fog: PressFog;
  private drawn = '';
  constructor(parent: HTMLElement, random?: () => number) {
    this.fog = new PressFog(random);
    this.node = parent.ownerDocument.createElement('div');
    this.node.className = 'unbound-press-fog';
    this.node.hidden = true;
    this.node.style.pointerEvents = 'none';
    this.node.style.position = 'absolute';
    this.node.style.left = '0px'; this.node.style.top = '0px';
    this.node.style.background = LOOK;
    this.node.style.borderRadius = '50%';
    // Placed in px from the parent's corner: the parent must be a positioned box (the small window's stage may not be styled as one).
    try { if (typeof getComputedStyle === 'function' && getComputedStyle(parent).position === 'static') parent.style.position = 'relative'; } catch { /* a parent without styles (a test) */ }
    parent.append(this.node);
  }
  /** Any of it on the glass now (the frame-rate governor may keep the full rate while it clears). */
  get shown(): boolean { return this.fog.showing; }
  /** The element, for tests and the look script. */
  get element(): HTMLElement { return this.node; }
  /** Gone at once. */
  clear(): void { this.fog.clear(); this.paint(null); }
  /** The window it is on goes away: the element too. */
  dispose(): void { this.clear(); this.node.remove(); }

  /**
   * One frame. `read`: the figure's `softPressFog()` (null: the press or the layer is off, or there is no figure: wipe it); `interrupted`: the kiss
   * was cancelled (it clears quickly). `visible`: the window is shown at all.
   */
  frame(dt: number, read: World | null, camera: Camera, width: number, height: number, interrupted = false, visible = true): FogDraw | null {
    if (!visible) { this.clear(); return null; }
    const input: FogInput = read ? { on: true, epoch: read.epoch, spot: fogSpotOnWindow(read.spot, camera, width, height), interrupted } : { on: false, epoch: 0, spot: null };
    const draw = this.fog.frame(dt, input);
    this.paint(draw);
    return draw;
  }

  private paint(draw: FogDraw | null): void {
    if (!draw) { if (!this.node.hidden) { this.node.hidden = true; this.node.style.opacity = '0'; this.drawn = ''; } return; }
    const key = `${draw.x.toFixed(1)}|${draw.y.toFixed(1)}|${draw.rx.toFixed(1)}|${draw.ry.toFixed(1)}|${draw.alpha.toFixed(3)}`;
    if (key === this.drawn && !this.node.hidden) return;
    this.drawn = key;
    const s = this.node.style;
    s.width = `${(draw.rx * 2).toFixed(1)}px`; s.height = `${(draw.ry * 2).toFixed(1)}px`;
    s.transform = `translate(${(draw.x - draw.rx).toFixed(1)}px, ${(draw.y - draw.ry).toFixed(1)}px)`;
    s.opacity = draw.alpha.toFixed(3);
    this.node.hidden = false;
  }
}
