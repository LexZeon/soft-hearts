// The line that says why another voice speaks (VoicePlan.notice), in the page language: the English line with an English interface, else the Chinese one.
// The voice panel's hint and the bell line both take it from here, so neither can show Chinese on the English page (Codex T-1837).
import type { VoicePlan } from '../foundation/tts-config';

export function planNoticeText(plan: Pick<VoicePlan, 'notice' | 'noticeEn'> | undefined, language: string): string {
  return (language === 'en' ? plan?.noticeEn : undefined) ?? plan?.notice ?? '';
}
