/**
 * 功能：用免费系统语音时，她的嘴也有あいうえお的口型：本机用同一个系统声音安静地再念一遍（影子），认出元音，按浏览器报的每个词对上时间（I-286 第 4 步，记录 docs/claude/2026-12-08-i286-lipsync-plan.md「第 4 步」）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 */

export interface SystemShadowKnobs {
  readonly enabled: boolean;
  readonly startLagMs: number;
  readonly horizonMs: number;
  readonly backMs: number;
  readonly reanchorMs: number;
  readonly anchorWords: number;
  readonly pumpMs: number;
}

export const SYSTEM_SHADOW: SystemShadowKnobs = Object.freeze({
  // 用户可能怎么说：用系统语音时不要那种跟着元音变的口型，还是原来那样一张一合就好
  // 怎么调：false = 关掉影子，系统语音的嘴和以前一样只打节拍（不碰隐私、不花钱，只用本机的系统语音）
  enabled: true,
  // 用户可能怎么说：用系统语音时口型总比声音晚／早一点
  // 怎么调：浏览器说"开始了"之后多少毫秒才真的出声（只管第一个词之前那一小段；之后每个词都会重新对时间）
  startLagMs: 0,
  /** Frames go out this far (ms) ahead of the sound; a moment the browser stops reporting words for longer than this falls back to the beat. */
  horizonMs: 1200,
  /** When re-timed, frames are sent again from this long (ms) behind the sound (the mouth reads a little ahead). */
  backMs: 60,
  /** A change of the gap smaller than this (ms) does not re-send what is already out. */
  reanchorMs: 8,
  /** The gap is the smallest of the last this many word readings (the browser reports words late by up to ~50 ms, never early). */
  anchorWords: 6,
  /** How often (ms) the next stretch of frames goes out while she speaks. */
  pumpMs: 250,
});

