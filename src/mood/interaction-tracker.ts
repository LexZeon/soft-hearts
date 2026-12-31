/**
 * no-pet-ok-file: code moved unchanged, it spells the existing input type names
 * The pat and the snack as input accounting: measured mouse movement over her scalp, and a picture held at her mouth. Moved out of
 * PetInteraction.ts unchanged (docs/claude/2026-12-25-more-pull.md: that file had no room left). No DOM and no clock of its own.
 */
import type { PetHeadRegion, PetInteractionConfig, PetInteractionEvent, PetInteractionFeedback, PetInteractionPhase, PetInteractionState } from './PetInteraction'; // no-pet-ok: the existing input names

export const DEFAULT_PET_INTERACTION_CONFIG: PetInteractionConfig = {
  qualityWindowMs: 500, minSpeed: 0.1, maxSpeed: 3, minSweep: 0.05, prepareMs: 650, acceptedMs: 900,
};
export function validatePetInteractionConfig(value: unknown): PetInteractionConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("互动手感参数应为 JSON 对象");
  const record = value as Record<string, unknown>;
  const keys = Object.keys(DEFAULT_PET_INTERACTION_CONFIG);
  if (Object.keys(record).length !== keys.length || keys.some(key => typeof record[key] !== "number" || !Number.isFinite(record[key]))) throw new Error("请提供完整的六项互动手感数值");
  const next = record as unknown as PetInteractionConfig;
  if (next.qualityWindowMs < 100 || next.qualityWindowMs > 1000 || next.minSpeed < 0 || next.maxSpeed < next.minSpeed || next.maxSpeed > 10 || next.minSweep < 0.01 || next.minSweep > 1 || next.prepareMs < 500 || next.prepareMs > 3000 || next.acceptedMs < 100 || next.acceptedMs > 5000)
    throw new Error("互动参数超出试验范围；嘴边准备需为 500～3000 ms");
  return { ...next };
}
interface InteractionCallbacks {
  onState(state: PetInteractionState): void;
  onFeedback(feedback: PetInteractionFeedback): void;
  onEvent(event: PetInteractionEvent): void;
}
interface Point { x: number; y: number; at: number }
interface Segment { a: Point; b: Point; eligibleMs: number; counted: boolean }
interface PendingDose { sessionId: string; activeMs: number }
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const emptyFeedback = (): PetInteractionFeedback => ({ contact: false, hover: 0, feeding: false, prepared: false, x: 0, y: 0, velocityX: 0, velocityY: 0, speed: 0 });
function validRegion(region: PetHeadRegion | null): region is PetHeadRegion {
  if (!region || !Number.isFinite(region.x) || !Number.isFinite(region.y) || !Number.isFinite(region.radius) || region.radius < 4) return false;
  if (region.referenceWidth !== undefined && (!Number.isFinite(region.referenceWidth) || region.referenceWidth < 8)) return false;
  if (region.mouthRadius !== undefined && (!Number.isFinite(region.mouthRadius) || region.mouthRadius <= 0)) return false;
  if ([region.mouthX, region.mouthY].some(value => value !== undefined && !Number.isFinite(value))) return false;
  const axes = [region.axisXX, region.axisXY, region.axisYX, region.axisYY];
  if (axes.every(value => value === undefined)) return true;
  if (!axes.every(value => typeof value === 'number' && Number.isFinite(value))) return false;
  const horizontal = Math.hypot(region.axisXX!, region.axisXY!), vertical = Math.hypot(region.axisYX!, region.axisYY!);
  return horizontal >= 4 && vertical >= 4 && Math.abs(region.axisXX! * region.axisYY! - region.axisYX! * region.axisXY!) > horizontal * vertical * 1e-6;
}
const referenceWidth = (region: PetHeadRegion) => Math.max(8, region.referenceWidth ?? region.radius * 2);
function headHit(x: number, y: number, region: PetHeadRegion, continuing: boolean): boolean {
  const dx = x - region.x, dy = y - region.y;
  let u: number, v: number;
  if (region.axisXX !== undefined) {
    const determinant = region.axisXX * region.axisYY! - region.axisYX! * region.axisXY!;
    u = (dx * region.axisYY! - dy * region.axisYX!) / determinant;
    v = (region.axisXX * dy - region.axisXY! * dx) / determinant;
  } else { u = dx / region.radius; v = dy / region.radius; }
  const margin = continuing ? 1.12 : 1;
  // Lateral/top grace must never extend below the calibrated hair/scalp boundary.
  return u * u + v * v <= margin * margin && v <= 1;
}

