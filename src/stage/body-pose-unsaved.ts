/**
 * Which rows of the body pose page hold something that is not saved (2026-12-22, the unsaved sign: src/foundation/unsaved-sign.ts).
 * The page saves one thing, the pose profile of her card, so the draft is compared with that profile (or with the untouched form when
 * there is none). Pure. The order is the order of the page's rows, without the answer box, which is never saved.
 */
import type { BodyPoseProfile } from '../../shared/stage/personalize-body';

export type BodyDraftValue = string | boolean;

export function savedBodyValues(p: BodyPoseProfile | null): BodyDraftValue[] {
  const arm = (tweak: { shoulderOffsetDegrees?: number; upperArmOffsetDegrees?: number; elbowOffsetDegrees?: number } | undefined): string[] =>
    [String(tweak?.shoulderOffsetDegrees ?? 0), String(tweak?.upperArmOffsetDegrees ?? 0), String(tweak?.elbowOffsetDegrees ?? 0)];
  return [p?.bindingId ?? '', p?.semantic ?? '', p?.label ?? '', ...arm(p?.tweak), String(p?.strength ?? 0.5),
    p?.right?.enabled ?? false, ...arm(p?.right), String(p?.right?.strength ?? 0.5),
    p?.head?.enabled ?? false, String(p?.head?.offsetDegrees ?? 0), String(p?.head?.strength ?? 0.5),
    p?.torso?.enabled ?? false, String(p?.torso?.offsetDegrees ?? 0), String(p?.torso?.strength ?? 0.5)];
}

const same = (a: BodyDraftValue, b: BodyDraftValue): boolean =>
  a === b || (typeof a === 'string' && typeof b === 'string' && a.trim() !== '' && b.trim() !== '' && Number(a) === Number(b));

/** The positions of the rows that differ from what is saved. */
export function changedBodyRows(saved: BodyPoseProfile | null, draft: readonly BodyDraftValue[]): number[] {
  const kept = savedBodyValues(saved);
  return draft.flatMap((value, at) => same(value, kept[at]!) ? [] : [at]);
}

/** Why 「确认保存并启用」 cannot be pressed, as the step still missing (authored Chinese, the page puts it through uiText); null: nothing to add. */
export function bodySaveMissing(at: { loaded: boolean; storageError: boolean; targetSupported: boolean; chosen: boolean; previewed: boolean }): string | null {
  if (!at.loaded) return null;
  if (at.storageError) return '已保存的数据读不出来，现在存不了';
  if (!at.targetSupported) return '当前模型还没有核对过的姿势，这里改的内容现在存不了';
  if (!at.chosen) return '先选好姿势、情境并填上标签，预览过才能点「确认保存并启用」';
  return at.previewed ? null : '先点「预览手选姿势」看过，才能点「确认保存并启用」';
}
