// I-137: how a sense card reads, and what its tap came to (split out of chat-settings.ts for its size, 2026-12-28; what it says is as it was).
import { uiCopy } from '../../shared/foundation/ui-language';
import type { ChatSettingCardState, ChatSettingCardView } from '../../shared/brain/chat-settings';
import type { AgentCallResult, PerceptionFacts } from '../safety';
import { senseAppliedMessage, senseChoice, type SenseCardSpec, type SenseOutcome, type SenseProposal, type SenseValue } from '../senses';

/** The card for one sense, and which choice stands for which value. */
export function senseCardView({ spec, value: proposed, options, reason }: SenseProposal, perception: PerceptionFacts, proposalId: string, replyId: string): { card: ChatSettingCardView; values: Map<string, SenseValue> } {
  const values = new Map<string, SenseValue>();
  const choices = options.map((value, index) => {
    const choiceId = `c${index}`;
    values.set(choiceId, value);
    return { choiceId, label: uiCopy(senseChoice(spec, value).label), proposed: value === proposed, current: spec.satisfied(perception, value) };
  });
  return { values, card: { kind: 'chat-setting-card', version: 1, proposalId, replyId, settingId: spec.id, label: uiCopy(spec.label),
    current: uiCopy(spec.state(perception)), proposed: uiCopy(senseChoice(spec, proposed).label), reason, confirm: false,
    choices, state: 'open', detail: uiCopy(senseChoice(spec, proposed).detail) } };
}

export function senseResult(spec: SenseCardSpec, value: SenseValue, result: AgentCallResult): { state: ChatSettingCardState; message: string } {
  if (!result.ok) return { state: 'failed', message: uiCopy('没有切换：{0}', uiCopy(result.error.message.slice(0, 120))) };
  const outcome = result.result as Partial<SenseOutcome> | null;
  if (outcome?.after !== true) return { state: 'failed', message: uiCopy(value === 'off' ? '没有关掉{0}，请到设置里关。' : '没有打开{0}：可能缺少需要的组件，桌宠上会有说明。', uiCopy(spec.label)) };
  if (outcome.before === true) return { state: 'unchanged', message: uiCopy('「{0}」本来就是{1}，没有变化。', uiCopy(spec.label), uiCopy(senseChoice(spec, value).label)) };
  return { state: 'applied', message: senseAppliedMessage(spec, value) };
}
