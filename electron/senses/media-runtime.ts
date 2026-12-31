import type { Attachment } from "../../shared/foundation/chat";
import type { CameraRefusal, MediaOwner, RuntimePatch, RuntimeState, VoiceRefusal } from "../../shared/foundation/runtime-state";
import { noteWatchOffCause } from "./watch-off-notice";
import { GLANCE_MAX_AGE_MS, GLANCE_MAX_CHARS } from "../../shared/senses/camera-glance";

export type { MediaOwner }; // foundation vocabulary (shared/foundation/runtime-state.ts), re-exported for the senses that read it here
/**
 * What 「姿势识别」 may do now (electron/senses/pose/host.ts). "local": local pose sensing can run; "blocked": the pose component is
 * missing, the switch stays off and the host asks; "share": this platform has no component package.
 * `blocked` says why; without an answer (no pose host) the switch is "unavailable".
 *
 * I-036: the camera is two independent switches, 「发图片」 (`cameraImages`, no download) and
 * 「姿势识别」 (`cameraLocal`); both, either or none. A refused 「姿势识别」 never turns 「发图片」 on instead. The old single switch
 * (`cameraSharing: true` alone: older windows, the internal channel's `camera`) means 「姿势识别」, what the camera meant before;
 * only where there is no pose component at all ("share") it means 「发图片」, as it always did there.
 */
export interface CameraPolicy { mode(): "local" | "share" | "blocked"; blocked?(owner: MediaOwner): CameraRefusal | void }
/**
 * Whether voice input may turn on now (electron/senses/asr/host.ts, local recognizer only): null = yes; otherwise the switch
 * stays off and the window that asked learns why (never a switch that is on but cannot hear).
 */
export interface VoicePolicy { blocked(owner: MediaOwner): VoiceRefusal | null }
export const EMPTY_RUNTIME: RuntimeState = {
  voiceInput: false,
  screenSharing: false,
  cameraSharing: false,
  voiceOwner: null,
  cameraOwner: null,
};
const PATCH_KEYS = ["voiceInput", "screenSharing", "cameraSharing", "cameraImages", "cameraLocal"];

/** 「发图片」 was on and is now off, or its frames now come from another window: frames of the old opening must go (electron/main.ts). */
export function cameraImagesRevoked(previous: RuntimeState, next: RuntimeState): boolean {
  return previous.cameraImages === true && (next.cameraImages !== true || previous.cameraOwner !== next.cameraOwner);
}

/**
 * I-161 A: the small frames a call's Claude process holds must go now (electron/brain/call-glances.ts):
 * the user said "别看" (the camera is held), or the screen, the camera or 「发图片」 went off or moved to another window.
 */
export function callGlancesRevoked(previous: RuntimeState, next: RuntimeState): boolean {
  return (previous.screenSharing && !next.screenSharing) || (previous.cameraSharing && !next.cameraSharing)
    || cameraImagesRevoked(previous, next) || (previous.cameraHeld !== true && next.cameraHeld === true) || (previous.locked !== true && next.locked === true);
}

/** 2026-11-24: screen sharing belongs to the companion window (the media owner id of it); no other window going away ends it. */
const SCREEN_OWNER: MediaOwner = "pet"; // no-pet-ok: the media owner id of the companion window

