/**
 * 表演层 (I-290 step 1, shared/behaviors/performance/expression.ts): an asked expression played as a short scene in the window
 * (window-expression.ts, when the layer is on). The face is evaluated at a shifted time per part (brows, eyes, lids, mouth: the smiles'
 * mouth first, the others' brows and eyes first), each on the expression's own curve with a follow-through, a smile's tail and its seeded
 * variation; the showcase's own face mapping (showcase-motion.ts faceSlots / faceNamed) turns each part's face into slots and shapes.
 * Pure: no DOM, no three.js.
 */
import type { MorphSlot } from '../../../shared/actions';
import type { ShowcaseExpression } from '../../../shared/unbound/showcase';
import { beatValue, FaceDelay, faceLag, namedPart, PERFORMANCE_KNOBS, slotPart, SMILE_SLOTS, SmileTail, speechMouthGoal, type ExpressionPlan, type FacePart, type BodyOffsets, type SpeechAhead } from '../../../shared/behaviors/performance';
import { faceNamed, faceSlots } from '../motion/showcase-motion';
import type { Rot, ShowcaseFace } from '../motion/generator';
import { HeldLidsNow, squeezeOpened } from '../../../shared/behaviors/part-mix/held-lids';
import { WARM } from '../showcase/performer';

const S5 = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (10 + x * (-15 + 6 * x)); };
const PARTS: readonly FacePart[] = ['brows', 'eyes', 'lids', 'mouth'];

export interface ScenedShow { name: ShowcaseExpression; at: number; hold: number; gain: number; plan: ExpressionPlan }

/** One show's face share `since` seconds after it began (the old envelope's extras: a warm smile's afterglow, a surprise that eases off). */
function share(show: ScenedShow, since: number, part: FacePart | null = null): number {
  const arrive = part ? PERFORMANCE_KNOBS.arrive[part] : 1, rise = show.plan.face.rise * (Number.isFinite(arrive) && arrive > 0 ? arrive : 1);
  let v = beatValue(since, { ...show.plan.face, rise, hold: show.hold }) * show.plan.gain;
  if (show.name === 'warm-smile' && since > WARM.peakS) v *= 1 - (1 - WARM.afterglow) * S5((since - WARM.peakS) / WARM.decayS);
  if (show.name === 'surprise') v *= 1 - 0.4 * S5((since - 0.45) / 0.6);
  return v;
}

/** Her eyes under the expressions shown (part-mix/held-lids.ts), gathered show by show and written on the face they make. */
export class ShownLids {
  private readonly now = new HeldLidsNow();
  private contentShut = 0;
  /** `up`: how much of its envelope is up (0..1); `value`: what it adds to the face. */
  add(name: ShowcaseExpression, since: number, rise: number, up: number, value: number): void {
    if (name === 'warm-smile') this.now.settles(S5((since - WARM.peakS) / WARM.decayS));
    if (name !== 'laugh' && name !== 'content') return;
    const opened = squeezeOpened(since, rise);
    this.now.squeezes(opened, up);
    if (name === 'content') this.contentShut += value * (1 - opened);
  }
  write(face: ShowcaseFace): void { face.held = this.now.read(face.sly); face.contentShut = Math.min(1, this.contentShut); }
}

/** The face of every show with each part `lag`ged (lagScale: the mood's). `blank` makes an empty showcase face. */
export function scenedFaces(shows: readonly ScenedShow[], t: number, lagScale: number, keyOf: (name: ShowcaseExpression) => keyof ShowcaseFace,
  blank: () => ShowcaseFace): { slots: Partial<Record<MorphSlot, number>>; named: Record<string, number>; face: ShowcaseFace; /** The face her eyes and lids are at (their own lateness). */ lids: ShowcaseFace } {
  const faceAt = (part: FacePart | null) => {
    const face = blank(), lids = new ShownLids();
    for (const show of shows) {
      const since = t - show.at - (part ? faceLag(show.name, part, lagScale) : 0), key = keyOf(show.name), v = share(show, since, part);
      lids.add(show.name, since, show.plan.face.rise, v, v * show.gain);
      (face as unknown as Record<string, number>)[key] = Math.min(1, (face[key] as number) + v * show.gain);
    }
    lids.write(face);
    face.blush = Math.min(1, 2 * face.shy);
    return face;
  };
  const lead = faceAt(null), slots: Partial<Record<MorphSlot, number>> = {}, named: Record<string, number> = {};
  for (const part of PARTS) {
    const face = faceAt(part);
    for (const [slot, value] of Object.entries(faceSlots(face)) as [MorphSlot, number][]) if (slotPart(slot) === part) slots[slot] = value;
    for (const [name, value] of Object.entries(faceNamed(face))) if (namedPart(name) === part) named[name] = value;
  }
  const shy = faceSlots(lead).shy;
  if (shy !== undefined) slots.shy = shy;
  return { slots, named, face: lead, lids: faceAt('lids') };
}

