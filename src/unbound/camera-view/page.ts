/**
 * I-271: the page's two cameras in one place (README.md in shared/unbound/camera-view/). Switched off, `view` IS `lens` and nothing here runs:
 * the page draws exactly as before. Switched on, `lens` stays her world's own camera and `view` is what is drawn (rig.ts), with the user's
 * hands (edit.ts) and what the host keeps.
 */
import { CAMERA_VIEW_KNOBS, NEUTRAL_SETUP, cameraViewOn, isCameraPreset, parseCameraSetup, type CameraTell, type CameraSetup } from '../../../shared/unbound/camera-view';
import type { Frustum } from '../../../shared/unbound/world';
import type { UnboundWorld } from '../../../shared/unbound/scene';
import type { UnboundCameraApi } from '../../../electron/unbound/camera-view/preload-api';
import { WorldCamera, aheadOf, nearPlaneFor } from '../camera';
import { UNITS_PER_M } from '../figure';
import { lensView, type LensView } from '../motion/lens-align';
import { CameraEditor } from './edit';
import { CameraRig, type RigFigure } from './rig';

interface Point { x: number; y: number; z: number }
interface Capsule { ax: number; ay: number; bx: number; by: number; r: number }
export interface PageCameraPorts {
  silhouette(): readonly Capsule[];
  /** Editing began (what the hands held on her lets go) or ended. */
  editing(on: boolean): void;
  /** Nobody else is on stage now. */
  alone?(): boolean;
  /** A moment of hers holds her now (a peek, a forehead, a kiss): a preset waits until it is over. */
  held?(): boolean;
  clock?(): number;
}

export class PageCamera {
  /** Her world's camera: the viewer's eye, framed on her body. */
  readonly lens = new WorldCamera();
  /** What is drawn, hit-tested and projected with. */
  readonly view: WorldCamera;
  readonly rig: CameraRig | null;
  readonly editor: CameraEditor | null;
  private lensFrustum: Frustum | null = null;
  private visible = false;
  private readonly save: (setup: CameraSetup, nearer: boolean) => void;

  constructor(root: HTMLElement, private readonly api: Partial<UnboundCameraApi> | null, ports: PageCameraPorts, on = cameraViewOn()) {
    this.view = on ? new WorldCamera() : this.lens;
    const save = this.save = (setup: CameraSetup, nearer: boolean) => { void this.api?.cameraView?.({ type: 'set', setup, nearer })?.catch(() => {}); };
    this.rig = on ? new CameraRig(this.lens, this.view, CAMERA_VIEW_KNOBS, () => ports.alone?.() ?? true) : null;
    this.editor = this.rig ? new CameraEditor(root, { rig: this.rig, silhouette: () => ports.silhouette(), window: () => ({ width: innerWidth, height: innerHeight }),
      save, changed: value => ports.editing(value), held: () => ports.held?.() ?? false, clock: ports.clock ?? (() => performance.now()) }) : null;
  }

  /** The page starts: what is kept, before she is seen; then what the host says. */
  async start(): Promise<void> {
    const { rig, api } = this;
    if (!rig || !api?.cameraView) return;
    api.onCameraView?.(tell => this.hear(tell));
    try { const said = await api.cameraView({ type: 'get' }), kept = parseCameraSetup(said); if (kept) rig.start(kept, said?.fit === true); } catch { /* nothing kept: her own framing */ }
  }
  hear(tell: CameraTell | null | undefined): void {
    if (!this.rig || !this.editor || !tell) return;
    if (tell.type === 'setup') { const setup = parseCameraSetup(tell.setup); if (setup) this.rig.adopt(setup); }
    else if (tell.what === 'edit') this.editor.open();
    else if (tell.what === 'reset' || isCameraPreset(tell.what)) this.editor.pick(tell.what);
  }

  /** The lens was framed (a scene, the near plane): the frustum to draw with. */
  through(frustum: Frustum): Frustum { this.lensFrustum = frustum; return this.rig ? this.rig.look(frustum) : frustum; }
  /** Every frame, after the lens followed her body (`moved`: its new frustum, null when it stands). Null: nothing changed. */
  frame(dt: number, moved: Frustum | null, world: UnboundWorld | null, figure: RigFigure | null, faceM: number | null, visible: boolean): Frustum | null {
    if (moved) this.lensFrustum = moved;
    if (!this.rig || !this.lensFrustum) return moved;
    this.visible = visible;
    const drawn = this.rig.frame(dt, this.lensFrustum, world, figure, faceM);
    if (visible && this.rig.rekept) { this.rig.rekept = false; this.save(this.rig.kept, false); }
    return drawn;
  }
  /** After her silhouette is on the window. */
  after(): void { this.editor?.frame(this.visible); }

  /** Where the director, her walks and the close moments reckon: always the lens; `eye`: where she looks when the camera is turned round her. */
  world(frustum: Frustum): LensView {
    const at = (camera: WorldCamera) => ({ x: camera.position.x / UNITS_PER_M, y: camera.position.y / UNITS_PER_M, z: camera.position.z / UNITS_PER_M });
    const lens = lensView(at(this.lens), this.lensFrustum ?? frustum);
    return this.rig && !this.rig.neutral ? { ...lens, eye: at(this.view) } : lens;
  }
  near(ends: readonly Point[], radii: readonly number[]): number {
    return this.rig && !this.rig.neutral ? nearPlaneFor(ends.map(end => ({ z: -aheadOf(this.view, end) })), radii, 0) : nearPlaneFor(ends, radii, this.lens.position.z);
  }
  /** Another screen, unseen: there at once. */
  changeFloor(): void { this.editor?.letGo(); this.rig?.cut(); }
  get busy(): boolean { return !!this.rig && (this.rig.moving || this.editor!.active); }
  get editing(): boolean { return this.editor?.active ?? false; }
  distance(x: number, y: number): number { return this.editor?.distance(x, y) ?? Infinity; }
  pointer(event: MouseEvent): boolean { return this.editor?.pointer(event) ?? false; }
  wheel(event: WheelEvent): boolean { return this.editor?.wheel(event.clientX, event.clientY, event.deltaY, event.deltaMode, event.shiftKey) ?? false; }
  letGo(): void { this.editor?.letGo(); }
  /** What it is set to (the preview probe reads it). */
  get setup(): CameraSetup { return this.rig?.target ?? { ...NEUTRAL_SETUP }; }
}
