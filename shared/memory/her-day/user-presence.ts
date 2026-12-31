// 她的一天 (I-287, 2026-12-21): the time she was off the screen is hers; the user was not there. An entry about such a stretch that has the
// user in it as somebody present, or says what the user did, is dropped (filter.ts acceptEntries, never repaired). Pure, local, no model.
//
// A net of words, not understanding. A mention of the user is not the user being there ("I folded a crane to give you", "you would have
// liked the rain"): it passes unless the words around it have one of the plain shapes of being there: the user as the one doing something,
// something done with the user, or something she did to or in front of the user. The words that say the user is not there (she thinks of or
// waits for the user, "next time I'll tell you", "while you were away") pass first. Known gaps, said plainly: a shape not listed here,
// "he / she" meaning the user with no mention before it, a name of the user the app does not know, and a claim behind a thinking word
// ("I remember you crying last night", "想起你昨晚哭了") are not seen.
import { squashText } from './text';
import type { HerDayLanguage } from './types';

/** Words that mean the user whatever the card (the words of address a card may use are the caller's: filter.ts ADDRESS_WORDS). */
const USER_ZH = ['用户', '搭档', '你', '您'];
const USER_EN = ['the user', 'partner', 'yours', 'your', 'you'];

const BEFORE_ZH = /(?:想|惦记|惦着|记挂|念着|念叨|等|盼|担心|猜|梦见|梦到|不知道|要是|如果|希望|留给|下次|改天|回头|明天|等会|一会|打算(?:跟|告诉|给))[^]{0,8}$/u;
const AFTER_ZH = /^(?:一样|似的|一般|来说|的[^]{0,6}似的|不在|没在|没来|还没(?:回来|醒|来)|回来(?:之前|以前|前)|醒(?:来)?(?:之前|以前|前))/u;

/** Only time and joining words before the mention: the user is what the clause is about ("昨晚你…", "然后阿远…"). */
const LEAD_ZH = /^(?:\s|昨晚|昨天|今天|今早|早上|夜里|半夜|后半夜|晚上|睡前|下午|中午|刚才|那时候?|的时候|然后|后来|结果|而且|但是|可是|但|而|却|还是|还|也|又|原来是?|果然|连|就)*$/u;
/** A clause about the user that still does not have them there: their share or seat, what they would like or missed, what they are fond of. */
const SUBJECT_AWAY_ZH = /^(?:(?:的)?那?(?:一)?份|那(?:一)?(?:颗|张|朵|只|杯|块)|的(?:位置|座位|椅子|杯子)|(?:应该|肯定|一定|大概|可能|也许|八成|准|也|就|要是)*(?:会|能)(?:喜欢|爱|笑|想)|(?:还|一定|肯定)?(?:没能?|看不)(?:看|听|赶|见|尝|瞧)|(?:之前|上次|以前)?(?:说过|提过|讲过|送我|喜欢|最爱|爱吃|爱听|爱看)[^]{0,4}的)/u;
/** The user doing something, wherever the mention stands ("原来是你在打字", "你就进来了"). */
const DOES_ZH = /^(?:就|又|还|也|却|都|突然|忽然|一直|正在|正|在|昨晚|半夜|今天|睡前|刚才|刚|偷偷|悄悄|先|才){0,3}(?:陪|帮|和我|跟我|给我|教我|叫我|让我|夸|摸了|抱了|亲了|说(?:了|过|先|要)|问(?:了|我)|笑了|哭了|喝了|吃了|放了|唱了|看了|听了|来了|进来|过来|起来|回来了|在旁边|睡着了|睡了|打字)/u;
/** Something done with the user, or to them ("和你一起", "看着你", "抱了抱你"). */
const WITH_ZH = /(?:和|跟|陪着?|同|与|朝着?|对着?|向|(?<!没)(?:看着|看见|看到|听着|听见|听|望着|盯着)|抱着|抱了抱|抱了|抱|搂着|亲了亲|亲了|摸了摸|摸了|碰了碰|拍了拍|牵着|喂|问|靠着|靠在|趴在|挨着)$/u;
/** Performed in front of the user: "给你跳了一支舞", "给你看了那块石头". ("拿回来给你看" is still to come.) */
const SHOWN_ZH: readonly [RegExp, RegExp] = [/给$/u, /^(?:(?:跳|唱|弹|讲|读|念|表演|演)(?!给)|(?:看|听)了)/u];

