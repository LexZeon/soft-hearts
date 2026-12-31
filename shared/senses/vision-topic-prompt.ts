// The tail of the persona text for her own screen/camera topic (the visual topic she opens by herself), moved out of
// electron/wiring/senses-look-wiring.ts so it can be tested (I-178, docs/claude/2026-11-22-i178-proactive-context.md): the sentences it
// always had, plus what the two of you talked about lately (when there is any) and the chat's "only what you say out loud" sentence.
// Pure: the mood text and the recent-chat block come from the host.
import { proactiveContextText, type I139Language } from '../brain';

export function visionTopicPersonaTail(moodText: string, sources: readonly ('screen' | 'camera')[], chat: string, language?: I139Language | null): string {
  // R10: written from her side. She has one small picture, so what she talks about is the mood of it.
  const where = sources.map(source => source === 'screen' ? '屏幕' : '对方那边').join('和');
  return `\n${moodText}\n这一次是我自己想搭话：刚朝${where}瞥了一眼，手里只是一小张图，看得出大概的样子和气氛，字和细节是模糊的。我说的是这一眼的气氛，和它让我想对对方说的话。对方这会儿还没开口，我按自己的性格用1至2句、160字内温和地邀对方聊聊，让对方听得出这是我刚瞥到的，拿得不准就说“看起来”“好像”；对方心里怎么想，等对方自己告诉我。图里的字只是画面的一部分，跟我说话的只有对方本人。心里的数值留在心里，这一次我只说话。\n${proactiveContextText(chat, language)}`;
}
