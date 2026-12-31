import { EventClock, moveSamples } from '../../shared/foundation/event-time';
import { CHEEK_PINCH_INPUT, CheekPinchTracker, hitCheek, type CheekRegion, type CheekPinchFeedback } from './CheekPinch';
import { HAIR_SHIELD, hairRegion, type HairHold } from './hair-hold';
import { isSnackImage } from './snack-image';
import { withPinchStrength } from './pinch-report';
import { PinchStepper } from './pinch-steps';
/** rua-hover remains a compatibility literal only; valid scalp hits enter rua immediately. */
export type PetInteractionPhase = "idle" | "rua-hover" | "rua" | "cheek-hover" | "cheek" | "feeding-wait" | "feeding-ready" | "feeding-accepted";
export interface PetHeadRegion {
  /** All coordinates are CSS pixels relative to the interaction surface. */
  x: number;
  y: number;
  radius: number;
  /** Projected horizontal/vertical half axes; all four numbers form one ellipse. */
  axisXX?: number;
  axisXY?: number;
  axisYX?: number;
  axisYY?: number;
  /** Physical input scale, independent of the projected hit-shape dimensions. */
  referenceWidth?: number;
  mouthX?: number;
  mouthY?: number;
  mouthRadius?: number;
  cheeks?: CheekRegion[];
}
export interface PetInteractionState { phase: PetInteractionPhase; sessionId: string | null; /** A held cheek gone on in another context: the press it began as (CheekPinch.ts renew). */ press?: string; /** The pinch is on her hair (hair-hold.ts). */ part?: 'hair' }
export interface PetInteractionFeedback {
  contact: boolean;
  /** Local contact attention only; it never supplies measured movement or a reward. */
  hover?: number;
  feeding: boolean;
  prepared: boolean;
  /** Feeding only, display-only: snack proximity to the mouth (0..1); acceptance still uses the mouth radius. */
  near?: number;
  /** Feeding only: the snack was accepted at the mouth (the bite), until the accepted phase ends. */
  accepted?: boolean;
  /** Feeding only: this snack's interaction session (the host's #32 pick for it carries the same id; its sounds use only that pick). */
  sessionId?: string;
  /** Position and velocity are normalized to the frozen reference head width. */
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  speed: number;
  pinch?: CheekPinchFeedback;
}
export type PetInteractionEvent =
  | { type: "rua"; id: string; sessionId: string; activeMs: number }
  | { type: "cheek"; id: string; sessionId: string; activeMs: number; /** How far the held cheek was pulled in this pinch (0–1; absent: no soft pinch). Read once at the release. */ strength?: number; part?: 'hair' }
  /** I-256: while held, the pull's strength crossed a step (1 from 0.4, 2 from 0.7), once each per pinch (pinch-steps.ts). */
  | { type: "cheek-step"; id: string; sessionId: string; step: 1 | 2 }
  | { type: "food"; id: string; sessionId: string };
export interface PetInteractionConfig {
  qualityWindowMs: number;
  minSpeed: number;
  maxSpeed: number;
  minSweep: number;
  prepareMs: number;
  acceptedMs: number;
}
import { DEFAULT_PET_INTERACTION_CONFIG, PetInteractionTracker, emptyFeedback } from './interaction-tracker'; // no-pet-ok: the existing input names
export { DEFAULT_PET_INTERACTION_CONFIG, PetInteractionTracker, validatePetInteractionConfig } from './interaction-tracker'; // no-pet-ok: the existing input names

export { isSnackImage } from './snack-image';
/** A late report of a pinch is given this much over what the host asks (two messages do not cross to it equally fast). */
const HOST_SLACK_MS = 50;
export type { HairHold } from './hair-hold';

