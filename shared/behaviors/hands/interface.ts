/**
 * I-087 牵手、拉钩、击掌：主机和桌宠窗口之间的话（窄的 IPC，主机这边逐字段检查）。
 *
 *  主机 → 桌宠窗口（desk:hands）：
 *   - offer：她现在伸手（用途、为什么、等多久、按心情的样子）。舞台上她的手伸向你的鼠标；点她的手就是点上了。
 *   - cancel：这次不伸了（换角色、她被藏起来、睡着了、开关关了）：舞台悄悄收回。
 *  桌宠窗口 → 主机：
 *   - handsAnswer { id, outcome }：点上了（taken）/ 没点，她自己收回（not-taken）/ 牵着时松开了（let-go）/ 被打断（interrupted）。
 *     牵手点上以后还会再来一次：松开或被打断时。拉钩、击掌点上就结束。
 *   - handsAnswer { id, back: true }（I-279）：这次伸手结束后，她的手真的收回到位了（每次伸手一次）；主机这时才把她的身体还出来。
 *   - handsAnswer { id, refused }（半个暗号）：手根本没动，和为什么：这个身体做不到（cannot）/ 这会儿不行（later：模型还没载好、正被拖着）。
 *   - handsRequest { use: 'hold' }：你的鼠标在她够得着的地方停了一会儿；要不要伸手由主机按心情决定（窗口从不自己开始）。
 *
 * 互动只认两样抽象的东西（src/senses/hand-input.ts）："你的手在哪儿"和"碰了一下"。现在来自鼠标的位置和点击；以后姿势识别的身体点
 * 也可以给同样的两样东西，这里的话一个字不用改。
 */
import { HAND_OUTCOMES, HAND_USES, HAND_WHYS, type HandOutcome, type HandStyle, type HandUse, type HandWhy } from './knobs';

export interface HandsOfferEvent {
  readonly type: 'offer';
  readonly id: string;
  readonly use: HandUse;
  readonly why: readonly HandWhy[];
  /** 伸到位以后等你多久（毫秒）。 */
  readonly waitMs: number;
  readonly style: HandStyle;
  /** 半个暗号 (half.ts): her hand stops at her own place (`low` 0..1: how much lower) and, closed, stays `closeMs` before it goes back. */
  readonly half?: HandsHalf;
}
export interface HandsHalf { readonly closeMs: number; readonly low: number; /** Closed at a parting: the raised hand waves you off before it goes back. */ readonly wave?: true }
export interface HandsCancelEvent { readonly type: 'cancel'; readonly id: string }
export type HandsEvent = HandsOfferEvent | HandsCancelEvent;

export interface HandsAnswer { readonly id: string; readonly outcome: HandOutcome }
/**
 * I-279 (2026-12-05): her hand is back at rest after a reach ended (the stage's own report, once per reach): her body is free of it now
 * (shared/behaviors/body-hold: a walk her reply asked for starts only then, "手收回，走过来").
 */
export interface HandsBack { readonly id: string; readonly back: true }
/** What the window says about a reach: how it ended, or that her hand is back. */
export type HandsReport = HandsAnswer | HandsBack | HandsRefused;
export interface HandsRequest { readonly use: 'hold' }

const ID = /^hands-[A-Za-z0-9_-]{1,40}$/u;
export const isHandsOfferId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

/** Exactly { id, outcome } with a known id shape and a closed outcome. */
export function readHandsAnswer(value: unknown): HandsAnswer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 2 || !isHandsOfferId(v.id) || !(HAND_OUTCOMES as readonly unknown[]).includes(v.outcome)) return null;
  return { id: v.id, outcome: v.outcome as HandOutcome };
}

/** 半个暗号 only, exactly { id, refused }: her hand never moved. 'cannot': this body cannot raise it; 'later': not this moment (her model still loading, a drag). */
export const HANDS_REFUSALS = ['cannot', 'later'] as const;
export type HandsRefusal = (typeof HANDS_REFUSALS)[number];
export interface HandsRefused { readonly id: string; readonly refused: HandsRefusal }
export function readHandsRefused(value: unknown): HandsRefused | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 2 && isHandsOfferId(v.id) && (HANDS_REFUSALS as readonly unknown[]).includes(v.refused) ? { id: v.id, refused: v.refused as HandsRefusal } : null;
}

/** Exactly { id, back: true } with a known id shape (I-279: her hand came back to rest). */
export function readHandsBack(value: unknown): HandsBack | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 2 && isHandsOfferId(v.id) && v.back === true ? { id: v.id, back: true } : null;
}

/** Exactly { use: 'hold' } (the only thing the window may ask about). */
export function readHandsRequest(value: unknown): HandsRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 1 && v.use === 'hold' ? { use: 'hold' } : null;
}

const unit = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
/** The companion window's check of the host's event (the preload hands it through unchanged): anything off is no event. */
export function readHandsEvent(value: unknown): HandsEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.type === 'cancel') return isHandsOfferId(v.id) ? { type: 'cancel', id: v.id } : null;
  if (v.type !== 'offer' || !isHandsOfferId(v.id) || !(HAND_USES as readonly unknown[]).includes(v.use)) return null;
  if (!Array.isArray(v.why) || v.why.length > HAND_WHYS.length || !v.why.every(w => (HAND_WHYS as readonly unknown[]).includes(w))) return null;
  if (typeof v.waitMs !== 'number' || !Number.isFinite(v.waitMs) || v.waitMs < 1000 || v.waitMs > 60_000) return null;
  const s = v.style as Record<string, unknown> | null;
  if (!s || typeof s !== 'object' || typeof s.hesitant !== 'boolean' || !unit(s.grip) || !unit(s.swing) || !unit(s.lively)
    || typeof s.squeezeBack !== 'boolean' || typeof s.sleepy !== 'boolean') return null;
  const half = v.half as Record<string, unknown> | null | undefined;
  if (half !== undefined && (!half || typeof half !== 'object' || typeof half.closeMs !== 'number' || !Number.isFinite(half.closeMs) || half.closeMs < 200 || half.closeMs > 5_000 || !unit(half.low) || (half.wave !== undefined && half.wave !== true))) return null;
  return { type: 'offer', id: v.id, use: v.use as HandUse, why: [...new Set(v.why as HandWhy[])], waitMs: v.waitMs,
    style: { hesitant: s.hesitant, grip: s.grip as number, swing: s.swing as number, lively: s.lively as number, squeezeBack: s.squeezeBack, sleepy: s.sleepy },
    ...(half ? { half: { closeMs: half.closeMs as number, low: half.low as number, ...(half.wave ? { wave: true as const } : {}) } } : {}) };
}
