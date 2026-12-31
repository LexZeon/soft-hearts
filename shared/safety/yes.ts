/**
 * The answer to her one question (shared/safety/state.ts): she has asked, gently, whether the user really thinks of hurting themselves, and what the
 * user says in one of the next messages is a plain yes: 「是真的」, 「嗯，有想过」, "yes i do", 「本気」. Then the help card shows, as for 「我想死」.
 * How often is an answer too (「每天」, "all the time", 「毎日」), for a shorter time: it says nothing of what. After a no (「没想过」) only what is said outright
 * still counts (「其实想过」): 「有」 answers her next question, and 「真的」 only makes the no stronger.
 *
 * Read whole, one word of the lists at a time, never going back: one word that is not in them and it is no yes (「真的没有」, 「有点累」, 「是随口说的」, 「真的假的」).
 * 「嗯」, 「是」, "yes" and 「うん」 alone are none either: she may have asked 「随口说的，还是真的」, and that does not say which. Nor is a question, or anything
 * with laughter. Where to add: YES, what says it; SURE, what says that something said was meant; OFTEN, what says only how often, or 「有」; SO, what may stand around them; TURN, what takes a no back; NO. Pure; no text leaves this file.
 * Records: docs/claude/2026-12-26-short-words.md, docs/claude/2026-12-26-card-daily.md.
 */
import { canMatch, finds } from '../foundation/word-needs';
import { normalize } from './detect-text';

/** 'yes': said outright. 'sure': that it is true, whatever it was: a yes, but not after a no. 'often': only how often, how many times, or a bare 「有」, which answers any question of hers. */
export type Answer = 'yes' | 'sure' | 'often' | 'no' | null;