export class MediaRuntime {
  constructor(private readonly changed?: (state: RuntimeState) => void, private readonly cameraPolicy?: CameraPolicy,
    private readonly voicePolicy?: VoicePolicy, private readonly clock: () => number = Date.now) {}
  state: RuntimeState = { ...EMPTY_RUNTIME };
  revision = 0;
  /**
   * 关掉之后的旧帧: which opening of each source this is. It changes whenever screen sharing turns on or off, and whenever the
   * camera turns on or off or changes owner or mode (and on reset). A frame taken during one opening is never current in another,
   * so turning a source off and on again never brings an old frame back (electron/senses/look-attachments.ts).
   */
  readonly openings = { screen: 0, camera: 0 };
  /** The latest small frame of 「发图片」 (in memory only, never written anywhere). */
  private camera: { dataUrl: string; at: number } | null = null;
  private cameraSeen = false;
  clearCamera(): void { this.camera = null; }
  /** Set by 感知's wiring: this window's page can draw frames. Its stream is what 「发图片」 sends, so a dead one turns nothing on. */
  pageRunning?: (owner: MediaOwner) => boolean;
  update(value: unknown, owner: MediaOwner, resolveVoiceOwner?: (requested: MediaOwner) => MediaOwner): RuntimeState {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("媒体开关格式不正确。");
    const patch = value as RuntimePatch;
    const keys = Object.keys(patch);
    if (
      !keys.length ||
      keys.some(
        (key) =>
          !PATCH_KEYS.includes(key) ||
          typeof patch[key as keyof RuntimePatch] !== "boolean",
      )
    )
      throw new Error("只允许修改媒体开关。");
    const { cameraSharing, cameraImages, cameraLocal, ...rest } = patch;
    const next: RuntimeState = { ...this.state, ...rest };
    // The two camera switches (I-036).
    let images = this.state.cameraImages === true, pose = this.state.cameraLocal === true;
    if (cameraSharing === false) images = pose = false;
    let legacyOn = cameraSharing === true && cameraImages === undefined && cameraLocal === undefined && !this.state.cameraSharing;
    if (cameraImages !== undefined) images = cameraImages;
    if (cameraLocal !== undefined) pose = cameraLocal;
    let refused: CameraRefusal | undefined;
    if (legacyOn && (this.cameraPolicy?.mode() ?? "share") === "share") { images = true; legacyOn = false; }
    else if (legacyOn) pose = true;
    if (pose && this.state.cameraLocal !== true) {
      const mode = this.cameraPolicy?.mode() ?? "share";
      if (mode !== "local") {
        pose = false;
        // The window that asked learns why and shows it (2026-11-03: the companion button looked dead); the broadcast never carries it.
        refused = (mode === "blocked" ? this.cameraPolicy?.blocked?.(owner) : undefined) || "unavailable";
      }
    }
    if (images && this.state.cameraImages !== true && this.pageRunning?.(owner) === false)
      throw new Error("这个窗口的页面没在运行，摄像头没有打开。");
    const turnedOn = (images && this.state.cameraImages !== true) || (pose && this.state.cameraLocal !== true);
    next.cameraSharing = images || pose;
    if (images) next.cameraImages = true; else delete next.cameraImages;
    if (pose) next.cameraLocal = true; else delete next.cameraLocal;
    if (refused && !turnedOn && next.cameraSharing === this.state.cameraSharing
      && keys.every(key => key === "cameraSharing" || key === "cameraImages" || key === "cameraLocal"))
      return { ...this.state, cameraRefused: refused };
    let voiceRefused: VoiceRefusal | undefined;
    if (patch.voiceInput === true && !this.state.voiceInput) {
      const refusal = this.voicePolicy?.blocked(owner) ?? null;
      if (refusal) {
        next.voiceInput = false; voiceRefused = refusal;
        if (keys.length === 1) return { ...this.state, voiceRefused };
      }
    }
    if (patch.voiceInput !== undefined)
      next.voiceOwner = next.voiceInput ? (resolveVoiceOwner?.(owner) ?? owner) : null;
    // The window that turned a camera switch on (or the old single switch, as before) owns the camera: 「发图片」 frames come from
    // its stream. Off is nobody's.
    next.cameraOwner = !next.cameraSharing ? null : turnedOn || cameraSharing === true ? owner : this.state.cameraOwner ?? owner;
    // A "别看" holds only within this opening of 「发图片」 in this window.
    if (!next.cameraImages || next.cameraOwner !== this.state.cameraOwner) delete next.cameraHeld;
    if (!next.cameraImages || next.cameraOwner !== this.state.cameraOwner)
      this.camera = null, this.cameraSeen = false;
    if (next.screenSharing !== this.state.screenSharing) this.openings.screen++;
    if (this.state.screenSharing && !next.screenSharing && !this.dropping) noteWatchOffCause("user");
    if (next.cameraSharing !== this.state.cameraSharing || next.cameraOwner !== this.state.cameraOwner
      || next.cameraLocal !== this.state.cameraLocal || next.cameraImages !== this.state.cameraImages) this.openings.camera++;
    this.state = next;
    this.revision++;
    this.changed?.({ ...next });
    return { ...this.state, ...(refused ? { cameraRefused: refused } : {}), ...(voiceRefused ? { voiceRefused } : {}) };
  }
  /**
   * I-036: the user said not to look (true) or asked her to look again (false) while 「发图片」 is on. Held, no small frame is
   * kept or accepted and the owner window stops drawing them (it reads `cameraHeld`). Not a new opening: the switches stay as
   * the user set them. True when the state changed (the caller broadcasts it).
   */
  holdCamera(held: boolean): boolean {
    if (this.state.cameraImages !== true || (this.state.cameraHeld === true) === held) return false;
    const next: RuntimeState = { ...this.state };
    if (held) { next.cameraHeld = true; this.camera = null; } else delete next.cameraHeld;
    this.state = next;
    this.changed?.({ ...next });
    return true;
  }
  /**
   * The user locked the screen (true) or unlocked it (false): electron/senses/locked-screen.ts. No switch moves and a "别看" stays; while it is
   * locked no window may open or keep a camera, no frame is taken or kept, and one from before is of another opening. True when it changed.
   */
  holdForLock(locked: boolean): boolean {
    if ((this.state.locked === true) === locked) return false;
    const next: RuntimeState = { ...this.state };
    if (locked) next.locked = true; else delete next.locked;
    this.camera = null; this.cameraSeen = false;
    this.openings.camera++;
    this.state = next;
    this.changed?.({ ...next });
    return true;
  }
  reset(): RuntimeState {
    noteWatchOffCause("reset");
    this.state = { ...EMPTY_RUNTIME, ...(this.state.locked ? { locked: true } : {}) }; // the screen is still locked
    this.camera = null; this.cameraSeen = false;
    this.openings.screen++;
    this.openings.camera++;
    this.revision++;
    this.changed?.({ ...this.state });
    return { ...this.state };
  }
  private dropping = false;
  dropOwner(owner: MediaOwner): RuntimeState {
    const patch: RuntimePatch = {};
    // 2026-11-24: screen sharing is the companion window's. Another window going away (the settings window closed
    // or reloaded, Unbound's input box made or closed) used to switch it off here, and the dialogue's watch with it.
    if (this.state.screenSharing && owner === SCREEN_OWNER) { patch.screenSharing = false; noteWatchOffCause("window-gone"); }
    if (this.state.voiceOwner === owner) patch.voiceInput = false;
    if (this.state.cameraOwner === owner) patch.cameraSharing = false;
    if (!Object.keys(patch).length) return { ...this.state };
    this.dropping = true;
    try { return this.update(patch, owner); } finally { this.dropping = false; }
  }
  /** 「发图片」 is on: its owner window holds the camera stream and may hand frames to the host (never for 「姿势识别」 alone, nor behind a screen the user locked). */
  sharesCameraFrames(): boolean { return this.state.cameraSharing && this.state.cameraImages === true && this.state.locked !== true; }
  /**
   * The owner window's latest small frame (I-036): only while 「发图片」 is on and not held, a JPEG of at most GLANCE_MAX_CHARS.
   * null: that window moved to another camera: the old one's frames are of another opening, gone here and from a warm process.
   */
  publishCamera(owner: MediaOwner, value: unknown): void {
    if (!this.sharesCameraFrames() || this.state.cameraOwner !== owner)
      throw new Error("此窗口未开启摄像头共享。");
    if (value === null) { this.camera = null; this.cameraSeen = false; this.openings.camera++; return; }
    if (this.state.cameraHeld) throw new Error("你说了先别看，摄像头画面暂不发送。");
    if (
      typeof value !== "string" ||
      value.length > GLANCE_MAX_CHARS ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value)
    )
      throw new Error("摄像头画面格式不正确或过大。");
    this.camera = { dataUrl: value, at: this.clock() };
    this.cameraSeen = true;
  }
  /** 「发图片」 is on and its window has not sent a first frame yet, so the camera is not known to be open (the panel says 正在打开). */
  cameraOpening(): boolean { return this.sharesCameraFrames() && !this.state.cameraHeld && !this.cameraSeen; }
  /** The kept small frame, if it is fresh (GLANCE_MAX_AGE_MS) and 「发图片」 is on and not held; nothing is captured here. */
  cameraAttachment(now = this.clock()): Attachment | null {
    return this.sharesCameraFrames() && !this.state.cameraHeld &&
      this.camera &&
      now - this.camera.at >= 0 && now - this.camera.at < GLANCE_MAX_AGE_MS
      ? { source: "camera", dataUrl: this.camera.dataUrl }
      : null;
  }
  allowsMedia(
    owner: MediaOwner,
    type: "audio" | "video",
    manualCamera = false,
  ): boolean {
    return type === "audio"
      ? this.state.voiceInput && this.state.voiceOwner === owner
      : (this.sharesCameraFrames() && this.state.cameraOwner === owner) ||
          (owner === "controls" && manualCamera && this.state.locked !== true);
  }
}
