/**
 * 功能：长朗读和喂零食暂停后，她的口型数据跟着声音的时间走（I-286 后续，记录 docs/claude/2026-12-08-i286-lipsync-plan.md「长朗读和暂停后的对时」）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 云端语音的声音比播得快（约 2.5 倍）到达，播放器到一块排一块，排得越来越靠前。口型数据（响度、元音帧）不再一到就全发给嘴和脸，
 * 而是在发送方按声音的时间留着，只发 HORIZON_MS 以内要播的，其余随播放推进按时放出；喂零食暂停时让嘴和脸丢掉还没播的，
 * 继续时按新的时间重发（src/voice/face-timeline/）。
 */

export const FACE_TIMELINE = Object.freeze({
  // 用户可能怎么说：很长的朗读，后半程她的嘴不跟声音了，只是一张一合
  // 怎么调：口型数据最多提前多少毫秒发给嘴和脸（20000 = 20 秒；接收方最多能存约 80 秒、收提示的上限 60 秒，所以别超过 40000；太小则每块都要等定时器放出）
  horizonMs: 20_000,
  /** A timer that fires lets out everything starting within the horizon plus this much (ms), so a reading wakes it about once a second, not per chunk. */
  batchMs: 1_000,
  /** Sent data whose sound ended this long ago (ms) is let go: it can no longer be sent again after a pause (what is before a cut has played). */
  keepMs: 2_000,
  /**
   * A release timer can wake late (a hidden window's timers are throttled to a second, sometimes tens of seconds). The receivers' checker
   * refuses a cue whose first sample is more than 1000 ms in the past (shared/voice/speech-face-cue.ts). What is older than this is cut
   * down to the part still to be heard, and a cue whose sound has fully passed is dropped. Keep it at or under the checker's own 1000.
   */
  lateGraceMs: 1_000,
});
