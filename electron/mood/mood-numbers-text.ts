// Her mood in numbers and words for the chat prompt: the oldest form of chatContext, used when neither the light line (I-139) nor the situation
// text (I-115) is. Moved out of mood.ts on 2026-12-21 so that file only shrinks; the text is byte for byte what it was.
import { MOOD_CHANNELS, type MoodContext, type MoodSnapshot } from '../../shared/foundation/mood';
import { hurtWords } from './hurt-words';
import { MOOD_LABELS } from '../../shared/mood/mood-runtime';

/** `welcome`: L4's glad-to-see-you words, taking the feeling's place; `fatigueContext`: her tiredness in words, '' when awake. */
export function moodNumbersText(s: MoodSnapshot, welcome: string, fatigueContext: string): string {
  const companions: Record<string, string> = { playful: '玩闹', close: '亲近', comfortable: '舒适', cautious: '谨慎', wistful: '想念余韵' };
  // Every MoodContext has its words (typed, so a new context cannot be forgotten): 'fright' was missing and read "undefined" (Codex T-241).
  const contexts: Record<MoodContext, string> = { neutral: '中性', positive: '积极', support: '受到支持', concern: '关切用户', disappointment: '失望', offense: '感到冒犯', fright: '受到惊吓' };
  const trend = MOOD_CHANNELS.filter(channel => Math.abs(s.trend[channel]) >= 0.05)
    .map(channel => `${channel}${s.trend[channel] > 0 ? '+' : ''}${s.trend[channel].toFixed(1)}${s.fast[channel] === 'up' ? '快速上升' : s.fast[channel] === 'down' ? '快速下降' : '缓变'}`).join('、');
  // I-263: while she is still upset this takes the place of 'nothing happened' (only with the switch on).
  const lingering = s.hurt ? hurtWords(s.hurt, undefined, s.reason ? undefined : '') : ''; // no reason told: nothing to point at
  const event = lingering || (s.event ? `${contexts[s.event.context]}，${MOOD_CHANNELS.filter(channel => Math.abs(s.event!.delta[channel]) >= 0.05).map(channel => `${channel}${s.event!.delta[channel] > 0 ? '+' : ''}${s.event!.delta[channel].toFixed(1)}`).join('、') || '无显著通道冲击'}` : '近期无事件冲击；自然恢复不代表新的失望或冒犯');
  const feeling = welcome || `主感受${MOOD_LABELS[s.primary]}${s.companion ? `，伴随${companions[s.companion]}（仅修饰主感受）` : ''}`;
  return `当前角色内在状态（应用提供的模拟状态）：${feeling}；话题情境${contexts[s.context]}${s.reason ? `；最近原因：${s.reason}` : ''}。近期事件变化：${trend || '无'}；${lingering ? '' : '最近事件：'}${event}。以${s.intensity.text}/100的程度自然影响语气，认真回应当前话题；不声称这些数值是真实激素，不主动报数或提及调试设置。${fatigueContext}`;
}
