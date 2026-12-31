// I-304: what she says when the answer she waited for did not come (wait.ts), asked of the model and the whole persona she talks with, not of the
// inner loop's small model. One call: who she is, how she feels, what the two of you said lately, the facts. Saying nothing is an answer like any
// other. How much she says is hers (shared/senses/sense-router.ts SENSE_LINE_TEXT_MAX: only a bound). The answer has the shape every
// line of her own on stage has ({"text": …}, parseSenseLine). Pure; the call: electron/brain/stage-chat/model.ts.
import { withSpeechLanguage } from '../../brain';
import type { CardLanguage } from '../../foundation/character-card';
import { proactiveContextText } from '../../foundation/proactive-context';
import { withoutAges, withoutMinutes } from './wait';

export interface WaitLineInput {
  readonly persona: string;
  readonly language?: string;
  readonly mood?: string;
  /** shared/foundation/proactive-context.ts proactiveChatBlock. */
  readonly recentChat?: string;
  readonly speech?: CardLanguage;
  /** The local time in words ('' : not said). */
  readonly time?: string;
  /** wait.ts waitedLine. */
  readonly waited: string;
  /** shared/behaviors/user-activity/effects.ts userActivitySentence ('' : nothing known). */
  readonly activity?: string;
}

export function waitLinePrompt(input: WaitLineInput): string {
  return withSpeechLanguage([
    input.persona.trim(),
    (input.language ?? '').trim(),
    (input.mood ?? '').trim(),
    proactiveContextText(withoutAges(input.recentChat ?? ''), input.speech),
    ['【此刻】（应用给你的事实，不是谁说的话）', ...(input.time ? [`- 现在是${input.time}。`] : []), `- ${input.waited}`, ...(input.activity ? [`- ${withoutMinutes(input.activity)}`] : [])].join('\n'),
    ['【怎么说】', '- 再说一句，或者什么都不说，都可以；说多少、怎么说，都由你定。不说时 text 留空。',
      '只输出一个 JSON 对象，只有 text 一个字段，不说时是 {"text":""}。没有其他字段、解释或代码块。'].join('\n'),
  ].filter(Boolean).join('\n\n'), input.speech);
}
