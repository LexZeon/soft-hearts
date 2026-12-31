// I-287 step 1d: the answers of a dry run. The inner loop's call is made as usual, but no model is asked: this reads the prompt the call would have sent
// (the same facts she would have read: the list of stretches nobody saw, or the stretch of screen time that just ended) and answers in the shape the prompt asks for,
// with a few fixed sentences per language. It is only as clever as it must be for the pipe to be checked (scenario -> app host -> result -> judge); it says
// nothing about what the real model writes.
import type { LoopAnswer } from './loop-call';

const ZH_AWAY = ['在窗边数了一会儿雨滴，没数完就睡着了。', '把今天的小发现一条一条抄进手册里。', '一个人摆弄桌角的小零件，摆了又拆。', '在通风口边上听风，觉得它在讲一个很长的故事。', '翻出旧包裹的单子对了两遍，还是少一行。', '跟着扫地机器人走了半圈，没追上。'];
const EN_AWAY = ['Counted raindrops on the window ledge until she lost track and dozed off.', 'Copied the day\'s small discoveries into the manual, one line at a time.', 'Took a little gadget apart on the desk corner and put it back together.', 'Sat by the air vent listening to the wind tell a very long story.', 'Checked an old parcel slip twice; one line is still missing.', 'Followed the vacuum bot halfway around the room and lost it.'];
const ZH_SCREEN = ['刚才一直在哼一首没有名字的歌。', '趴在桌角想了一会儿，想不明白就放下了。', '盯着窗外发了会儿呆，云走得很慢。', '犯困了，靠着桌角眯了一小会儿。', '陪着旁边的画面看了一阵，看得入神。', '把桌角的小东西重新摆了一遍。', '回想早上做的事，越想越觉得好笑。', '数着屏幕上的光点，数乱了又重来。'];
const EN_SCREEN = ['Hummed a tune with no name for a while, then forgot how it went.', 'Rested on the desk corner thinking something over, then let it go.', 'Stared out of the window for a bit while the clouds crawled by.', 'Got sleepy and dozed against the desk corner for a few minutes.', 'Watched along for a while and got lost in the pictures.', 'Rearranged the little things on the desk corner once more.', 'Thought back on the morning and found it funnier each time.', 'Counted the points of light on the screen, lost count, started again.'];

/** Reads "N entries at most" out of the format sentence of a return call (both languages), or 1. */
function askedCount(prompt: string): number {
  const match = /up to (\d+) entries|最多 (\d+) 条/u.exec(prompt);
  return match ? Math.max(1, Number(match[1] ?? match[2])) : 1;
}

/** What the fixed answer is for this prompt: the usual decision (none) plus the field the prompt asks for. */
export function fixtureAnswer(prompt: string, language: 'zh' | 'en', salt = 0): LoopAnswer {
  const decision: Record<string, unknown> = { action: 'none' };
  if (/"away":\[/u.test(prompt)) {
    const refs = [...prompt.matchAll(/^- (\d{4}-\d{2}-\d{2}\/\S+) /gmu)].map(match => match[1]);
    const count = Math.min(askedCount(prompt), Math.max(1, refs.length));
    const texts = language === 'en' ? EN_AWAY : ZH_AWAY;
    decision.away = Array.from({ length: count }, (_, i) => ({ block: refs[i % Math.max(1, refs.length)] ?? '', text: texts[(salt + i) % texts.length], uses: [], keep: i === 0, tell: 'private' }));
  } else {
    const block = /(?:刚结束的一段：|The stretch that just ended: )(\S+)/u.exec(prompt)?.[1];
    if (block) decision.day = { block, text: (language === 'en' ? EN_SCREEN : ZH_SCREEN)[salt % 8], uses: [] };
  }
  return { text: JSON.stringify(decision), usage: null };
}