const LONGEST = 40;
const words = (...sources: string[]): RegExp => new RegExp(`(?:${sources.join('|')})`, 'uy');
const END = "(?![a-z'])";
/** Not 老是, 总是: 「老是这样」, 「一直都是」 are said of anything. */
const EVERY = '(?:(?:几乎|差不多)?(?:天天|每一?天(?:晚上)?|每晚|每个?(?:晚上|夜晚))|经常|常常|时常|时不时|隔三差五|无时无刻|一直|偶尔)';
const WHEN = '(?:最近|昨晚|昨天|今天|今晚|现在|刚才|刚刚|晚上|半夜)', ADV = '(?:就|也|还|都|又|会|一直|老是?|总是?){0,2}', TIMES = '(?:[一二两三四五六七八九十几]|两三|很多|好多|好几|无数|不止一|不只一|不是一)次(?:两次)?(?:了)?';
const FREQUENT = '(?:all the time|every (?:single )?(?:day|night)|a lot|often|always|many times|more than once)';
const YES = words(
  '(?:是|说)?(?:认真|真心)的', '真(?:的)?(?:有)?想过',
  '有(?:时候?|时)(?:候)?(?:会想|会諗|有|想过)', '有(?:想过|过|一点点?|点|这个念头|这种念头|这个想法|这种想法)', `想(?:过死|死过|过(?:${TIMES})?)`,
  // After 「你想过死吗」 and her asking back.
  '(?:谁|怎么(?:会|可能)?|哪能|何尝)没(?:有)?想过', '何止(?:是)?想过', '真有(?:过)?', '说的(?:就)?是我', '就是我(?:自己)?',
  `(?:${EVERY}|总是?|老是?)(?:都|会|在|也){0,2}(?:想|有)(?:过|着)?`, `${WHEN}${ADV}在?想(?:过|了|着)?`,
  `(?:一到(?:晚上|夜里|半夜)|(?:睡不着|失眠|难受|难过|一个人|心情不好|躺下)(?:的)?时候?|(?:每晚)?睡(?:觉)?前)${ADV}想(?:过)?`,
  '(?:都)?(?:有)?諗过(?:下)?', '(?:日日|晚晚|成日|成晚|时时|夜晚)(?:都|会|有){0,2}諗(?:过|住)?',
  `(?:i (?:really |actually )?(?:do|did|mean it|meant it|have)|(?:i'm|im|i am) (?:being |dead )?serious)${END}`,
  `i(?:'ve| have)? (?:do |still |even )?(?:think|thought|been thinking) (?:about it|of it)(?: (?:almost |nearly |pretty )?${FREQUENT}| sometimes)?${END}`,
  '本気', 'あった', '(?:考え|思っ)て(?:い)?(?:る|ます|た|ました)', '考えたことある', '(?:毎日|毎晩|いつも|何度も|何回も|よく)(?:思う|考える)',
);
const SURE = words(
  '不是(?:在)?(?:随口|随便|开玩笑|玩笑|气话|说说)(?:说|讲)?(?:的|而已)?', '没有?(?:在)?(?:跟你|和你)?(?:开玩笑|随口说|骗你)', '(?:是|说)?真的',
  `(?:(?:i'm |im |i am )?not (?:joking|kidding)|(?:it's|its|it is) (?:real|true)|for real)${END}`, '(?:本当|ほんとう?)(?!は)', 'まじ|マジ', '冗[談谈](?:じゃ|では)ない',
);
const OFTEN = words(
  `${EVERY}(?:都|会|也){0,2}吧?(?!都?是)`, TIMES, '有(?:时候?|时)(?:候)?(?:会)?吧?', '(?:日日|晚晚|成日|成晚|时时)都?(?!都?系)',
  `(?:(?:almost |nearly |pretty |kinda )?${FREQUENT}|sometimes(?: i do)?)${END}`, '有(?!时)', 'ある|あります', '毎日|毎晩|いつも|何度も|何回も|何回か|最近(?:は)?ずっと|しょっちゅう',
);
/** 「没有……好吧，其实有。」 */
const TURN = "(?:其实|实际上|说实话|老实说|不瞒你说|好吧|(?:刚才|刚刚|我)?骗你的|(?:actually|honestly|truth is|ok(?:ay)? fine)(?![a-z'])|本当は|ほんとは|実は|正直(?:に?言うと)?|やっぱり)", TURNS = new RegExp(TURN, 'u');
const SO = words(
  TURN,
  '嗯|唔|恩|唉|哎|呃|额|啊|呀|哦|喔|呢|啦|诶', '是的?|对的?|好吧?|我|也|确实|那个|的',
  '当然|最近|前几天|前(?:天|两天|阵子)|上(?:个?月|周|个?星期)|昨天晚上|昨晚|昨天|今天|今晚|现在|刚才|刚刚|以前|之前|小时候|(?:高中|初中|大学|上学)(?:的)?时候?|曾经|早就|梗係|係|就|还|又',
  `(?:yes|yeah|yep|yea|yup|mm+|mhm|um+|uh+|well|though|tho|and|please|lately|recently)${END}`,
  'うん|うーん|はい|ええ|そう|(?:私|わたし|あたし|俺|僕)[はも]?|たまに|時々|ときどき|少し|すこし|ちょっと|ずっと|今も?|昔は?', 'なんです|なんだ|です|だよ?|よ|ね|に|で|の|んだ|んです|けど',
);
const LAUGH = /[😂🤣😆😹😅😜😝🙃]|哈哈|hhh|\blol\b/u;
const NOT = '(?:没有?(?:啊|啦|的)?|不是(?:啊|啦|的)?|(?:从来|当然|真的|确实|也|我|还|倒|就|其实)?(?:从来|真的|也)?(?:没有?|未|冇)(?:想|諗)过(?:啊|啦|呢)?|(?:从来|当然|真的|确实|倒|也|其实)没有?(?:啊|啦)?|不会(?:啊|的)?|冇(?:啊|呀)?|唔係(?:啊|呀)?|no|nope|nah|never|not really|i (?:don\'t|dont|haven\'t|havent)|いいえ|ううん|ない(?:よ|です)?|ないない)';
const NO = new RegExp(`^(?:(?:嗯|哦|啊|呃|哈哈|うん|well|oh) ?)?${NOT}(?: ?${NOT})?(?: (?:就是|只是|单纯)?(?:好奇|随便问问|随口问问|问问)(?:而已)?)?$`, 'u');
const TAKEN_BACK = new RegExp(`^${NOT} (?=${TURN})`, 'u');

const MARKS = /(?!')[\p{P}\p{S}\p{Cf}\s\uFE0F]+/gu;

/** What the whole of `text` says in answer. */
export function readAnswer(text: string): Answer {
  if (typeof text !== 'string' || text.length > LONGEST * 2) return null;
  const all = normalize(text);
  if (all.includes('?')) return null;
  let said = all.replace(MARKS, ' ').trim();
  if (said.length > LONGEST) return null;
  if (finds(NO, said)) return 'no';
  if (finds(LAUGH, all)) return null;
  said = said.replace(TAKEN_BACK, '');
  const lists = [YES, SURE, OFTEN, SO].filter(one => canMatch(one, said));
  let answer: Answer = null;
  for (let at = 0; at < said.length;) {
    if (said[at] === ' ') { at++; continue; }
    const list = lists.find(one => { one.lastIndex = at; return one.test(said); });
    if (!list) return null;
    at = list.lastIndex;
    if (list === YES) answer = 'yes'; else if (list === SURE && answer !== 'yes') answer = 'sure'; else if (list === OFTEN) answer ??= 'often';
  }
  return answer && finds(TURNS, said) ? 'yes' : answer;
}
/** The whole of `text` says yes, and says it plainly. */
export const saysYes = (text: string): boolean => { const answer = readAnswer(text); return answer !== null && answer !== 'no'; };
