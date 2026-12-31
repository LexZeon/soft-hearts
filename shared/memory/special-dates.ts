// The dates the user told her (their birthday, an anniversary of the two of them), read from the profile's entry texts: a text says whose day
// it is right next to the word, so that is what is read ("我姐姐的生日", "Anna's birthday", "母の誕生日" are not the user's). Never a guess: a
// text without a clear month and day, or whose owner is not clearly the user, yields nothing. Pure: no disk, no model, no clock.
// Used by shared/memory/keepsake.ts, special-day.ts and the archive page. docs/claude/2026-12-24-audit-c637-638-recall.md (15).

export type SpecialKind = 'birthday' | 'anniversary';
export interface SpecialDate { kind: SpecialKind; month: number; day: number; label: string }

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const validDay = (month: number, day: number) => Number.isInteger(month) && Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
const LABEL: Readonly<Record<SpecialKind, string>> = { birthday: '生日', anniversary: '纪念日' };

/** Somebody else is spoken of: a bare "生日 5月20日" beside these words is not taken as the user's, and no anniversary is taken as theirs with her. */
const OTHERS = /朋友|友達|友だち|同事|同学|同僚|室友|闺蜜|邻居|老师|先生|老板|妈|爸|父|(?<![字酵])母|家人|孩子|子ども|女儿|儿子|娘|息子|老婆|老公|对象|男友|女友|别人|姐|妹|哥(?![特本伦斯])|弟|姉|兄|爷|(?<![牛酸豆])奶(?![茶油酪粉昔])|外公|外婆|姥|祖先|叔(?!本)|伯|舅|姨|姑|(?<![吉其])他|她|彼|\b(?:\w*friend|mom|mum|mother|dad|father|parents?|sister|brother|sibling|son|daughter|kids?|child|wife|husband|partner|aunt|uncle|cousin|nephew|niece|grand\w+|colleague|co-?worker|boss|teacher|roommate|neighbou?r|his|her|hers|their|theirs|he|she|they)\b/iu;
/** A lunar date is another day every year. */
const LUNAR = /农历|農曆|阴历|陰曆|旧历|旧暦|lunar/iu;

const SOLAR = /阳历|陽曆|公历|新历|西历/u;

// ---- Chinese and Japanese: "…月…日" on either side of the word ----
const YEAR = '(?:(?:19|20)?\\d{2}年\\s*)?';
const MONTH_DAY = '(0?[1-9]|1[0-2])月\\s*(0?[1-9]|[12]\\d|3[01])[日号號]';
/** "5月2日前后", "5月2日之前" are not that day. */
const EXACT = '(?!\\s*(?:之?[前后後]|以前|以后|以後|左右|的[前后後]|附近|ごろ|頃))';
/** What may stand between the word and its date. */
const LINK = '(?:[\\s:：,，、=~～()（）\\-—]|的|是|在|为|就|也|都|当然|正好|刚好|恰好|其实|定在|写的|每年|阳历|陽曆|公历|新历|西历|毎年|日期|日子|那天|は|が|って|の日|呢|啦|呀|哦|嘛|哈)';
const DAY_WORD: Readonly<Record<SpecialKind, string>> = { birthday: '(?:生日|誕生日|诞生日|生辰)', anniversary: '(?:纪念日|紀念日|記念日|[周週]年)' };
/** Words before the day word that say nothing about whose day it is. A number is read digit by digit: as "one or more" a long row of digits would hold the app. */
const MODIFIER = /(?:真正|真实|实际上?|阳历|陽曆|公历|新历|西历|(?:身份[证證]|身分[证證]|证件|證件|护照|護照|户口[本簿]?|戶口[本簿]?)上?|今年|每年|过|本当|結婚|结婚|恋爱|恋愛|在一起|相识|认识|相遇|交往|付き合い|付き合って|付き合った|出会った|出会い|见面|見面|第?一次|初次|今天|明天|后天|第?[一二三四五六七八九十两\d]|的|の|お|\s)+$/u;
const LEAD = /^(?:[\s,，、:：]|帮我|幫我|帮忙|记一下|記一下|记下|别忘了|別忘了|请|是|就|也|都|正好|刚好|恰好|は|が|记得|请记住|记住|其实|对了|那个|嗯|还有|而且|然后|但|那)+/u;
const OWN: Readonly<Record<SpecialKind, RegExp>> = {
  birthday: /(?:我|俺|咱|本人|用户|私|わたし|わたくし|あたし|僕|ぼく|俺|おれ|オレ|ユーザー)(?:自己|自身|自分)?$|^(?:自己|自分)$/u,
  anniversary: /(?:(?:我们|咱们|我們|咱們)(?:俩|倆|两个人?|两人|兩個人?)?|我俩|咱俩|我倆|你我|(?:^|我|咱)(?:和|跟|与|與)(?:你|妳)|你(?:和|跟|与|與)我|我|咱|(?:私|僕|俺)と(?:あなた|君|きみ)|(?:あなた|君|きみ)と(?:私|僕|俺)|私たち|僕たち|僕ら|俺たち|二人|ふたり|私)$/u,
};

