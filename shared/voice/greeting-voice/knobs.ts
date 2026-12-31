/**
 * 功能：角色卡的开场白念不念
 *
 * 旋钮文件：能调的值都在这里（handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 生成，别手改那张表）。
 * 百炼和 Drama 3 按字数收费。开场白这一句只送去名单里的收费声音（只对 Drama 3 点了头，百炼没有问过）。
 * 不在名单里的收费声音：开场白照样显示、留在页面上，不送去合成，不换别的声音念，不弹提示。乐器声和系统声音照常念。
 * 名单里的也一样守着：本月上限用完、音量拉到 0、同一段对话里已经念过，都只显示不念。
 * 判断在主机（electron/voice/greeting-voice.ts）。公开发布的那一份在导出时写成空名单（那里的人没有被问过），收费声音都不念开场白。
 */
import type { TtsProvider } from '../../foundation/tts-config';

export const GREETING_VOICE_KNOBS: { readonly paidVoices: readonly TtsProvider[] } = Object.freeze({
  // 用户可能怎么说：开场白也用百炼念出来／开场白怎么不出声／开场白别花钱
  // 怎么调：开场白可以用哪几种收费声音念，按字数收费（'fish' = Drama 3，'bailian' = 百炼）；空名单 = 收费声音都不念、不花钱。加一种就是多花一笔钱，用户对那一种明确同意了才加
  paidVoices: Object.freeze([] as const),
});