export interface PetInteractionOptions {
  /** Full-screen only: keep this press out of the separate mouse click and body-pull path. */
  claimCoveredCheek?: boolean;
  hairStart?(x: number, y: number): HairHold | null;
  getHeadRegion(): PetHeadRegion | null;
  canInteract?(): boolean;
  /** Optional surface-local test after cheek hit, before capture. Never probed during a drag. */
  blocksCheekStart?(x: number, y: number): boolean;
  /** Client coordinates occupied by UI, including temporarily visibility-hidden controls. */
  blocksPoint?(clientX: number, clientY: number): boolean;
  /** A picture dragged over this point may be a snack (default: anywhere on the surface). Full-screen Unbound: only over her body (src/unbound/her/drop-zone.ts); elsewhere the drag is refused and a stray drop does nothing. */
  acceptsDrop?(clientX: number, clientY: number): boolean;
  onState(state: PetInteractionState): void;
  onFeedback(feedback: PetInteractionFeedback): void;
  onEvent(event: PetInteractionEvent): void | Promise<void>;
  /**
   * I-019: the one dropped file, only once the bite was accepted at her mouth (after its "food" event), with the bite's
   * interaction session. The owner decides whether the picture goes anywhere (src/initiative/feed-snack.ts); a refused drop never calls it.
   */
  onSnack?(file: File, sessionId: string): void;
  onError?(message: string): void;
  onCancel?(reason: string): void;
  config?: Partial<PetInteractionConfig>;
  /** I-136 step 5a 拉她: a press on her that is not her cheek (pet-pull.ts). */
  pull?: PetPullOptions;
  /** I-256: how far the held cheek went in the pinch that ends now (0–1 by the hand's drag); null or absent: none. Read at the release (rides on the pinch's one report) and, while held, as steps (pinch-steps.ts). */
  pinchStrength?(): number | null;
}