type Owner = 'user' | 'unsaid' | 'other';
/** What may hang after the owner when the date stands between it and the word ("我是1998年5月1日生日"). */
const TRAILING = new RegExp(`(?:${LINK}|(?:19|20)?\\d{2}年)+$`, 'u');
/** Whose day it is, from the words right before the day word (in the same clause). */
function ownerOf(before: string, kind: SpecialKind): Owner {
  const who = before.replace(MODIFIER, '').replace(LEAD, '').replace(MODIFIER, '');
  return !who ? 'unsaid' : OWN[kind].test(who) ? 'user' : 'other';
}

interface Found { month: number; day: number; owner: Owner; at: number; end: number }
function eastAsian(text: string, kind: SpecialKind): Found[] {
  const word = DAY_WORD[kind], found: Found[] = [], taken = new Set<number>();
  // "我的生日是（1998年）3月5日": the owner is what stands before the word, back to the last break.
  for (const match of text.matchAll(new RegExp(`${word}(${LINK}*)${YEAR}(${MONTH_DAY})`, 'gu'))) {
    const at = match.index + match[0].length - match[2]!.length;
    taken.add(at);
    if (!new RegExp(`^${MONTH_DAY}${EXACT}`, 'u').test(text.slice(at))) continue;
    const before = text.slice(0, match.index).split(/[。；;，,！!？?\n、：:]/u).at(-1)!;
    found.push({ month: Number(match[3]), day: Number(match[4]), owner: ownerOf(before.replace(new RegExp(`^.*${MONTH_DAY}`, 'u'), ''), kind), at: match.index, end: match.index + match[0].length });
  }
  // "3月5日是我的生日": the owner is what stands between them.
  for (const match of text.matchAll(new RegExp(`(${MONTH_DAY}${EXACT})([^，,。；;！!？?\\n]{0,16}?)${word}`, 'gu'))) {
    if (taken.has(match.index)) continue;
    let owner = ownerOf(match[4]!, kind);
    // Nothing between them: the owner, if any, was named before the date.
    if (owner === 'unsaid') owner = ownerOf(text.slice(0, match.index).split(/[。；;，,！!？?\n、：:（()）]/u).at(-1)!.replace(TRAILING, ''), kind);
    found.push({ month: Number(match[2]), day: Number(match[3]), owner, at: match.index, end: match.index + match[0].length });
  }
  return found;
}

// ---- English: "my birthday is May 1", "May 1 is my birthday", "Birthday: 1 May" ----
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAME = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY_NUMBER = '([12]\\d|3[01]|0?[1-9])(?:st|nd|rd|th)?\\b';
const ENGLISH_DATE = `(?:(${MONTH_NAME})\\s+(?:the\\s+)?${DAY_NUMBER}|${DAY_NUMBER}\\s+(?:of\\s+)?(${MONTH_NAME})(?![a-z]))`;
const ENGLISH_LINK = "(?:[\\s:,=()-]|'s|\\b(?:is|was|falls|comes|on|the|always|actually|each|every|year|date)\\b)";
const ENGLISH_OWNER = "\\b(?:my|our|the user's|user's|his|her|their|your|[a-z]+(?:'s|s'))";
const ENGLISH_WORD: Readonly<Record<SpecialKind, string>> = {
  birthday: '(?:(?:own|real|actual)\\s+)?(?:birthday|b-?day|date of birth)\\b',
  anniversary: '(?:(?:wedding|dating|first|second|third|[\\w-]*year)\\s+)*anniversary\\b',
};
const ENGLISH_OWN: Readonly<Record<SpecialKind, RegExp>> = { birthday: /^(?:my|the user's|user's)$/iu, anniversary: /^(?:my|our)$/iu };

function english(text: string, kind: SpecialKind): Found[] {
  const found: Found[] = [], taken = new Set<number>(), opensAt = (at: number) => !/[a-z\p{Script=Han}\p{Script=Kana}]/iu.test(text.slice(0, at).split(/[.;!?\n。；！？]/u).at(-1)!), subject = `(?:(${ENGLISH_OWNER})\\s+)?${ENGLISH_WORD[kind]}`;
  const read = (match: RegExpMatchArray, from: number): Pick<Found, 'month' | 'day'> => ({ month: MONTHS.indexOf((match[from] ?? match[from + 3])!.slice(0, 3).toLowerCase()) + 1, day: Number(match[from + 1] ?? match[from + 2]) });
  // No owner named: only where the text itself begins with the word ("Birthday: May 1").
  const owner = (name: string | undefined, opens: boolean): Owner => name ? (ENGLISH_OWN[kind].test(name) ? 'user' : 'other') : opens ? 'unsaid' : 'other';
  for (const match of text.matchAll(new RegExp(`${subject}(${ENGLISH_LINK}*)(${ENGLISH_DATE})`, 'giu'))) {
    taken.add(match.index + match[0].length - match[3]!.length);
    found.push({ ...read(match, 4), owner: owner(match[1], opensAt(match.index)), at: match.index, end: match.index + match[0].length });
  }
  for (const match of text.matchAll(new RegExp(`(${ENGLISH_DATE})(?:,?\\s*(?:19|20)\\d{2})?${ENGLISH_LINK}*${subject}`, 'giu')))
    if (!taken.has(match.index)) found.push({ ...read(match, 2), owner: owner(match[6], opensAt(match.index)), at: match.index, end: match.index + match[0].length });
  return found;
}

