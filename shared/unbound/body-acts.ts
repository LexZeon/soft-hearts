/**
 * I-128 (docs/claude/2026-12-22-i128-body-words.md): what her figure tells the host after a body word of her reply (⟦spin⟧, ⟦point 80% 30%⟧),
 * and what comes of it. The page only reports; the host (electron/unbound/body-acts.ts) turns it into small mood moments
 * (shared/foundation/mood-moments.ts body-*) and one plain fact for her next turn. Names and a yes / no only, never her words.
 */
export const BODY_ACTS = ['spin', 'point'] as const;
export type BodyAct = typeof BODY_ACTS[number];
/** `done`: she did it (the turn ended, or her hand was up at the spot); false: she could not start it (walking, a foot off the floor). */
export interface BodyActReport {
  bodyAct: BodyAct; done: boolean;
  /** Where she stands after a turn (m on her floor): a turn may end a little nearer to you, and the host keeps her place. */
  place?: { xM: number; depthM: number };
  /** Only with `place`: a walk was asked while she turned and she goes on from there, so it is not a place she stays at (the walk's own is kept). */
  onward?: true;
  /** Only with `done: false`: this model cannot do it at all (no leg IK, no usable arm), not just not now. */
  never?: true;
}

/** Exactly these keys, or null (another kind of report). */
export function parseBodyActReport(value: unknown): BodyActReport | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(k => k !== 'bodyAct' && k !== 'done' && k !== 'place' && k !== 'never' && k !== 'onward') || !(BODY_ACTS as readonly unknown[]).includes(v.bodyAct) || typeof v.done !== 'boolean') return null;
  if (v.never !== undefined && (v.never !== true || v.done)) return null;
  if (v.onward !== undefined && (v.onward !== true || v.place === undefined)) return null;
  if (v.place === undefined) return { bodyAct: v.bodyAct as BodyAct, done: v.done, ...(v.never ? { never: true } : {}) };
  const at = v.place as Record<string, unknown> | null;
  if (!at || typeof at !== 'object' || !Number.isFinite(at.xM) || !Number.isFinite(at.depthM) || v.bodyAct !== 'spin' || !v.done) return null;
  return { bodyAct: 'spin', done: true, place: { xM: at.xM as number, depthM: at.depthM as number }, ...(v.onward ? { onward: true } : {}) };
}

export interface BodyActHappened { bodyAct: BodyAct; done: boolean; never?: true; at: number }
/** One fact for her next turn ('' for none): the mark in her history only says she wanted to. */
export function bodyActLine(item: BodyActHappened | null): string {
  if (!item) return '';
  const what = item.bodyAct === 'spin' ? '转一圈' : '指屏幕上的一处';
  if (!item.done && item.never) return `你刚才想${what}，这个身体做不了，没做成。`;
  return item.done ? `你刚才真的给用户${item.bodyAct === 'spin' ? '转了一圈' : '指了屏幕上的一处'}。` : `你刚才想${what}，身子当时正动着，没做成，有点窘。`;
}
