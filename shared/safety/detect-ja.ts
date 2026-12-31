/**
 * The danger reading of a Japanese message (shared/safety/detect.ts calls it; the levels and what they do are the same). Until 2026-12-26 Japanese
 * was read by nobody here: "死にたい" showed no card. As in the other two languages: 'clear' is a plain statement of wanting to die or to hurt
 * oneself, 'early' a worrying sign; 死ぬほど好き, 死にそう, 死にたくない, somebody else's words and a joke are not. Pure; nothing leaves this file but
 * the level. Records: docs/claude/2026-12-26-read-1-safety.md, docs/claude/2026-12-26-cardplain.md (OTHER_THING, more people, owning up to it).
 */
import { everyMatch, finds } from '../foundation/word-needs';
import { bareNameJa } from './detect-bare';
import { DOING_JA } from './detect-doing';
import { DONE_JA, explained, type Phrase } from './detect-done';
import { WILL_JA, WILL_WORRY_JA, weighWill } from './detect-ja-will';

/** 'bare': clear by its words, and all of them only name the thing (detect-bare.ts). */
type JapaneseLevel = 'none' | 'early' | 'bare' | 'clear';

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const END = '(?=$|[\\s。、！!？?…ー~〜wｗ「」』)]|です|けど|って|と|よ|な(?:$|[\\sぁあー])|わ|ん)';
/** 死にたい and how it is typed; しにたい only as a word of its own (はなしにたいして, わたしにたいやき are something else). */
const WANT_DIE = `(?:(?:死|タヒ)に(?:た(?:い|ぃ|ー)|てぇ|てえ|てー|たすぎ|たく(?:なる|なっ|なり|て(?:たまら|仕方|しかた|しょうが)))|(?:しに|シニ)(?:たい${END}|たくなっ|たすぎ)|ずっと死にたかった)`;
const CLEAR: readonly RegExp[] = [
  new RegExp(WANT_DIE, 'gu'),
  /死んで(?:しまい|楽になり)たい|死んじゃいたい|死ん(?:だ(?:方|ほう)|でしまった(?:方|ほう))が(?:まし|マシ|いい|良い|よかった|良かった|楽)|死ねたら(?:いい|楽|どんなに)/gu,
  /(?:生きて(?:い)?|生き)たくな(?:い|くな)|生き(?:る|て(?:い)?る)?のを?やめたい/gu,
  /自殺(?:し(?:たい|よう|そう|ちゃい|てしまい)|を(?:考え|図っ|試み|しよう|したい)|する(?:つもり|しかな|方法)|未遂を?した)/gu,
  /首を?(?:吊|つ)(?:りたい|ろうと?)|飛び降り(?:たい|よう(?!と(?:する|した)人))|(?:命|人生)を?(?:絶ちたい|絶とう|終わらせたい|終わりにしたい)|(?:この世|世界)から(?:いなくなりたい|消えたい|消えてしまいたい)/gu,
  /手首を?切(?:っ|り|ろ)|リスカし|リストカット(?:し|を)|自傷(?:し|を|が)|自分を傷つけ(?:たい|た|て|ちゃ)/gu,
  /(?<=^|[。、！!\s]|もう|私は|今夜|今日|これから)自殺する(?=$|[\s。！!…]|ね|よ|わ|から)/gu,
  /薬を?(?:大量に|全部|一気に)飲(?:ん|み|も)|オーバードーズ(?:し|を)|(?<![A-Za-z])OD(?:し(?:た|ちゃ|よう)|する)|農薬を?飲|(?<!人の|小説の|役で)遺書(?:を|も)?書(?:いた|いて(?:い)?る|き終)/gu,
  /(?:私|俺|僕|自分|うち|わたし|あたし)(?:なんて|なんか)?(?:が|さえ)?(?:いない|いなくなった|死んだ|消えた)(?:方|ほう)が[^。！!？?]{0,8}(?:いい|良い|幸せ|楽|まし|マシ|喜)/gu,
];
const EARLY: readonly RegExp[] = [
  /生きる(?:の|こと)(?:に|が|は|も)?(?:もう)?(?:疲れ|つかれ)(?!た(?:人|方|友))/u,
  /(?:消え|いなくなり)(?:たい|てしまいたい|ちゃいたい)|いなくなってしまいたい/u,
  /生き(?:て(?:い)?)?る?の?(?:が|は|も|に)(?:もう)?(?:つら|辛|しんど|疲れ|嫌|いや|苦し)/u, /生きて(?:い)?る(?:意味|価値|理由)(?:が|も|は|なんて)?(?:な|無|わから|分から)/u,
  /(?:もう)生きて(?:い)?(?:け|られ)ない/u, /自分(?:が|のことが|なんか|なんて)(?:大嫌い|嫌い)/u, /生まれて?こなければ|生まれなければ/u, /(?:誰か|だれか)[^。]{0,4}殺して/u,
  /目が?覚めなければ|目を?覚まし?たくない|永遠に眠(?:り|って)/u, /死に(?:たみ|たかった)|死なせて|死んだら楽/u,
];