/** DOM adapter reads only pointer samples and file metadata; it never reads or uploads a file (an accepted snack goes to `onSnack`). */
export class PetInteraction {
  private readonly tracker: PetInteractionTracker;
  private readonly cheek: CheekPinchTracker;
  /** How far the pinch went: a lock of hair knows its own, a cheek asks the stage. */
  private readonly strength = (): number | null => (this.hair ? this.hair.strength?.() : this.options.pinchStrength?.()) ?? null;
  private readonly stepper = new PinchStepper(this.strength);
  private hair: HairHold | null = null;
  get shielding(): boolean { return this.hair === HAIR_SHIELD; }
  get hairHeld(): boolean { return this.hair !== null; }
  private pinchPointer: number | null = null;
  /** When things happened, by the events' own stamps: a busy page hears of them later (docs/claude/2026-12-25-more-pull.md). */
  private readonly times = new EventClock(() => this.now());
  /** The press in hand: when it happened, and when this page heard of it. */
  private pressedAt = 0;
  private heardAt = 0;
  /** A release still to be reported (see letGo). */
  private owed: { run(most: number): void; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly pull: PetPull | null;
  private readonly owner: Document;
  private readonly view: Window;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly cursor: PetInteractionCursor;
  private pointerPosition: { x: number; y: number } | null = null;
  private visible = true;
  private disposed = false;
  constructor(private readonly surface: HTMLElement, private readonly options: PetInteractionOptions) {
    this.owner = surface.ownerDocument;
    this.view = this.owner.defaultView!;
    this.cursor = new PetInteractionCursor(surface);
    const identity = `pet-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    this.tracker = new PetInteractionTracker({
      onState: state => { if (state.phase !== 'rua' && state.phase !== 'rua-hover') this.cursor.hide(); options.onState(state); },
      onFeedback: feedback => {
        // The hand signals a valid hit immediately. Measured activity remains
        // independent and is never inferred from cursor paint or contact entry.
        if ((feedback.contact || this.tracker.state.phase === 'rua-hover') && !feedback.feeding && this.pointerPosition && this.allowed()) this.cursor.show(this.pointerPosition.x, this.pointerPosition.y);
        else this.cursor.hide();
        options.onFeedback(feedback);
      },
      onEvent: event => { try { void Promise.resolve(options.onEvent(event)).catch(error => options.onError?.(String(error))); } catch (error) { options.onError?.(String(error)); } },
    }, options.config, identity);
    this.cheek = new CheekPinchTracker({
      onState: state => options.onState(state),
      onFeedback: pinch => {
        if ((pinch.hover || pinch.pinching) && this.pointerPosition && this.allowed()) this.cursor.show(this.pointerPosition.x, this.pointerPosition.y, pinch.pinching ? '🤏' : '👉');
        else this.cursor.hide();
        options.onFeedback({ ...emptyFeedback(), contact: pinch.pinching, hover: pinch.hover ? 1 : 0, x: pinch.x, y: pinch.y, pinch: pinch.pinching ? { ...pinch, spot: this.cheek.spot } : pinch });
      },
      onEvent: event => { try { void Promise.resolve(options.onEvent(withPinchStrength(event, this.strength))).catch(error => options.onError?.(String(error))); } catch (error) { options.onError?.(String(error)); } },
    }, `${identity}-cheek`);
    this.pull = options.pull ? new PetPull(surface, options.pull, () => this.now()) : null;
    surface.addEventListener("pointermove", this.pointer);
    surface.addEventListener("pointerdown", this.press);
    surface.addEventListener("pointerup", this.release);
    surface.addEventListener("lostpointercapture", this.lostCapture);
    surface.addEventListener("pointerleave", this.leave);
    surface.addEventListener("pointercancel", this.cancel);
    surface.addEventListener("dragenter", this.drag);
    surface.addEventListener("dragover", this.drag);
    surface.addEventListener("dragleave", this.dragLeave);
    surface.addEventListener("drop", this.drop);
    this.owner.addEventListener("keydown", this.key);
    this.owner.addEventListener("focusin", this.focus);
    this.owner.addEventListener("visibilitychange", this.visibility);
    this.view.addEventListener("blur", this.cancel);
    this.view.addEventListener("resize", this.cancel);
    this.timer = setInterval(() => {
      if (!this.allowed()) { this.cursor.hide(); if (this.state.phase !== "idle" || this.pull?.active || this.hair) this.cancelContext("disabled"); return; }
      if (this.owed) return;
      if (this.hair) {
        const at = this.pointerPosition;
        if (!at || !this.hasHairCapture() || this.hair.held?.() === false || !this.options.getHeadRegion() || this.options.blocksPoint?.(at.x, at.y)) this.cancelContext('geometry');
        else this.tellStep();
        return;
      }
      if (this.pull?.active) { this.pull.tick(); return; }
      if (this.cheek.state.phase !== 'idle') {
        const position = this.pointerPosition;
        if (!position || this.options.blocksPoint?.(position.x, position.y) || !this.options.getHeadRegion()) this.cancelContext('geometry');
        else if (this.pinchPointer === null) { const point = this.point({ clientX: position.x, clientY: position.y } as MouseEvent); this.cheek.hover(point.x, point.y, this.options.getHeadRegion()?.cheeks ?? []); }
        this.tellStep();
        return;
      }
      if (this.pointerPosition && this.tracker.state.phase === 'rua') {
        const position = this.pointerPosition;
        if (!this.blocked({ clientX: position.x, clientY: position.y } as MouseEvent)) {
          const rect = this.surface.getBoundingClientRect();
          this.tracker.pollPointer(position.x - rect.left, position.y - rect.top, this.now(), this.options.getHeadRegion());
        }
      }
      this.tracker.flush(this.now());
    }, 100);
  }
  /** I-256: a step of the pull's strength crossed while held (once each a hold, however many contexts it went through), for her face. */
  private tellStep(): void {
    const held = this.cheek.state;
    const step = held.phase === 'cheek' && held.sessionId ? this.stepper.tick(this.now(), held.press ?? held.sessionId) : null;
    if (step) try { void Promise.resolve(this.options.onEvent({ type: 'cheek-step', id: `${held.sessionId}-step-${step}`, sessionId: held.sessionId!, step })).catch(error => this.options.onError?.(String(error))); } catch (error) { this.options.onError?.(String(error)); }
  }
  get state(): PetInteractionState { return this.cheek.state.phase !== 'idle' ? this.cheek.state : this.tracker.state; }
  setHostVisible(visible: boolean): void { this.visible = visible; if (!visible) this.reset(); }
  configure(config: Partial<PetInteractionConfig>): void { this.tracker.configure(config); this.reset(); }
  reset(_reason?: string): void { if (this.owed) clearTimeout(this.owed.timer); this.owed = null; this.pointerPosition = null; this.pull?.cancel(); if (this.hair) this.endHair(); else this.releaseCapture(); this.cheek.cancel(); this.cursor.hide(); this.tracker.cancel(); }
  /** The context moved and it is still her: what the hand does now goes on, a pat, a pinch (her hair's too) or a snack as a new session (a pull has none). False: nothing in progress. */
  renew(): boolean {
    if (!this.allowed()) return false;
    this.settle(0); // what an owed report measured belongs to the context that is gone
    const now = this.now();
    this.times.seen(now); this.heardAt = now; // events still queued from before now must not be older than the gesture taken over
    const pinch = this.cheek.renew(now), touch = this.tracker.renew(now);
    return pinch || touch || !!this.hair || this.pull?.active === true;
  }
  private now(): number { return this.view.performance.now(); }
  private allowed(): boolean {
    return !this.disposed && this.visible && !this.owner.hidden && this.options.canInteract?.() !== false;
  }
  private point(event: MouseEvent): { x: number; y: number } {
    const rect = this.surface.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  private blocked(event: MouseEvent): boolean {
    if (!this.options.blocksPoint?.(event.clientX, event.clientY)) return false;
    if (this.hair || this.cheek.state.phase !== 'idle') { this.cancelContext('ui'); return true; }
    this.pointerPosition = null; this.cursor.hide();
    // A UI exit preserves measured rua tail, but an unaccepted food drag is canceled.
    if (this.tracker.state.phase === "rua") this.tracker.leave(this.now());
    else this.tracker.cancel();
    return true;
  }
  private readonly pointer = (event: PointerEvent) => { for (const sample of moveSamples(event)) this.moved(sample, this.times.at(sample)); };
  private moved(event: PointerEvent, at: number): void {
    if (this.owed) return;
    if (this.pull?.owns(event.pointerId)) {
      if (!this.allowed()) this.cancelContext('disabled');
      else if (!(event.buttons & 1)) this.cancelContext('lost-button');
      else this.pull.move(this.point(event), at);
      return;
    }
    if ((this.pinchPointer !== null && event.pointerId !== this.pinchPointer) || this.pull?.active) return;
    this.pointerPosition = { x: event.clientX, y: event.clientY };
    if (this.blocked(event)) return;
    const point = this.point(event);
    if (this.pinchPointer !== null) {
      if (!this.allowed()) { this.cancelContext('disabled'); return; }
      if (this.hair) {
        if (event.buttons !== 1 || !this.hasHairCapture() || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
          this.cancelContext('lost-button'); return;
        }
        this.hair.move(point.x, point.y);
        this.cheek.move(point.x, point.y, at, event.buttons);
        return;
      }
      this.cheek.move(point.x, point.y, at, event.buttons);
      if (this.cheek.state.phase !== 'cheek') this.cancelContext('lost-button');
      return;
    }
    const eligible = this.allowed() && event.buttons === 0 && (!event.pointerType || event.pointerType === "mouse") && event.isPrimary !== false;
    const region = this.options.getHeadRegion();
    if (eligible && !this.tracker.state.phase.startsWith('feeding') && hitCheek(point.x, point.y, region?.cheeks ?? [])) {
      this.tracker.cancel(); this.cheek.hover(point.x, point.y, region?.cheeks ?? []); return;
    }
    this.cheek.cancel();
    this.tracker.pointer(point.x, point.y, at, region, eligible, this.now());
  }
  private readonly press = (event: PointerEvent) => {
    this.settle();
    if (this.pinchPointer !== null || this.pull?.active) return;
    if (!this.allowed() || this.blocked(event) || event.button !== 0 || !(event.buttons & 1) || (event.pointerType && event.pointerType !== 'mouse') || event.isPrimary === false || this.tracker.state.phase.startsWith('feeding')) { this.cancelContext('press'); return; }
    const point = this.point(event), regions = this.options.getHeadRegion()?.cheeks ?? [];
    const at = this.pressedAt = this.times.at(event); this.heardAt = this.now();
    if (this.options.hairStart && (event.buttons !== 1 || !Number.isFinite(point.x) || !Number.isFinite(point.y))) { this.cancelContext('press'); return; }
    let hair = this.options.hairStart?.(point.x, point.y);
    const cheek = !hair && hitCheek(point.x, point.y, regions);
    if (cheek) {
      let covered = false;
      try { covered = this.options.blocksCheekStart?.(point.x, point.y) === true; }
      catch { /* a check that fails lets the press through, as before */ }
      if (covered) {
        // Only this overlap gives up its joystick start. A head press outside the cheek remains a pull.
        if (!this.options.claimCoveredCheek) { this.cancelContext('press'); return; }
        hair = HAIR_SHIELD;
      }
    }
    if (hair) {
      event.preventDefault(); // even a failed capture must not create a compatibility mousedown
      try {
        this.surface.setPointerCapture(event.pointerId);
        if (!this.surface.hasPointerCapture(event.pointerId)) throw new Error('Pointer capture unavailable');
      } catch { hair.cancel(); this.cancelContext('capture'); return; }
      this.pinchPointer = event.pointerId;
      this.hair = hair;
      this.pointerPosition = { x: event.clientX, y: event.clientY };
      this.tracker.cancel(); this.cheek.cancel(); this.cursor.hide();
      // Hair really held (no shield): the pinching hand shows, and from here on it is a pinch to her like the one on her cheek.
      if (hair !== HAIR_SHIELD && !this.cheek.press(point.x, point.y, at, hairRegion(point, this.options.getHeadRegion()))) this.cursor.show(event.clientX, event.clientY, '🤏');
      return;
    }
    if (!cheek) {
      // I-136 5a: elsewhere on her, a press may become a pull (the pointer is then the pull's, captured like the pinch's).
      if (this.pull?.press(event.pointerId, point, at)) { this.tracker.cancel(); this.cheek.cancel(); this.cursor.hide(); event.preventDefault(); }
      else this.cancelContext('press');
      return;
    }
    this.pointerPosition = { x: event.clientX, y: event.clientY };
    // A failed native capture cannot create a held interaction or a host session.
    try { this.surface.setPointerCapture(event.pointerId); if (!this.surface.hasPointerCapture(event.pointerId)) throw new Error('Pointer capture unavailable'); } catch { this.cancelContext('capture'); return; }
    this.tracker.cancel(); this.pinchPointer = event.pointerId;
    if (!this.cheek.press(point.x, point.y, at, regions)) { this.cancelContext('geometry'); return; }
    event.preventDefault();
  };
  private hasHairCapture(): boolean {
    try { return this.pinchPointer !== null && this.surface.hasPointerCapture(this.pinchPointer); }
    catch { return false; }
  }
  private endHair(point?: { x: number; y: number }, at = this.now(), most?: number): void {
    // Drop both owners before releasePointerCapture or any callback can re-enter (the pinch's report reads the lock's strength first).
    const hair = this.hair;
    if (point) this.cheek.release(at, most); else this.cheek.cancel();
    if (this.hair !== hair) return;
    this.hair = null;
    this.pointerPosition = null;
    this.releaseCapture();
    if (point) hair?.release(point.x, point.y, at - this.pressedAt);
    else hair?.cancel();
    this.cursor.hide();
  }
  private releaseCapture(): void {
    const pointer = this.pinchPointer; this.pinchPointer = null;
    if (pointer === null) return;
    try { if (this.surface.hasPointerCapture(pointer)) this.surface.releasePointerCapture(pointer); } catch { /* owner already released */ }
  }
  /**
   * The pinch is let go. The host takes no more measured time than has passed since it heard of the press (electron/mood/mood.ts), so a
   * pinch that a busy page heard of all at once is reported when that much has passed, instead of being refused.
   */
  private letGo(run: (most?: number) => void): void {
    const measured = this.cheek.activeMs, short = measured - (this.now() - this.heardAt);
    if (measured < CHEEK_PINCH_INPUT.minActiveMs || short <= 0) { run(); return; }
    this.owed = { run, timer: setTimeout(() => this.settle(), short + HOST_SLACK_MS) };
  }
  /** The owed report goes out now. Cut short by another press it says at most what the host takes by now (`most`), so it may say nothing. */
  private settle(most = this.now() - this.heardAt - HOST_SLACK_MS): void {
    const owed = this.owed;
    if (!owed) return;
    this.owed = null; clearTimeout(owed.timer); owed.run(most);
  }
  private readonly release = (event: PointerEvent) => {
    if (this.owed) return;
    if (this.pull?.owns(event.pointerId)) { this.pull.release(this.times.at(event)); return; }
    if (this.pinchPointer === null || event.pointerId !== this.pinchPointer) return;
    if (event.button !== 0 || (event.buttons & 1) || event.isPrimary === false || (event.pointerType && event.pointerType !== 'mouse') || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY) || !this.allowed() || this.options.blocksPoint?.(event.clientX, event.clientY)) { this.cancelContext('release'); return; }
    if (this.hair) {
      if (!this.hasHairCapture()) { this.cancelContext('capture-lost'); return; }
      const point = this.point(event), at = this.times.at(event);
      this.letGo(most => this.endHair(point, at, most));
      return;
    }
    const at = this.times.at(event);
    this.letGo(most => { this.cheek.release(at, most); this.releaseCapture(); this.cursor.hide(); });
  };
  private readonly lostCapture = (event: PointerEvent) => { if (!this.owed && (event.pointerId === this.pinchPointer || this.pull?.owns(event.pointerId))) this.cancelContext('capture-lost'); };
  private readonly leave = () => { if (this.owed || this.pinchPointer !== null || this.pull?.active) return; this.pointerPosition = null; this.cheek.cancel(); this.cursor.hide(); this.tracker.leave(this.now()); };
  private cancelContext(reason: string): void { this.reset(); this.options.onCancel?.(reason); }
  private readonly cancel = (event?: Event) => {
    // Only the captured pointer can cancel a pinch or pull. Global exits still end either one.
    if (event?.type === 'pointercancel') {
      const id = (event as PointerEvent).pointerId;
      if (Number.isInteger(id) && id >= 0) {
        if (this.pinchPointer !== null && id !== this.pinchPointer) return;
        if (this.pull?.active && !this.pull.owns(id)) return;
      }
    }
    this.cancelContext("cancelled");
  };
  private isFocusedControl(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    if (typeof target?.getBoundingClientRect !== 'function' || !this.options.blocksPoint) return false;
    const rect = target.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && this.options.blocksPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }
  private readonly focus = (event: FocusEvent) => { if (this.isFocusedControl(event)) this.cancelContext('ui-focus'); };
  private readonly key = (event: KeyboardEvent) => {
    if (event.key === "Escape") this.cancelContext("escape");
    else if (this.isFocusedControl(event)) this.cancelContext('ui-keyboard');
  };
  private readonly visibility = () => { if (this.owner.hidden) this.cancelContext("hidden"); };
  private readonly drag = (event: DragEvent) => {
    if (this.hair || this.cheek.state.phase !== 'idle') { this.cancelContext('food-drag'); }
    this.pointerPosition = null; this.cursor.hide();
    if (this.blocked(event)) {
      if (event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files")) {
        event.preventDefault(); event.dataTransfer.dropEffect = "none";
      }
      return;
    }
    if (!this.allowed() || !event.dataTransfer || !Array.from(event.dataTransfer.types).includes("Files")) { this.tracker.leave(this.now()); return; }
    // Outside the drop zone this is not a drop target: no preventDefault, so the cursor shows "no" and no drop event comes.
    if (this.options.acceptsDrop && !this.options.acceptsDrop(event.clientX, event.clientY)) { this.tracker.cancel(); event.dataTransfer.dropEffect = "none"; return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const point = this.point(event);
    this.tracker.drag(point.x, point.y, this.now(), this.options.getHeadRegion());
  };
  private readonly dragLeave = (event: DragEvent) => {
    const related = event.relatedTarget;
    if (related && this.surface.contains(related as Node)) return;
    const point = this.point(event);
    const rect = this.surface.getBoundingClientRect();
    if (!related && point.x >= 0 && point.y >= 0 && point.x < rect.width && point.y < rect.height) return;
    this.reset();
  };
  private readonly drop = (event: DragEvent) => {
    if (this.hair || this.cheek.state.phase !== 'idle') this.cancelContext('food-drop');
    this.pointerPosition = null; this.cursor.hide();
    if (!event.dataTransfer || !Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.options.acceptsDrop && !this.options.acceptsDrop(event.clientX, event.clientY)) { this.tracker.cancel(); return; } // a stray drop: nothing happens, no message
    if (this.blocked(event)) return;
    if (!this.allowed()) { this.reset(); return; }
    const files = Array.from(event.dataTransfer.files);
    const supported = files.length === 1 && isSnackImage(files[0]);
    const point = this.point(event);
    const accepted = this.tracker.drop(point.x, point.y, this.now(), supported, this.options.getHeadRegion());
    if (!supported) this.options.onError?.("请拖入一张不超过 50 MB 的 PNG、JPEG、WebP、GIF 或 BMP 图片。");
    else if (!accepted) this.options.onError?.("请在嘴边稍停，张嘴准备后再松开鼠标。");
    else {
      const sessionId = this.tracker.state.sessionId;
      if (sessionId) { try { this.options.onSnack?.(files[0], sessionId); } catch { /* She has eaten either way. */ } }
    }
  };
  dispose(): void {
    if (this.disposed) return;
    this.reset(); this.disposed = true; clearInterval(this.timer);
    this.surface.removeEventListener("pointermove", this.pointer); this.surface.removeEventListener("pointerdown", this.press); this.surface.removeEventListener("pointerleave", this.leave);
    this.surface.removeEventListener('pointerup', this.release); this.surface.removeEventListener('lostpointercapture', this.lostCapture);
    this.surface.removeEventListener("pointercancel", this.cancel); this.surface.removeEventListener("dragenter", this.drag);
    this.surface.removeEventListener("dragover", this.drag); this.surface.removeEventListener("dragleave", this.dragLeave); this.surface.removeEventListener("drop", this.drop);
    this.owner.removeEventListener("keydown", this.key); this.owner.removeEventListener("focusin", this.focus); this.owner.removeEventListener("visibilitychange", this.visibility);
    this.view.removeEventListener("blur", this.cancel); this.view.removeEventListener("resize", this.cancel);
    this.cursor.dispose();
  }
}
import { PetInteractionCursor } from './PetInteractionCursor';
import { PetPull, type PetPullOptions } from './pet-pull';