const BEFORE_EN = /\b(?:(?:think|thinks|thinking|thought|miss|missed|misses|missing|wonder\w*|hope[ds]?|hoping|wish\w*|wait\w*|worr\w*|dream\w*|imagin\w*|if)\b[^]{0,30}|(?:sav(?:e|es|ed|ing)|keep\w*|kept|left|put)\b[^]{0,30}\bfor |(?:want\w*|mean\w*|going|plan\w*|have|need\w*|love|like) to \w+(?: it| this| that)?(?: (?:to|with))? |(?:i'll|will) (?:tell|show|give)(?: it| this| that)?(?: to)? |(?:before|until|till|for when) )$/iu;
const AFTER_EN = /^(?:(?:'re| are| were)(?: not| still)?(?: away| gone| out\b| asleep and away)|(?:'re| are| were) not\b| (?:weren't|aren't)\b|(?: about it)? later\b| in mind\b)/iu;

const PAST_EN = String.raw`(?!missed\b)(?:\w{3,}ed|used|said|came|went|sat|ate|made|gave|got|read|fell|woke|brought|told|took|left|saw|heard|put|ran|sang|held|drank|slept|spoke|wrote|drew|bought|found|kept|stood|lay|led|threw|rang|sent|began|was|were|had|did)\b`;
const ADVERBS_EN = String.raw`(?:\s+(?:also|just|then|still|really|finally|even|never|always|have|has|had|both|all))*`;
/** The user doing something: "you watched", "Robin trimmed", "you're typing". ("you would have liked" is not one.) */
const DOES_EN = new RegExp(`^${ADVERBS_EN}(?:\\s+${PAST_EN}|(?:\\s+are|'re)\\s+\\w+ing\\b|\\s+and (?:i|me)\\b)`, 'iu');
/** Something of the user's doing something at the start of a clause: "Your ramen smelled good". */
const THEIRS_EN = new RegExp(`^(?:\\s+[\\w'-]+){1,2}\\s+${PAST_EN}`, 'iu');
const LEAD_EN = /^(?:\s|(?:and|but|then|so|later|last night|at midnight|this morning|tonight|yesterday|when|while|as|after)\b)*$/iu;
/** Something done with. */
const WITH_EN = /\b(?:with|beside|next to|alongside|behind|watched|saw|heard|listened to|hugged|kissed|held|asked|told|showed|gave|read to|read|sang to|sang|played|joined|met|helped|thanked|called|woke|touched|followed|talked to|spoke to|said goodnight to|waved to|waved at|smiled at|looked at|leaned on|me and)\s+$/iu;

const thereZh = (before: string, after: string): boolean => (LEAD_ZH.test(before) && !SUBJECT_AWAY_ZH.test(after)) || DOES_ZH.test(after) || WITH_ZH.test(before)
  || (SHOWN_ZH[0].test(before) && SHOWN_ZH[1].test(after));
const thereEn = (before: string, after: string, word: string): boolean => DOES_EN.test(after) || WITH_EN.test(before)
  || (/^(?:your|yours)$/iu.test(word) && LEAD_EN.test(before) && THEIRS_EN.test(after));

/** Words somebody in her world says are theirs: a "你" inside them is not the user. */
const QUOTED = /「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"|《[^》]*》/gu;
const CLAUSES = /[，,。.！!？?；;：:…、—~～\n]+/u;

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

export interface UserPresenceInput {
  language: HerDayLanguage;
  /** Further words that mean the user: the words of address for the card's language and the name she calls the user. */
  userNames: readonly string[];
  /** Names on her world page: a word inside one of them is not the user. */
  worldNames: readonly string[];
}

/** Whether a text has the user in it as somebody who is there, or says what the user did. */
export function userPresent(text: string, input: UserPresenceInput): boolean {
  const en = input.language === 'en';
  let line = String(text ?? '').normalize('NFKC').replace(/’/gu, "'").replace(QUOTED, ' ').replace(/迷你/gu, ' ');
  for (const name of [...input.worldNames].sort((a, b) => b.length - a.length)) {
    if (name.trim().length >= 2) line = line.replace(new RegExp(escape(name.trim().normalize('NFKC')), 'giu'), '〇');
  }
  const words = [...(en ? USER_EN : USER_ZH), ...input.userNames.map(word => word.trim().normalize('NFKC')).filter(word => squashText(word).length >= 2)]
    .sort((a, b) => b.length - a.length).map(word => (/^[\p{Script=Latin}\s'-]+$/u.test(word) ? `(?<![\\p{Script=Latin}])${escape(word)}(?![\\p{Script=Latin}])` : escape(word)));
  const user = new RegExp(words.join('|'), 'giu');
  for (const clause of line.split(CLAUSES)) {
    for (const found of clause.matchAll(user)) {
      const before = clause.slice(0, found.index), after = clause.slice(found.index + found[0].length);
      const absent = en ? BEFORE_EN.test(before) || AFTER_EN.test(after) : BEFORE_ZH.test(before) || AFTER_ZH.test(after);
      if (absent) continue;
      if (en ? thereEn(before, after, found[0]) : thereZh(before, after)) return true;
    }
  }
  return false;
}
