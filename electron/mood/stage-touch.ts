/**
 * I-209 step 4 (docs/claude/2026-11-24-i209-step4.md; step 3's leftover: "the other characters' moods change when touched, pulled or kissed /
 * hugged, as the first one's do"): the mood input of a character on the full-screen stage besides the desktop companion.
 *
 * The desktop companion's touch goes through MoodHost.interaction (one active session, her view's token). Someone else on stage has her own
 * live mood (StageMoods) but no such session, so this keeps one per character and turns her page's reports into the same mood events the
 * first one's become, applied to HER profile (MoodHost.event with her id):
 *  - a pat (rua) and a pinch (cheek): the phase, then each report's effective time through the same budget the first one has (at most what
 *    real time allows, 600 ms banked), a pinch once per session;
 *  - a pull: when it ends, the same lift the touch brain gives the first one (shared/behaviors/touch-response/mood.ts touchLift);
 *  - feeding and waking stay the desktop companion's (her snack and her sleep are hers): refused.
 *  - one meaning of "same context" with the first one's (shared/mood/mood-context.ts, input-context.ts): an input made in another context of
 *    hers (another stay on stage, another conversation) is refused, and her open session ends with the context it began in: `follow` each
 *    second, `forget` when she leaves. Her page then goes on with the hand as a new touch (src/unbound/her/out-touch.ts).
 * Kisses and hugs are her close moments' mood moments (MoodMoments.note with her id), wired beside this. Memory only.
 */
import { randomUUID } from 'node:crypto';
import type { MoodEvent, MoodValues } from '../../shared/foundation/mood';
import { touchLift } from '../../shared/behaviors/touch-response/mood';
import { TOUCH_RESPONSE_KNOBS } from '../../shared/behaviors/touch-response/knobs';
import { sameMoodContext, type MoodContext } from '../../shared/mood/mood-context';
import { inputOf } from './input-context';
import { pinchReason, readPinchPart } from './pinch-step';
import type { StageMoods, StageMoodView } from './stage-moods';

export interface StageTouchPorts {
  /** One mood event on her profile (MoodHost.event(event, characterId)). */
  event(event: MoodEvent, characterId: string): void;
  /** A touch lift on her profile (MoodHost.lift(lift, characterId)). */
  lift(lift: { id: string; delta: Partial<MoodValues>; reason: string; context: 'neutral'; keepReason: true }, characterId: string): boolean;
  /** Her live view now (what the page reads back). */
  view(characterId: string): StageMoodView | null;
  clock(): number;
}

/** The brain's side (CompanionService): her live view, the mood host her events go to, and the stage's once-a-second moods. */
export interface StageMoodSource {
  moodOf(characterId: string): StageMoodView | null;
  readonly mood: Pick<StageTouchPorts, 'event' | 'lift'>;
  readonly stageMoods?: Pick<StageMoods, 'onView' | 'onLeft'>;
}

/**
 * What the pages of the others on stage read and write (electron/wiring/unbound-stage-wiring.ts): her view goes to her own page every second
 * (`relay`), as the first one's goes to hers, after a touch of a context she has left was ended; one who leaves takes no open touch along.
 */
export function stageMoodPages(source: () => StageMoodSource, relay: (characterId: string, view: StageMoodView) => void, clock: () => number = () => Date.now()): StageTouchMood {
  const touch = new StageTouchMood({ event: (event, id) => source().mood.event(event, id), lift: (lift, id) => source().mood.lift(lift, id), clock,
    view: id => { try { return source().moodOf(id); } catch { return null; } } });
  try {
    source().stageMoods?.onView(view => relay(view.characterId, touch.follow(view)));
    source().stageMoods?.onLeft(id => touch.forget(id));
  } catch { /* no mood yet: her page reads it when it loads */ }
  return touch;
}

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const BANK_MS = 600;

interface Session { id: string; mode: 'rua' | 'cheek'; startedAt: number; creditedAt: number; budget: number; accepted: boolean; part?: 'hair'; context: MoodContext }

/** The context her view names (null: she is not on stage). */
const contextOf = (view: StageMoodView | null): MoodContext | null => view?.token ? { characterId: view.characterId, token: view.token, conversation: view.conversation } : null;

export class StageTouchMood {
  private readonly sessions = new Map<string, Session>();
  constructor(private readonly ports: StageTouchPorts) {}
  /** Her live view now (null: she has none). */
  view(characterId: string): StageMoodView | null { return this.ports.view(characterId); }

