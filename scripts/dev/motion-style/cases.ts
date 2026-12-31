// I-302 round 1: the cases the numbers, the compare page and the frame test play (pure: no node, no three.js; the browser page bundles it).
import type { PerfScript } from '../../../tests/helpers/perf-scenes';

const at = (over: Record<string, number>) => ({ shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50, ...over });
/**
 * `options` as tests/helpers/motion-style-run.ts StyleRunOptions: `none` = the stage before I-302; `on` = the switch of the new layers
 * (MOTION_STYLE_KNOBS.enabled, default off); `join` = the join's switch (MOTION_STYLE_KNOBS.join, default off since 12-19:
 * round 1's numbers were measured with it on, so the dragged cases keep it on). `label` is what the compare page shows.
 */
export const STYLE_CASES = Object.freeze({
  today: { label: '现在（没有这一轮）', options: { none: true } },
  off: { label: '开关关着，倾向没拖过（应和现在逐帧相同）', options: { on: false } },
  neutral: { label: '开关开，倾向全 50（应和现在逐帧相同）', options: { on: true, join: true, stored: at({}) } },
  lively: { label: '活泼 85', options: { on: true, join: true, stored: at({ lively: 85 }) } },
  restrained: { label: '克制 85', options: { on: true, join: true, stored: at({ restrained: 85 }) } },
  volatile: { label: '情绪起伏 85', options: { on: true, join: true, stored: at({ volatile: 85 }) } },
  clingy: { label: '黏人 85', options: { on: true, join: true, stored: at({ clingy: 85 }) } },
  // The two ends of the range: every factor at its bound (1.2 or 0.8).
  liveliest: { label: '最活泼的一端：活泼 100、情绪起伏 100、克制 0（系数到 1.2）', options: { on: true, join: true, stored: at({ lively: 100, volatile: 100, restrained: 0 }) } },
  quietest: { label: '最安静的一端：克制 100、活泼 0、情绪起伏 0（系数到 0.8）', options: { on: true, join: true, stored: at({ lively: 0, volatile: 0, restrained: 100 }) } },
  joinOnly: { label: '开关关着，活泼拖到 85（只有原来就读角色卡的那几层跟着变）', options: { on: false, join: true, stored: at({ lively: 85 }) } },
});
/** The quiet stretch and the talking stretch of MEASURE_SCENE (s), for the numbers. */
export const QUIET: [number, number] = [2.5, 9.3];
export const TALKING: [number, number] = [10, 16.2];
/**
 * 20 s: she looks at the cursor and smiles, then stays quiet for a while (her own small moves and the head's rhythm), then says two
 * sentences with four beats (the performance layer's phrases and weight shifts), then rests.
 */
export const MEASURE_SCENE: { seconds: number; script: PerfScript } = {
  seconds: 20,
  script: {
    pointer: t => t < 2 ? { x: -0.6, y: 0.15 } : t < 9 ? { x: 0.25, y: 0.1 } : { x: 0, y: 0.05 },
    shows: [{ at: 0.4, name: 'warm-smile' }],
    preparing: [[9.4, 10]], ahead: [{ at: 9.5, aheadMs: 500 }], speaking: [[10, 12.6], [13.4, 16.2]],
    beats: [{ at: 10.1, word: 'smile-warm' }, { at: 11.2, word: 'tilt' }, { at: 13.5, word: 'nod' }, { at: 14.6, word: 'laugh' }],
  },
};