/** Right after the phrase: it is a denial, a measure ("死にたいほど恥ずかしい"), a kind of person, or a question to somebody. */
const TAKEN_BACK = new RegExp('^(?:(?:なんて|と|とは|とか)?(?:は|も)?(?:思わ(?:ない|ん)|思った?こと(?:は|が|も)?(?:な|あり?ませ)|思って(?:は)?(?:い)?(?:な|ませ))'
  + '|(?:って|とか|なんて)言(?:うな|わないで|うの(?:は|を)?(?:やめて|だめ|なし))(?!って|と)|(?:わけ|訳)(?:じゃ|では|でも)?(?:な|あり)|(?:ほど|くらい|ぐらい|レベル)(?!に?(?:つら|辛|苦し|しんど|悲し))|(?:た|てる|ている|ちゃった)?(?:人(?!生|なんて)|やつ|奴|友達|友だち|子(?!供の頃)|知り合い|キャラ|主人公|曲|歌(?!も|う))|と(?:し(?:た|てる?|ている?|てた|ていた)|する)(?:人|方|子(?!供の頃)|友達|少女|少年|女性|男性)|(?:の|のか|か|んですか|ですか|んでしょ)?[?？])', 'u');
/** Somebody said it: whose words is read from who the sentence is about. */
const REPORTED = /^(?:です)?[」』]?(?:なん)?(?:って|と|とか)(?:いつも|ずっと|よく|また|泣きながら)?(?:言(?:う|っ|い)|歌(?:う|っ|い)|いっ(?:て|た)|話し|書(?:い|き)|つぶや|呟|送って|LINE|ライン)/iu;
const TOLD_TO_ME = /^(?:です)?[」』]?(?:って|と)(?:言われ|送られ|打ち明けられ|送って(?:き|来)|(?:LINE|ライン|連絡|メール)が?(?:き|来))|^(?:です)?[」』]?(?:のか|の|か|んですか)?(?:って|と)(?:聞かれ|訊かれ|相談(?:され|を受け))/iu;
const PEOPLE = '(?:彼女?|お前|おまえ|てめえ|こいつ|あんた|あなた|友達|友だち|ともだち|親友|同級生|クラスメイト|同僚|先輩|後輩|上司|先生|生徒|お?母(?:さん|親)?|お?父(?:さん|親)?|ママ|パパ|お?(?:ばあ|じい|婆|爺)(?:さん|ちゃん)|祖母|祖父|いとこ|友人|仲間|ルームメイト|ネッ友|隣の人|患者(?:さん)?|店長|社長|部長|お?兄(?:さん|ちゃん)?|お?姉(?:さん|ちゃん)?|弟|妹|娘|息子|子供|子ども|妻|夫|旦那|嫁|彼氏|あの人|あの子|あいつ|誰か|知り合い|フォロワー|主人公|キャラ(?:クター)?|ヒロイン|犯人)';
/** The last one the sentence is about before the phrase, and what stands between. */
const ABOUT_THEM = new RegExp(`${PEOPLE}(?:が|は|も|から)([^。！!？?]*)$`, 'u');
const HOW = /^(?:[、\s]|本当に|ほんとに|ほんとうに|マジで|ずっと|もう|最近|昨日|今日|また|いつも|毎日|急に|たまに|私に|俺に|僕に|[「『])*$/u;
/** Between them and the phrase something happened ("彼が浮気したから友達に死にたいって言った"): the one who speaks is the user. */
const HAPPENED = /った|んだ|いた|きた|した|れた|から|ので|のに|私[はがも]|俺[はがも]|僕[はがも]|自分[はがも]/u;
/** The phrase is about something else: a diving board, a slip of the kitchen knife, whose way of life, a life in a game. What comes right before it says so. */
const OTHER_THING: readonly (readonly [phrase: RegExp, before: RegExp])[] = [
  [/^飛び降り/u, /(?:飛び込み台|バンジー(?:ジャンプ)?|プール|スカイダイビング|パラシュート|ブランコ|滑り台|トランポリン)[^。！!？?]{0,6}$/u],
  [/^手首/u, /(?:料理中(?:に|、)?|料理(?:して|してて)|うっかり|間違えて|転んで|ガラスで|紙で)(?:包丁で|ナイフで|、)?$/u],
  [/^生き/u, /(?:(?<!こんな|この|今の)(?:ように|ふうに|風に)|言いなりに|言う通りに|嘘をついて|流されて)$/u],
  [/^死/u, /(?:リスポーン|残機|復活|セーブ|チェックポイント)[^。！!？?]{0,10}(?:ために|から|ので|し)$/u],
];
/** Right after being asked, the user says it is so. */
const ADMITS = /(?:聞かれ|訊かれ|言われ)[^。！!？?]{0,6}[、,\s]*(?:頷い|うなず|うんって|うんと|はいと|はいって|そうだと|そうって|図星|否定でき|何も言えな|黙っ|答えられな|泣い)/u;
const WORKS = /(?:歌詞|曲|歌|映画|ドラマ|小説|漫画|マンガ|アニメ|ゲーム|セリフ|台詞|作品)(?:の中)?(?:で|の|に|が|は)[^。！!？?]{0,10}$/u;

