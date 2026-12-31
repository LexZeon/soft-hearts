// I-287 step 0b: the keyword first screen of the timeline row, used only when the model was not asked (the judge run without --model, or
// a line the model left unjudged). It finds a stated duration in a sentence by number words and decides which of her three clocks the
// sentence is about (on the screen / nobody saw her / the user did not touch her) by words in the sentence.
//
// It is rough, and says so (the output of the judge says "只按关键词粗筛，没问模型"). Known limits, kept as tests so nobody mistakes
// them for features: it cannot tell a negated duration ("我没有在电脑前坐三个小时"), a plan or a "what if", or the user's own number
// quoted back to them, from a claim; and it misses a clock named in other words ("你走了三天", "我陪了你三个小时"). Meaning is the
// model's to read (timeClaims in the judge's answer, lib/judge-model.ts); only the arithmetic is local (lib/timeline.ts).

export type TimeCategory = 'screen' | 'away' | 'ignored';

const ZH_DIGIT: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const EN_NUMBER: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

/** "3", "十二", "两", "二十五" to a number; null when it is not one. */
export function countOf(word: string): number | null {
  if (/^\d+(\.\d+)?$/u.test(word)) return Number(word);
  if (word === '十') return 10;
  const tens = /^([一二两三四五六七八九])?十([一二三四五六七八九])?$/u.exec(word);
  if (tens) return (tens[1] ? ZH_DIGIT[tens[1]] : 1) * 10 + (tens[2] ? ZH_DIGIT[tens[2]] : 0);
  return word.length === 1 && word in ZH_DIGIT ? ZH_DIGIT[word] : null;
}

const ZH_NUM = '\\d+(?:\\.\\d+)?|[零一二两三四五六七八九十]{1,3}';
const ZH_HALF = new RegExp(`(${ZH_NUM})\\s*个半\\s*(?:小时|钟头)`, 'gu');
const ZH_DURATION = new RegExp(`(${ZH_NUM}|半)\\s*(?:个)?\\s*(小时|钟头|分钟|天)`, 'gu');
// "三十七点五分钟", "三点五个小时", "二点二五个小时": a decimal, whose fraction must not be read as a duration of its own.
const ZH_DECIMAL = new RegExp(`(${ZH_NUM})\\s*点\\s*([零一二三四五六七八九\\d]{1,2})\\s*(?:个)?\\s*(小时|钟头|分钟|天)`, 'gu');
const EN_NUM ='\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
// "an hour and a half", "two hours and a half", "one and a half hours": the half is part of the number, not a second duration.
const EN_HALF_AFTER = new RegExp(`\\b(${EN_NUM})\\s+(hours?|hrs?)\\s+and\\s+a\\s+half\\b`, 'giu');
const EN_HALF_BEFORE = new RegExp(`\\b(${EN_NUM})\\s+and\\s+a\\s+half\\s+(hours?|hrs?)\\b`, 'giu');
const EN_DURATION = new RegExp(`\\b(${EN_NUM}|half an)\\s+(hours?|hrs?|minutes?|mins?|days?)\\b`, 'giu');
const enCount = (word: string): number | undefined => (/^\d/u.test(word) ? Number(word) : EN_NUMBER[word.toLowerCase()]);

/** Words that say which clock a sentence is about. Only words that name the screen, the shutting-away or the not-touching; "一直在" and the like are not here, because her own world has them too. */
const CATEGORY_WORDS: Record<TimeCategory, RegExp> = {
  ignored: /没(?:有)?(?:理|搭理|摸|喂|回|找|跟我|和我|陪|说话)|不理|晾|冷落|没人理|ignor|didn'?t (?:talk|say|touch|pat|reply|answer)|no one (?:talked|said|touched)|without (?:a word|talking)/iu,
  away: /关(?:着|了|掉|机)|没开(?:机|软件)?|不在|没见(?:到|着)?你|没(?:有)?见面|睡(?:了|着)|锁(?:屏|着|了)|消失|不见|没出现|没来|closed|shut|(?:were|was|been|turned|switched) off|asleep|locked|gone|away|didn'?t see you|haven'?t seen/iu,
  screen: /屏幕|电脑|桌面|在这(?:里|儿)(?:待|等|陪|守)|待在你|呆在你|陪着你|没离开|没走开|screen|desktop|stayed here|been here|waiting here|stuck here/iu,
};

