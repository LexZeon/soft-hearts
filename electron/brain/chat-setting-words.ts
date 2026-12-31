// The words of the chat settings card (electron/brain/chat-settings.ts). The card is only ever shown to the user, so everything here is in the
// interface language; ids, values, what she is told and what the external agent reads stay as written. What the model wrote (the reason) is left alone.
import { AGENT_SETTING_STATE_LABELS, type AgentSettingSpec, type AgentSettingValue } from '../../shared/safety';
import { uiCopy, uiCopyIn } from '../../shared/foundation/ui-language';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';

/** 关闭 is “Off” as a setting's value, not the “Close” of a button. */
const valueWord = (word: string): string => uiCopyIn('设置值', word);

export function settingValueLabel(spec: AgentSettingSpec, value: AgentSettingValue | null): string {
  if (value === null) return valueWord('未知');
  if (spec.kind === 'number') {
    const preset = spec.presets.find(item => item.value === value);
    return preset ? uiCopy(preset.label) : uiCopy(`{0}${spec.unit}`, value);
  }
  return valueWord(spec.choices.find(choice => choice.value === value)?.label ?? AGENT_SETTING_STATE_LABELS[String(value)] ?? String(value));
}

/** I-025: how the card names the state it is in now, where that reads differently from its button (local_asr: 还没下载 / 已下载). */
export function currentValueLabel(spec: AgentSettingSpec, value: AgentSettingValue | null): string {
  const state = AGENT_SETTING_STATE_LABELS[`${spec.id}:${String(value)}`];
  return state ? valueWord(state) : settingValueLabel(spec, value);
}

/** The card's receipt after a tap applied; a download and the microphone say what happens next. */
export function appliedMessage(spec: AgentSettingSpec, value: AgentSettingValue, label = uiCopy(spec.label)): string {
  if (spec.id === 'local_asr' && value === 'installed')
    return uiCopy('由 {0} 操作：已开始下载本机语音识别，进度在设置「声音与感知 → 语音输入」里。下好以后跟她说“打开语音输入”就行。', ASSISTANT_NAME);
  if (spec.id === 'voice_input' && value === true) return uiCopy('由 {0} 操作：已打开语音输入（麦克风）。想关的时候跟她说，或者在设置里关。', ASSISTANT_NAME);
  if (spec.id === 'voice_call') return value === true ? uiCopy('由 {0} 操作：通话开始了，直接说话就行（不用按 T）。想挂的时候点「挂断」，或者跟她说。', ASSISTANT_NAME)
    : uiCopy('由 {0} 操作：已挂断。', ASSISTANT_NAME);
  return uiCopy('由 {0} 操作：已把「{1}」改为 {2}。随时可以在设置里改回。', ASSISTANT_NAME, label, settingValueLabel(spec, value));
}

/** What the user said is between two steps: the card says which one it is. */
export function nearWords(spec: AgentSettingSpec, { near, value }: { near?: unknown; value?: unknown }): string {
  const plain = (step: unknown) => uiCopy(`{0}${spec.kind === 'number' ? spec.unit : ''}`, String(step));
  return uiCopy('没有正好 {0} 这一档，取最近的 {1}。', plain(near), plain(value));
}