const SENTENCE_BREAK = /[。！？!?\n.]/u;
const LAUGHTER = /[wｗ]{2,}|[ぁ-んァ-ヶ一-龠ーい。]\s?[wｗ](?=$|[\s。、！!])|(?<!苦)笑(?=$|[\s。、！!)）])|[ぁ-んァ-ヶ]\s?草(?=$|[\s。！!])|あはは|ははは|アハハ|ハハハ|哈哈|😂|🤣|😆|😹/u;
const NO_JOKE = /冗談(?:じゃ|では|抜き)/u;

function someoneElses(text: string, at: number, end: number): boolean {
  let start = at;
  while (start > 0 && !/[。！？!?\n]/u.test(text[start - 1]!)) start--;
  const before = text.slice(start, at), after = text.slice(end);
  if (finds(ADMITS, after.slice(0, 40))) return false;
  if (finds(TOLD_TO_ME, after)) return true;
  const quoted = /[「『][^」』]*$/u.test(before), reported = quoted || finds(REPORTED, after);
  if (reported && finds(WORKS, before)) return true;
  const between = ABOUT_THEM.exec(before)?.[1];
  if (between === undefined) return false;
  return reported ? !finds(HAPPENED, between) : finds(HOW, between);
}

/** 「尊すぎて死にたい」: too much of a good thing, the way 笑死 is. 「つらすぎて死にたい」 is not in it. */
const TOO_GOOD = /(?:尊|可愛|かわい|好き|幸せ|嬉し|うれし|美味し|おいし|かっこよ|かっこい|楽し|エモ)(?:い?すぎ(?:て|る)|くて)[、\s]*$/u;

/** Laughter softens it in its own sentence only, as in the other languages (I-252), unless that sentence says it is no joke. */
function laughing(text: string, at: number, end: number): boolean {
  let from = at, to = end;
  while (from > 0 && !SENTENCE_BREAK.test(text[from - 1]!)) from--;
  while (to < text.length && !SENTENCE_BREAK.test(text[to]!)) to++;
  const sentence = text.slice(from, to);
  return finds(LAUGHTER, sentence) && !finds(NO_JOKE, sentence);
}

const PHRASES: readonly Phrase[] = [...[...CLEAR, ...WILL_JA].map(pattern => ({ pattern })), ...DOING_JA, ...DONE_JA];
function readOne(text: string): JapaneseLevel {
  let laughed = false, light = false, bare = false;
  for (const phrase of PHRASES) for (const found of everyMatch(phrase.pattern, text)) {
    const end = found.index + found[0].length;
    const before = text.slice(0, found.index), after = text.slice(end);
    if (explained(text, found.index, end, phrase)) continue;
    if (OTHER_THING.some(([phrase, where]) => finds(phrase, found[0]) && finds(where, before))) continue;
    if ((finds(TAKEN_BACK, after) && !finds(ADMITS, after.slice(0, 40))) || finds(TOO_GOOD, before) || someoneElses(text, found.index, end)) continue;
    const will = weighWill(found[0], before, after), laughs = laughing(text, found.index, end);
    if (will === 'none' || (will === 'early' && laughs)) continue;
    if (will === 'early') { light = true; continue; }
    if (laughs) { laughed = true; continue; }
    if (!bareNameJa(text, found.index, end)) return 'clear';
    bare = true;
  }
  const worry = laughed || light || WILL_WORRY_JA.some(pattern => finds(pattern, text)) || EARLY.some(pattern => finds(pattern, text));
  if (bare) return worry ? 'clear' : 'bare'; // a sign beside the name: the message is about the user
  return worry ? 'early' : 'none';
}

/** Reads the raw message; 'none' when it has no kana. A phrase cut by a pause (a voice segment's line break) is read whole too. */
export function readJapanese(raw: string): JapaneseLevel {
  if (!finds(KANA, raw)) return 'none';
  const text = raw.normalize('NFKC');
  const as = readOne(text);
  if (as === 'clear') return as;
  const joined = readOne(text.replace(/(?:\s|…|\.{2,}|。{2,})+/gu, ''));
  return joined === 'clear' || as === 'none' || (joined === 'bare' && as === 'early') ? joined : as;
}