/** Deterministic input accounting. Model animation never supplies points to this tracker. */
export class PetInteractionTracker {
  private current: PetInteractionState = { phase: "idle", sessionId: null };
  private region: PetHeadRegion | null = null;
  private frozenWidth = 0;
  private lastPoint: Point | null = null;
  private segments: Segment[] = [];
  private pending: PendingDose[] = [];
  private sequence = 0;
  private lastEmissionAt = -Infinity;
  private mouthSince: number | null = null;
  private lastDragAt = 0;
  private acceptedUntil = 0;
  private feedback = emptyFeedback();
  private config: PetInteractionConfig;
  constructor(private readonly callbacks: InteractionCallbacks, config: Partial<PetInteractionConfig> = {}, private readonly identity = "interaction") {
    this.config = { ...DEFAULT_PET_INTERACTION_CONFIG, ...config };
    this.configure(config);
  }
  get state(): PetInteractionState { return { ...this.current }; }
  configure(config: Partial<PetInteractionConfig>): void {
    this.config = validatePetInteractionConfig({ ...this.config, ...config });
  }
  /** `now`: when the pointer was there (the event's own time). `sendAt`: the page's time now, which only paces what is sent. */
  pointer(x: number, y: number, now: number, head: PetHeadRegion | null, eligible = true, sendAt = now): void {
    if (this.current.phase.startsWith("feeding")) return;
    if (!eligible || !validRegion(head) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now)) { this.leave(sendAt); return; }
    // Hit testing follows the current head, while dose/speed units remain frozen.
    if (!headHit(x, y, head, this.current.phase === 'rua')) { this.leave(sendAt); return; }
    if (this.current.phase === "idle") {
      // Entry establishes a fresh input origin, never elapsed activity.
      // A new session supersedes unsubmitted old tail time before its phase is
      // published; old activity must never arrive after the host switches IDs.
      this.pending = [];
      this.region = { ...head };
      this.lastPoint = { x, y, at: now };
      this.segments = [];
      this.frozenWidth = referenceWidth(head);
      this.setState("rua", this.newId());
      this.reportPointer(x, y, 0, 0, 0);
      return;
    }
    this.region = { ...head };
    const previous = this.lastPoint;
    this.lastPoint = { x, y, at: now };
    if (!previous || now <= previous.at) return;
    const elapsed = now - previous.at;
    const width = this.frozenWidth;
    const vx = (x - previous.x) / width / (elapsed / 1000);
    const vy = (y - previous.y) / width / (elapsed / 1000);
    const speed = Math.hypot(vx, vy);
    this.reportPointer(x, y, vx, vy, speed);
    // A new movement after a pause does not turn that pause into active contact.
    if (elapsed > 250) { this.segments = []; this.flush(sendAt); return; }
    if (speed > this.config.maxSpeed) { this.segments = []; this.flush(sendAt); return; }
    const segment: Segment = { a: previous, b: { x, y, at: now }, eligibleMs: speed > 0.000001 && speed >= this.config.minSpeed ? elapsed : 0, counted: false };
    this.segments.push(segment);
    const cutoff = now - this.config.qualityWindowMs;
    this.segments = this.segments.filter(value => value.b.at > cutoff).slice(-512);
    let minX = x, maxX = x, minY = y, maxY = y;
    for (const value of this.segments) {
      if (!value.eligibleMs) continue;
      // Only qualifying input establishes the sweep; an extreme swipe cannot validate jitter.
      minX = Math.min(minX, value.a.x, value.b.x); maxX = Math.max(maxX, value.a.x, value.b.x);
      minY = Math.min(minY, value.a.y, value.b.y); maxY = Math.max(maxY, value.a.y, value.b.y);
    }
    if (Math.hypot(maxX - minX, maxY - minY) / width >= this.config.minSweep) {
      let added = 0;
      for (const value of this.segments) {
        if (!value.counted) { added += value.eligibleMs * Math.min(1, Math.max(0, value.b.at - cutoff) / Math.max(1, value.b.at - value.a.at)); value.counted = true; }
      }
      if (added > 0) this.addDose(this.current.sessionId!, added);
    }
    this.flush(sendAt);
  }
  /** Normal exit preserves measured tail for the bounded flush unless a new session supersedes it. */
  leave(now: number): void {
    if (this.current.phase !== "rua") return;
    this.flush(now);
    this.clearContact();
    this.setState("idle", null);
  }
  /** Timer rechecks the live hit region but never supplies measured mouse movement. */
  pollPointer(x: number, y: number, now: number, head: PetHeadRegion | null, eligible = true): void {
    if (this.current.phase === 'rua') {
      if (!eligible || !validRegion(head) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now) || !headHit(x, y, head, true)) this.leave(now);
      else this.region = { ...head };
    }
  }
  drag(x: number, y: number, now: number, head: PetHeadRegion | null): void {
    if (!validRegion(head) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now)) { this.cancel(); return; }
    if (this.current.phase === "feeding-accepted") return;
    if (!this.current.phase.startsWith("feeding")) {
      this.leave(now);
      this.pending = [];
      this.region = { ...head };
      this.frozenWidth = referenceWidth(head);
      this.setState("feeding-wait", this.newId());
    }
    this.region = { ...head };
    this.lastDragAt = now;
    const atMouth = this.nearMouth(x, y);
    if (!atMouth) this.mouthSince = null;
    else if (this.mouthSince === null) this.mouthSince = now;
    const ready = this.mouthSince !== null && now - this.mouthSince >= this.config.prepareMs;
    this.setState(ready ? "feeding-ready" : "feeding-wait", this.current.sessionId);
    this.feedback = { ...emptyFeedback(), feeding: true, prepared: ready, near: this.mouthProximity(x, y), x: clamp((x - this.region!.x) / this.frozenWidth, -1, 1), y: clamp((y - this.region!.y) / this.frozenWidth, -1, 1),
      sessionId: this.current.sessionId! };
    this.callbacks.onFeedback({ ...this.feedback });
  }
  drop(x: number, y: number, now: number, supportedImage: boolean, head?: PetHeadRegion | null): boolean {
    if (head !== undefined) { if (!validRegion(head)) { this.cancel(); return false; } this.region = { ...head }; }
    if (this.current.phase !== "feeding-ready" || !supportedImage || !Number.isFinite(now) || now - this.lastDragAt > 1500 || !this.nearMouth(x, y)) { this.cancel(); return false; }
    const sessionId = this.current.sessionId!;
    // Change phase before emitting: duplicate drop and callbacks cannot re-enter acceptance.
    this.acceptedUntil = now + this.config.acceptedMs;
    this.setState("feeding-accepted", sessionId);
    this.feedback = { ...emptyFeedback(), feeding: true, prepared: true, accepted: true, sessionId };
    this.callbacks.onFeedback({ ...this.feedback });
    this.callbacks.onEvent({ type: "food", id: `${sessionId}-food`, sessionId });
    return true;
  }
  flush(now: number): void {
    if (!Number.isFinite(now)) return;
    if (now - this.lastEmissionAt >= 200 && this.pending.length) {
      const dose = this.pending[0];
      const activeMs = Math.min(500, dose.activeMs);
      dose.activeMs -= activeMs;
      if (dose.activeMs < 0.001) this.pending.shift();
      this.lastEmissionAt = now;
      this.callbacks.onEvent({ type: "rua", id: `${dose.sessionId}-dose-${++this.sequence}`, sessionId: dose.sessionId, activeMs });
    }
    if (this.current.phase === "rua" && this.lastPoint && now - this.lastPoint.at > 100 && this.feedback.speed > 0) {
      this.feedback = { ...this.feedback, velocityX: 0, velocityY: 0, speed: 0 };
      this.callbacks.onFeedback({ ...this.feedback });
    }
    if (this.current.phase === "feeding-accepted" && now >= this.acceptedUntil) this.cancel();
    else if (this.current.phase === "feeding-wait" || this.current.phase === "feeding-ready") {
      if (now - this.lastDragAt > 1500) this.cancel();
      else if (this.mouthSince !== null && now - this.mouthSince >= this.config.prepareMs && this.current.phase !== "feeding-ready") {
        this.setState("feeding-ready", this.current.sessionId);
        this.feedback = { ...this.feedback, prepared: true };
        this.callbacks.onFeedback({ ...this.feedback });
      }
    }
  }
  /**
   * The context moved with a hand on her (shared/mood/mood-context.ts handStays): what was measured belongs to the old one and is dropped, the
   * contact goes on as a new session from here. Her body is told nothing new: no gap in the pat. False: nothing of hers is being touched.
   */
  renew(now: number): boolean {
    this.pending = [];
    const phase = this.current.phase;
    if (phase === "idle") return false;
    if (phase === "feeding-accepted") return true; // the bite is taken: she chews it to the end, nothing more is sent
    this.segments = [];
    if (this.lastPoint && now > this.lastPoint.at) this.lastPoint = { ...this.lastPoint, at: now };
    if (this.mouthSince !== null) this.mouthSince = now;
    this.setState(phase === "rua" ? "rua" : "feeding-wait", this.newId());
    if (phase !== "rua") { this.feedback = { ...this.feedback, prepared: false, sessionId: this.current.sessionId! }; this.callbacks.onFeedback({ ...this.feedback }); }
    return true;
  }
  /** Context invalidation discards pending input; it cannot arrive in a new model or role. */
  cancel(): void {
    if (this.current.phase === "idle" && !this.region && !this.pending.length) return;
    this.pending = [];
    this.clearContact();
    this.setState("idle", null);
  }
  private addDose(sessionId: string, activeMs: number): void {
    const last = this.pending.at(-1);
    if (last?.sessionId === sessionId) last.activeMs += activeMs;
    else this.pending.push({ sessionId, activeMs });
    // Bound transient input bookkeeping even if a consumer stalls.
    if (this.pending.length > 16) this.pending.shift();
  }
  private nearMouth(x: number, y: number): boolean {
    if (!this.region) return false;
    const mouthX = this.region.mouthX ?? this.region.x;
    const mouthY = this.region.mouthY ?? this.region.y + this.region.radius * 0.38;
    return Math.hypot(x - mouthX, y - mouthY) <= (this.region.mouthRadius ?? this.region.radius * 0.7);
  }
  /** Display-only (B06): 1 inside the mouth radius, fading to 0 at four radii. Never used for acceptance. */
  private mouthProximity(x: number, y: number): number {
    if (!this.region) return 0;
    const radius = this.region.mouthRadius ?? this.region.radius * 0.7;
    const distance = Math.hypot(x - (this.region.mouthX ?? this.region.x), y - (this.region.mouthY ?? this.region.y + this.region.radius * 0.38));
    const value = 1 - (distance - radius) / (radius * 3);
    return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
  }
  private reportPointer(x: number, y: number, vx: number, vy: number, speed: number): void {
    const width = this.frozenWidth;
    this.feedback = { contact: true, hover: 1, feeding: false, prepared: false, x: clamp((x - this.region!.x) / width, -0.65, 0.65), y: clamp((y - this.region!.y) / width, -0.65, 0.65), velocityX: clamp(vx, -3, 3), velocityY: clamp(vy, -3, 3), speed: Math.min(3, speed) };
    this.callbacks.onFeedback({ ...this.feedback });
  }
  private clearContact(): void {
    this.region = null; this.frozenWidth = 0; this.lastPoint = null; this.segments = []; this.mouthSince = null; this.acceptedUntil = 0;
    this.feedback = emptyFeedback(); this.callbacks.onFeedback({ ...this.feedback });
  }
  private setState(phase: PetInteractionPhase, sessionId: string | null): void {
    if (this.current.phase === phase && this.current.sessionId === sessionId) return;
    this.current = { phase, sessionId };
    this.callbacks.onState({ ...this.current });
  }
  private newId(): string { return `${this.identity}-${++this.sequence}`; }
}