  /** Her page's direct-touch input (the same shapes the first one's page sends); returns her view, throws on anything else. */
  interaction(characterId: string, value: unknown): unknown {
    if (!ID.test(characterId) || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error('互动输入不正确。');
    const context = contextOf(this.ports.view(characterId)), input = context && inputOf(value as Record<string, unknown>, context), now = this.ports.clock();
    if (!context || !input) throw new Error('互动已失效，请重新接触角色。');
    this.end(characterId, context);
    if (typeof input.sessionId !== 'string' || !ID.test(input.sessionId)) throw new Error('互动已失效，请重新接触角色。');
    const session = this.sessions.get(characterId);
    if (input.type === 'phase') {
      if (input.phase === 'idle') {
        if (session?.id === input.sessionId) this.forget(characterId);
        return this.ports.view(characterId);
      }
      if (input.phase !== 'rua' && input.phase !== 'cheek') throw new Error('这位角色这一步只接受抚摸和捏脸。');
      if (session?.id !== input.sessionId) this.sessions.set(characterId, { id: input.sessionId, mode: input.phase, startedAt: now, creditedAt: now, budget: 0, accepted: false, part: input.phase === 'cheek' ? readPinchPart(input) : undefined, context });
      else if (session.mode !== input.phase) throw new Error('互动类型已改变，请重新开始。');
      this.ports.event({ type: 'phase', id: randomUUID(), phase: input.phase }, characterId);
      return this.ports.view(characterId);
    }
    if (input.type === 'cheek-step') return this.ports.view(characterId); // I-256: she has no touch brain here: no face to pick again, nothing to refuse
    if (!session || session.id !== input.sessionId || typeof input.id !== 'string' || !ID.test(input.id)) throw new Error('互动事件已过期。');
    const activeMs = Number(input.activeMs);
    if (input.type === 'rua') {
      if (session.mode !== 'rua' || !Number.isFinite(activeMs) || activeMs <= 0 || activeMs > 500) throw new Error('有效抚摸量不正确。');
      session.budget = Math.min(BANK_MS, session.budget + Math.max(0, now - session.creditedAt));
      session.creditedAt = now;
      const ms = Math.min(session.budget, activeMs);
      session.budget -= ms;
      if (ms > 0) this.ports.event({ type: 'rua', id: input.id, effectiveMs: ms }, characterId);
    } else if (input.type === 'cheek') {
      if (session.mode !== 'cheek' || session.accepted || !Number.isFinite(activeMs) || activeMs < 180 || activeMs > 500 || activeMs > now - session.startedAt) throw new Error('有效捏脸量不正确。');
      session.accepted = true;
      this.ports.event({ type: 'rua', id: `cheek-${session.id}`.slice(0, 100), effectiveMs: activeMs, reason: pinchReason(session.part) }, characterId);
    } else throw new Error('这位角色这一步只接受抚摸和捏脸。');
    return this.ports.view(characterId);
  }

  /** A pull of hers ended (her page's report): the lift the first one gets from the touch brain. True when her mood moved. */
  pulled(characterId: string, report: unknown): boolean {
    if (!ID.test(characterId) || !report || typeof report !== 'object' || Array.isArray(report)) return false;
    const r = report as Record<string, unknown>;
    const ended = r.ended === 'released' || r.ended === 'broke-free' || r.ended === 'cancelled' || r.ended === 'holding' ? r.ended : null;
    const strength = Number(r.strength), heldMs = Number(r.heldMs);
    if (!ended || !Number.isFinite(strength) || !Number.isFinite(heldMs)) return false;
    const lift = touchLift({ kind: 'pull', part: null, count: 1, strength, heldMs, ended }, { fresh: true, counted: true });
    if (!lift) return false;
    try { return this.ports.lift({ id: `touch-${characterId}-${randomUUID()}`.slice(0, 160), delta: lift.delta, reason: lift.reason, context: 'neutral', keepReason: true }, characterId); } catch { return false; }
  }

  /** A click of yours on her (her page's report): the lift the first one gets from the touch brain, a run of pokes counted as one touch. */
  tapped(characterId: string, report: unknown): boolean {
    if (!ID.test(characterId) || !report || typeof report !== 'object' || Array.isArray(report)) return false;
    const part = (report as { part?: unknown }).part, now = this.ports.clock(), last = this.taps.get(characterId);
    const count = last && now - last.at < TOUCH_RESPONSE_KNOBS.mergeMs ? last.count + 1 : 1;
    this.taps.set(characterId, { at: now, count });
    const lift = touchLift({ kind: 'click', part: typeof part === 'string' ? part as never : null, count, strength: 0, heldMs: 0, ended: null }, { fresh: count === 1, counted: true });
    if (!lift) return false;
    try { return this.ports.lift({ id: `touch-${characterId}-${randomUUID()}`.slice(0, 160), delta: lift.delta, reason: lift.reason, context: 'neutral', keepReason: true }, characterId); } catch { return false; }
  }
  private readonly taps = new Map<string, { at: number; count: number }>();

  /** Her view of this second: a touch begun in another context ends here. Resolves to the view to show (made again when one ended). */
  follow(view: StageMoodView): StageMoodView {
    const context = contextOf(view);
    return context && this.end(view.characterId, context) ? this.ports.view(view.characterId) ?? view : view;
  }
  /** She left the stage: her open session ends. */
  forget(characterId: string): void { this.end(characterId, null); }
  private end(characterId: string, now: MoodContext | null): boolean {
    const session = this.sessions.get(characterId);
    if (!session || sameMoodContext(session.context, now)) return false;
    this.sessions.delete(characterId); this.ports.event({ type: 'phase', id: randomUUID(), phase: 'idle' }, characterId);
    return true;
  }
}
