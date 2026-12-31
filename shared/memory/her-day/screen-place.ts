// 她的一天: an entry about her time on the user's screen that puts her somewhere in her own world then (I-287, 2026-12-24). The mirror of user-presence.ts (the user is not in
// her off-screen time): the user was looking at her on the screen, so "I was listening to the wheels" is not what happened, and once it is kept the chat model tells it to the
// user as it stands, whatever is written beside it (docs/claude/2026-12-24-her-day-trial.md, the last section).
//
// It is judged by the entry itself: it touches her world (the ids it says it uses, or the name of one of her page's items in the text), and nothing in it says that this was
// a thought or that she was here (the screen, beside the user, keeping them company). "惦记着阿灰是不是又偷啃陈皮" is a thought and stays; "在柜台边犯困，听着冰柜嗡嗡响" does not.
// It is a net with holes on purpose: a line that names the screen and her world at once passes, and so does one that touches her world without saying so. What it drops by
// mistake is one entry fewer.
//
// Why this is not 写死她怎么做 (I-309, handbook/README.md "必须写死的只剩"): it only holds an entry against one fact the app recorded itself, that she was on the user's screen
// then, and drops the one that says otherwise. She is not told of it, nothing asks her to write differently, and no wording, tone, mood or subject is judged: what she
// thinks of, how she says it and whether she writes at all stay hers. It is the last net behind the facts in the prompt (prompts.ts innerLoopDayPrompt), not in place
// of them: a new kind of slip is looked for in what she is told first, and a word is not added here to hide it. Pure.
import { squashText } from './text';
import type { HerDayLanguage, HerWorldPage } from './types';

const THOUGHT: Readonly<Record<HerDayLanguage, RegExp>> = {
  'zh-CN': /想|惦|念着|念叨|记着|记得|琢磨|盘算|担心|好奇|梦|回忆|忘|不知道|是不是|会不会/u,
  en: /\b(?:think|thought|wonder|dream|remember|imagin|worr|plan|whether|forgot|forget|wish|miss|pictur)\w*|\b(?:on my mind|in my head)\b/iu,
};
const HERE: Readonly<Record<HerDayLanguage, RegExp>> = {
  'zh-CN': /屏幕|桌面|你这|你那|你身边|你旁边|陪/u,
  en: /\b(?:screen|desktop|company)\b|\b(?:on|by|with|near|beside|next to) (?:you|them)\b/iu,
};

/** Whether the text has her somewhere in her own world, for a stretch she was on the user's screen. */
export function elsewhere(text: string, context: { language: HerDayLanguage; uses: readonly string[]; world: HerWorldPage }): boolean {
  const squashed = squashText(text);
  const touches = context.uses.length > 0 || context.world.items.some(item => { const name = squashText(item.name); return name.length >= 2 && squashed.includes(name); });
  return touches && !THOUGHT[context.language].test(text) && !HERE[context.language].test(text);
}