/** When a scened show is over for good (s after it began). */
export const scenedEnd = (show: ScenedShow) => show.hold + Math.max(show.plan.face.release, show.plan.face.tail?.s ?? 0) + 0.5;

/**
 * Her reply's beats (window-beats.ts) come as a face per frame from the showcase performer, so their parts are put in order by delaying
 * them (a smile's mouth first and its eyes after; other mouth shapes after the brows and eyes) and a falling smile keeps a tail. A slot that
 * left the beat's face plays out its delay and tail, then is dropped.
 */
export class BeatFaceShaper {
  private readonly delay = new FaceDelay();
  private readonly tail = new SmileTail();
  private readonly before = new Map<string, number>();
  private readonly lagOf = (key: string): number => {
    const k = PERFORMANCE_KNOBS, name = key.slice(2);
    if (key.startsWith('n:')) return namedPart(name) === 'mouth' ? k.chain.mouth : 0;
    if (name === 'mouthSmile') return k.smileOrder.mouth;
    if (name === 'smileEyes') return k.smileOrder.eyes;
    const part = slotPart(name as MorphSlot);
    return part === 'mouth' ? k.chain.mouth : part === 'lids' ? k.chain.lids : part === 'brows' ? k.chain.brows : part === 'eyes' ? k.chain.eyes : 0;
  };
  /** Shapes this frame's beat face in place (`slots`, `named`); `dt` s since the last frame. */
  apply(slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>, dt: number): void {
    this.delay.step(dt);
    const seen = new Set<string>(), out = new Map<string, number>();
    for (const [slot, value] of Object.entries(slots) as [MorphSlot, number][]) { const key = `s:${slot}`; seen.add(key); out.set(key, this.delay.through(key, value, this.lagOf(key))); }
    for (const [name, value] of Object.entries(named)) { const key = `n:${name}`; seen.add(key); out.set(key, this.delay.through(key, value, this.lagOf(key))); }
    for (const [key, value] of this.delay.rest(seen, this.lagOf)) out.set(key, value);
    for (const key of [...this.before.keys()]) if (!out.has(key) && SMILE_SLOTS.has(key.slice(2))) out.set(key, 0);
    for (const [key, goal] of out) {
      let shown = goal;
      if (key.startsWith('s:') && SMILE_SLOTS.has(key.slice(2))) {
        const was = this.before.get(key) ?? 0;
        if (goal < was) this.tail.fell(key, was - goal);
        this.before.set(key, goal);
        shown = this.tail.through(key, goal, dt);
        if (goal <= 0 && shown < 1e-4) { this.before.delete(key); shown = 0; }
      }
      // Written whatever it is (the beat's own value is replaced by its delayed one; nothing left: the key goes).
      if (key.startsWith('s:')) { const slot = key.slice(2) as MorphSlot; if (shown > 0) slots[slot] = shown; else delete slots[slot]; }
      else if (shown > 0) named[key.slice(2)] = shown; else delete named[key.slice(2)];
    }
  }
  /**
   * Something of a beat still shows (a smile's tail, or any slot's delay still playing out): the window keeps applying until it has all
   * rested, so no delay is cut and no line keeps an old value for the next beat (DeepSeek C-578 item 6: only the smiles counted).
   */
  get active(): boolean { return this.before.size > 0 || this.delay.busy; }
  reset(): void { this.delay.reset(); this.tail.reset(); this.before.clear(); }
}

/**
 * Her mouth belongs to speech (shared/behaviors/performance/speech.ts): whether an expression's open mouth gives way now. `preparingFor`:
 * seconds since "about to speak" began (null: not about to). Her voice sounding spends the starts that have come (not one announced for later).
 */
export function speechMouthFor(ahead: SpeechAhead, now: number, speaking: boolean, preparingFor: number | null): boolean {
  if (speaking) ahead.spoken(now);
  return speechMouthGoal({ speaking, preparingFor, startsIn: ahead.startsIn(now), sinceSpoken: ahead.sinceSpoken(now) }) === 0;
}

/** The scene's body offsets added to a face frame's head and upper body (a new head and torso; the face's are not changed). */
export function withExpressionBody(head: Rot, torso: Rot, body: BodyOffsets | null): { head: Rot; torso: Rot } {
  if (!body) return { head, torso };
  return { head: { pitch: head.pitch + body.headPitch, yaw: head.yaw + body.headYaw, roll: head.roll + body.headRoll },
    torso: { pitch: torso.pitch + body.chestPitch, yaw: torso.yaw + body.chestYaw, roll: torso.roll + body.chestRoll } };
}
