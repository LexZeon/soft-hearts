/**
 * Why a hand of this model cannot wave or make a sign while she talks, one plain sentence per reason (2026-12-22). The reason is the arm
 * layer's own (shared/unbound/arm-ability.ts HandMissingReason, decided by src/unbound/arm-finger-roots.ts); here it only gets words.
 * The check-up page shows them beside 「能做手势」 (ModelCapabilityPanel). "While she talks" because the chat wave motion clip and 试一下
 * do not follow this layer (DeepSeek c605 4.2).
 */
import { uiText, uiTemplate } from '../foundation/ui-language';
import type { ArmAbilityReport, HandMissingReason } from '../../shared/unbound';

const SENTENCES: Readonly<Record<HandMissingReason, (hand: string) => string>> = Object.freeze({
  'no-arm-chain': hand => uiTemplate`${hand}没认全肩膀、手肘和手腕，所以她说话时这只手抬不起来。`,
  'no-finger-roots': hand => uiTemplate`${hand}没找到食指和小指的根部，所以她说话时这只手挥不了、比不了手势。`,
  'finger-roots-incomplete': hand => uiTemplate`${hand}食指和小指的根部只找到一个，所以她说话时这只手挥不了、比不了手势。`,
  'finger-names-unclear': hand => uiTemplate`${hand}有手指或手腕的名字分不清是哪一个，所以她说话时这只手挥不了、比不了手势。`,
  'finger-numbering-unreadable': hand => uiTemplate`${hand}手指一节一节的先后读不出来，所以她说话时这只手挥不了、比不了手势。`,
  'nonstandard-chain': hand => uiTemplate`${hand}从胳膊到手指的接法和常见模型不一样，所以她说话时这只手挥不了、比不了手势。`,
});

/** The sentences for this report ('' when both hands were built or nothing was reported): the right hand first, as the row above says it. */
export function handMissingWords(report: ArmAbilityReport | null | undefined): string[] {
  const right = report?.missing?.right, left = report?.missing?.left;
  return [...(right ? [SENTENCES[right](uiText('右手'))] : []), ...(left ? [SENTENCES[left](uiText('左手'))] : [])];
}