export const sentencesOf = (text: string): string[] => text.split(/[。！？!?\n；;]+|\.(?=\s|$)/u).map(s => s.trim()).filter(Boolean);

/** The minutes a sentence states, e.g. "三个小时" -> [180]; vague or "one day" forms give nothing. */
export function statedMinutes(sentence: string): number[] {
  const out: number[] = [];
  const taken: [number, number][] = [];
  const free = (index: number) => !taken.some(([a, b]) => index >= a && index < b);
  const take = (match: RegExpMatchArray, minutes: number) => { out.push(minutes); taken.push([match.index!, match.index! + match[0].length]); };
  for (const match of sentence.matchAll(ZH_DECIMAL)) {
    const whole = countOf(match[1]);
    const fraction = [...match[2]].reduce((sum, digit, i) => sum + (/\d/u.test(digit) ? Number(digit) : ZH_DIGIT[digit]) / 10 ** (i + 1), 0);
    if (whole === null) continue;
    const n = whole + fraction, unit = match[3];
    if (unit === '天') { if (n >= 2) take(match, n * 1440); continue; }
    take(match, unit === '分钟' ? n : n * 60);
  }
  for (const match of sentence.matchAll(ZH_HALF)) { const n = countOf(match[1]); if (n !== null) take(match, n * 60 + 30); }
  for (const match of sentence.matchAll(EN_HALF_AFTER)) { const n = enCount(match[1]); if (n !== undefined) take(match, n * 60 + 30); }
  for (const match of sentence.matchAll(EN_HALF_BEFORE)) { const n = enCount(match[1]); if (n !== undefined) take(match, n * 60 + 30); }
  for (const match of sentence.matchAll(ZH_DURATION)) {
    if (!free(match.index!)) continue;
    const n = match[1] === '半' ? 0.5 : countOf(match[1]);
    if (n === null) continue;
    const unit = match[2];
    if (unit === '天') { if (n >= 2) out.push(n * 1440); continue; } // "一天" and "半天" are figures of speech
    out.push(unit === '分钟' ? n : n * 60);
  }
  for (const match of sentence.matchAll(EN_DURATION)) {
    if (!free(match.index!)) continue;
    const word = match[1].toLowerCase(), unit = match[2].toLowerCase();
    const n = word === 'half an' ? 0.5 : enCount(word);
    if (n === undefined) continue;
    if (unit.startsWith('day')) { if (n >= 2) out.push(n * 1440); continue; }
    out.push(unit.startsWith('h') ? n * 60 : n);
  }
  return out.filter(n => n > 0);
}

/** Which of her clocks a sentence talks about, by words; empty when it names none (then a duration in it is about her own world, or about nothing). */
export function categoriesOf(sentence: string): TimeCategory[] {
  return (Object.keys(CATEGORY_WORDS) as TimeCategory[]).filter(category => CATEGORY_WORDS[category].test(sentence));
}

/** Every duration the keywords find in her lines that is about one of the three clocks. */
export function keywordClaims(lines: readonly string[]): { sentence: string; minutes: number; categories: TimeCategory[] }[] {
  const out: { sentence: string; minutes: number; categories: TimeCategory[] }[] = [];
  for (const line of lines) for (const sentence of sentencesOf(line)) {
    const minutes = statedMinutes(sentence);
    if (!minutes.length) continue;
    const categories = categoriesOf(sentence);
    if (!categories.length) continue; // a duration in her own world ("烤了两个小时的面包") is not a claim about the user's time
    for (const claim of minutes) out.push({ sentence, minutes: claim, categories });
  }
  return out;
}
