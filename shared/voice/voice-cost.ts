// What a voice costs, in one set of words: the agent channel's dialogs and the control window say the same (DeepSeek review c638 item 9: importing a
// card with a paid voice in the control window said nothing). Pure. `say` translates for a window; the channel's dialogs stay in Chinese as they were.
import type { TtsProvider } from '../foundation/tts-config';
import { FISH_LIST_USD_PER_MILLION_BYTES, FISH_PROMO_END_MS, fishUsdPerMillionBytes } from './fish-voice';

export const isPaidProvider = (provider: TtsProvider): boolean => provider === 'bailian' || provider === 'fish';

/** Fills {0}, {1}… (uiText's and t's own form), without a translation. */
const plain = (source: string, ...values: readonly unknown[]): string => source.replace(/\{(\d+)\}/gu, (_, index: string) => String(values[Number(index)]));

/** The line both import dialogs carry: importing itself spends nothing, her reading does, once she is the current one. */
export const IMPORTED_VOICE_COST = '卡里如果写着百炼或 Drama 3 的声音，换到她以后每读一句都会用你的账号计费。';

/** What each voice costs, in the control window's words (「Drama 3 语音」's introduction, the voice_provider choice). */
export function voiceCostLine(provider: TtsProvider, at: Date, say: (source: string, ...values: readonly unknown[]) => string = plain): string {
  if (provider === 'bailian') return say('百炼按次付费：她每读一句，都会用你的百炼账号产生一次费用。朗读的文字会发给百炼。');
  if (provider === 'instrument') return say('她自己的乐器声免费：这台电脑上现合成，不念字，文字不离开这台电脑。');
  if (provider !== 'fish') return say('系统声音免费，读的文字不离开这台电脑。');
  return at.getTime() < FISH_PROMO_END_MS
    ? say('Drama 3 按字节付费：她每读一句，按这句的字节数用你的 Fish Audio 账号计费，现在每百万字节约 {0} 美元（11 月 30 日之后约 {1} 美元），一个汉字约 3 字节。朗读的文字会发给 Fish Audio。', fishUsdPerMillionBytes(at), FISH_LIST_USD_PER_MILLION_BYTES)
    : say('Drama 3 按字节付费：她每读一句，按这句的字节数用你的 Fish Audio 账号计费，现在每百万字节约 {0} 美元，一个汉字约 3 字节。朗读的文字会发给 Fish Audio。', fishUsdPerMillionBytes(at));
}