/** Only the calendar needs chronological order. Never reorder the portrait or the gift writer's points. */
export interface CalendarEntry { text: string; kind: string; updatedAt?: number }
export function calendarTexts(entries: readonly CalendarEntry[]): string[] {
  const stamp = (value?: number) => value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const when = (e: CalendarEntry) => stamp(e.updatedAt);
  return entries.filter(entry => entry.kind !== 'pending_inference').sort((a, b) => when(a) - when(b)).slice(-400).map(entry => entry.text);
}

// Look only around this mention: "我的生日是3月15日，不过身份证生日是3月5日" has one birthday and one date on a card.
// A date on a card is kept as the last resort: with nothing else said, it is the only birthday there is.
const DOCUMENT = /身份[证證]|身分[证證]|证件|證件|户口|戶口|护照|護照|身分証|パスポート|\b(?:passport|id card|birth certificate)\b/iu;
// "（身份证）", "on my passport" say where the date stands. "（身份证上也是）", "（身份证写错了）" say something about the card: the date is the user's own.
const ON_DOCUMENT = new RegExp(`^[\\s（(]*(?:(?:on|in|per)\\s+)?(?:(?:我的?|my|the)\\s*)?(?:${DOCUMENT.source})(?:上(?:写)?的?)?(?:生日|日期)?\\s*(?:[）)]|$)`, 'iu');
function onDocument(text: string, at: number, end: number): boolean {
  const before = text.slice(0, at).split(/[。；;，,！!？?\n、]|生日|生辰|\bbirthday\b/iu).at(-1)!;
  return DOCUMENT.test(before + text.slice(at, end)) || ON_DOCUMENT.test(text.slice(end).split(/[。；;，,！!？?\n、]/u)[0]!);
}

function otherOccasion(text: string, at: number, end: number): boolean {
  const mention = text.slice(at, end), after = text.slice(end);
  // Only a birthday word at the end of this match can introduce a party. A later gift is a different mention.
  return (/(?:生日|生辰)$/u.test(mention) && /^\s*(?:的|の)?\s*(?:会|會|聚会|聚會|派对|派對|晚宴|宴|趴|礼物|禮物|パーティー)/u.test(after))
    || (/\b(?:birthday|b-?day)$/iu.test(mention) && /^\s+(?:party|gift|dinner)\b/iu.test(after));
}

/** Entries arrive oldest first. The user's own birthday goes before a bare shorthand, and that before a date on a card. Each anniversary keeps its own key. */
export function parseSpecialDates(texts: readonly string[] | null | undefined): SpecialDate[] {
  const found = new Map<string, SpecialDate>();
  let sure = -1; // 2 = the user's own, 1 = a bare shorthand, 0 = a date on a card
  for (const raw of (texts ?? []).slice(0, 400)) {
    if (typeof raw !== 'string' || raw.length > 400) continue;
    let text = raw.normalize('NFKC').replace(/[‘’]/gu, "'");
    // A lunar day is left out; where the text also says which one is the solar day, that one is still read.
    if (LUNAR.test(text)) { if (!SOLAR.test(text)) continue; text = text.split(/[。；;，,！!？?\n]/u).filter(clause => !LUNAR.test(clause)).join('，'); }
    const others = OTHERS.test(text);
    for (const kind of ['birthday', 'anniversary'] as const) {
      for (const { month, day, owner, at, end } of [...eastAsian(text, kind), ...english(text, kind)].sort((a, b) => a.at - b.at)) {
        if (!validDay(month, day) || owner === 'other' || (others && (owner !== 'user' || kind === 'anniversary'))) continue;
        if (kind === 'birthday') {
          const now = onDocument(text, at, end) ? 0 : owner === 'user' ? 2 : 1;
          if (now < sure || otherOccasion(text, at, end)) continue;
          sure = now;
          found.set(kind, { kind, month, day, label: LABEL[kind] });
          continue;
        }
        found.set(`${kind}-${month}-${day}`, { kind, month, day, label: LABEL[kind] });
        break;
      }
    }
  }
  return [...found.values()];
}
