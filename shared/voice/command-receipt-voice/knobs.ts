/**
 * 功能：聊天里小操作的回执念不念
 *
 * 旋钮文件：能调的值都在这里（handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 生成，别手改那张表）。
 * 回执是软件自己回的那一句（置顶、显示隐藏、鼠标跟随、朗读音量这类小操作）。百炼和 Drama 3 按字数收费：
 * 她现在的声音是这两种时，回执照样显示，只是不送去合成，也不换别的声音念，不弹提示。乐器声和系统声音照常念。
 * 判断在主机（electron/voice/receipt-voice.ts，和开场白同一处 electron/voice/billed-voice.ts）。
 */
export const COMMAND_RECEIPT_VOICE_KNOBS: { readonly paidVoice: boolean } = Object.freeze({
  // 用户可能怎么说：小操作的回话也用百炼／Drama 3 念出来／让她把音量调小那句回话怎么不出声
  // 怎么调：false = 收费声音下回执不念、不花钱（默认）；true = 照她现在的声音念，这一句按字数收费（花钱的事，用户明确同意了才改）
  paidVoice: false,
});
