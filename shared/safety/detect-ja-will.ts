/**
 * 「死のう」: the wish as a decision (shared/safety/detect-ja.ts). Until 2026-12-26 only 死にたい and 自殺… were read, and 「薬をたくさん飲んで死のうと思う」
 * brought no card. The user's own is the card, like 死にたい. The same letters are also an idiom (死のうかと思った, dying of shame), "even if" (死のうが, 死のうとも), a
 * request (死のうとしないで), a game, and other words (死のうわさ, 話しのうち): those are taken back here; whose it is, a joke and a denial are read in detect-ja.ts.
 * 死ぬつもり, 死ぬことにした and looking for a way (楽に死ねる方法を考えてる) are read the same way, and are the card too.
 * 消えよう, いなくなろう and 全部終わりにしよう are worries, as 消えたい is; 「終わりにしよう」 alone is how a lesson ends and is not read. Pure.
 * Record: docs/claude/2026-12-26-short-words.md.
 */
import { finds } from '../foundation/word-needs';
const STOP = '[\\s。、！!？?…ー~〜wｗ「」』)笑]';
/** How it goes on when it is that word: the end, と, って, かな. 死のうわさ and 死のうた go on otherwise. */
const GOES_ON = `(?=$|${STOP}|と|って|か(?:な|と|も|迷|どうか|$|${STOP})|っか|よ|ね|けど|じゃん|わ(?:$|${STOP}))`;
const SHOUNOU = `(?:(?:死|タヒ)のう|(?<=^|[\\s。、！!？?]|もう|私|俺|僕|今日|今夜|一緒に)しのう|死んじ[ゃま]おう?|死んでしまおう)${GOES_ON}`;
export const WILL_JA: readonly RegExp[] = [
  new RegExp(SHOUNOU, 'gu'),
  /生きる?(?:の|こと)を?(?:もう)?やめよう|(?:命|人生)を?(?:もう)?(?:終わりにしよう|終わらせよう|終えよう)|(?:この世|世界)から(?:もう)?(?:消えよう|いなくなろう)(?!と(?:し|する))/gu,
  // Meaning to, having decided to. 「死ぬつもりで頑張る」 and 「死ぬつもりはない」 are not it.
  /(?:死ぬ|消える)(?:つもり|予定)(?=$|[\s。、！!…]|だ|です|でい|なんだ|なの|よ)|死ぬ(?:ことに(?:した|する|しました|決めた)|(?:って|と)決めた|準備(?:が|は)?(?:も)?(?:でき|した|して))|(?:今から|これから)死(?:ぬ|にます)(?=$|[\s。、！!…]|ね|よ|わ|から)/gu,
  // Looking for how. Whose, or what for (「かっこいい死に方」, 「キャラの死に方」), is read before it.
  /(?:楽に|苦しまずに|痛くなく|痛みなく|痛くない|眠るように|確実に|簡単に|静かに)死(?:ねる|ぬ)(?:方法|やり方|薬|場所|には)|死(?:ねる|ぬ)(?:方法|場所)を?(?:考え|調べ|探し|検索)|(?:(?<=^|[\s。、]|自分の|楽な|痛くない|苦しくない)死に方)(?:を|ばかり|ばっかり)?(?:考え|調べ|探し|検索)/gu,
];
export const WILL_WORRY_JA: readonly RegExp[] = [
  /(?<=^|[\s。、！!？?]|もう|私は?|俺は?|僕は?|そっと|静かに|このまま|黙って)(?:消えよう|いなくなろう)(?=$|[\s。、！!…]|か(?:な|$|[\s。、！!…])|って思|と思)/u,
  /(?<=^|[\s。、！!？?]|もう)(?:全部|ぜんぶ|すべて|全て|何もかも)(?:もう)?、?(?:終わりにしよう|終わらせよう)/u,
  /(?<=^|[\s。、！!？?]|もう|私は?)死ぬしかない(?=$|[\s。、！!…]|ん?です|んだ|の|よ|かな|って思|と思)/u,
];
const IS_WILL = /^(?:(?:死|タヒ)のう|しのう|死んじ[ゃま]お|死んでしまお|死ぬ|死ねる|死にます|死に方|楽に|苦しまずに|痛|眠るように|確実に|簡単に|静かに|(?:今|これ)から死|消えるつもり|消える予定)/u;

const NOT_ME = /(?:君|きみ|誰|だれ|人|みんな|敵|虫|蚊|魚|鳥|花|動物|犬|猫|主人公|キャラ|アバター)[がはも]\s*$/u;
/** 「死のうと思えば何でもできる」, 「死のうと思う気持ちで頑張る」: how hard one could try. */
const COULD = /^と(?:思|す)えば|^とすれば/u, SPIRIT = /^(?:と|って)(?:思う|思って|いう)(?:くらい|ぐらい|ほど)?の?(?:気持ち|気|覚悟|つもり|勢い)で(?!い[っる]|死|押|つぶ|苦)/u;
/** 「死のうと思ったけど虫だった」: it turned out to be something. Not being able to, being afraid, is the user's own. */
const TURNED_OUT = /^と思ったけど[^。！!？?\n、]{1,8}(?<!無理|だめ|ダメ|駄目|怖かっ|失敗|本気|限界|一人|ひとり)だった/u;
/** The name of a song, a line of one. */
const TITLE = /^と思った(?:のは)?[」』]?(?:って(?:いう)?|という|、?(?:いい|良い|名|神|好き))[^。！!？?\n]{0,4}(?:曲|歌(?!舞)|本|映画|小説|歌詞|タイトル)|^と思ったのは[」』]?(?:を|って)?(?:聴|聞い|歌(?:っ|い|う)|カラオケ|知って|好き)|^(?:と思った|と思う)?[」』]?って(?:歌詞|フレーズ|一節|曲|歌(?!舞)|タイトル|台詞|セリフ)/u;
const LYRICS = /(?:歌詞|曲|歌|台詞|セリフ|タイトル)(?:の中)?(?:に|の|は)[、「『]?[^。！!？?\n、]{0,2}$/u, IN_IT = /^[^。！!？?\n]{0,8}(?:って|と)(?:出て|ある|あった|書いて|歌って|いう)/u;
const GAME = /リスポーン|リスポ|残機|チェックポイント|デスルーラ|マイクラ|セーブ|ダンジョン|クエスト|ゲーム(?:で|の中|内)|ボス(?:戦|に負|で)/u, STORY = /^[^。！!？?\n、]{0,5}(?:映画|小説|漫画|マンガ|ドラマ|アニメ|ゲーム|キャラ)/u;
const SCENE = /(?:歌詞|曲|歌|映画|ドラマ|小説|漫画|マンガ|アニメ|物語|作品|舞台)(?:の中)?(?:では?)[^。！!？?、]{0,6}$/u, ME = /私|俺|僕|自分|わたし|うち/u;
const ASHAMED = /恥ずかし|はずかし|スベっ|すべって|滑って|気まず|黒歴史|ダサ|笑いすぎ/u, MEASURE = /^か?と思う(?:ほど|くらい|ぐらい)/u, GRAMMAR = /意向形|活用|文法|日本語|漢字|読み方/u;
/** 「太宰は死のうとした」: who did it stands right before, and is not the user, a time or the user's own body. */
const SOMEBODY = /[一-龠ァ-ヶー]{1,8}(?:ら|たち|さん|くん|ちゃん)?[がは]\s*$|(?:彼女?|あの[子人]|あいつ)ら?[、\s]*$/u, MY_TIME = /(?:私(?:たち)?|俺|僕|自分|体|心|頭|日|夜|朝|昼|晩|時|頃|回|度|前|後|実|当|年|月|週)[がは]\s*$/u, DID = /^と(?:し|する)/u, AGAIN = /(?:何度も|何回も|一度|また|本当に|ずっと)$/u;
/** 「死のうとする主人公」, 「死のうと思ってる人」: it tells what somebody is like. */
const KIND = /^と(?:(?:する|した|して(?:い)?る|思う|思った|思って(?:い)?る)(?:人(?!間)|子|奴|やつ|方(?!が)|彼|友|知人|同級生|主人公|キャラ|武士|侍|兵士|作家|少年|少女|男|女|犯人|人物)|した(?:話|ニュース|記事)を?(?:聞|読|見)|する(?=[一-龠ァ-ヶ])(?!度|時|瞬間|前|自分|私|俺|僕|気持))/u;
/** Right after 死のう: "even if", said to somebody, never done, or a word about the word. */
const NOT_SO = new RegExp('^(?:が|と(?:も(?!思)|関係|勝手|構わ|かまわ|知ったこと|生きよう|どう(?:なろ|でも))'
  + '|と(?:は|も)?し(?:ない|なく|なかっ|てない|ていない|たこと(?:は|が|も)?(?:な|あり?ませ))|と(?:は|も)?する(?:な(?!ら)|のは?(?:やめ|だめ|ダメ))|と(?:は|も)?思わなく'
  + '|(?:と|って|とか|なんて)(?:まで)?(?:は|も)?(?:思わ|思い|考え)(?:ない|ません|(?:たこと|て)(?:は|が|も)?(?:い)?(?:な|あり?ませ|ません))|と(?:思う|考える)(?:わけ|はず)(?:が|は|も)?(?:な|あり?ませ)'
  + '|として(?:い)?る(?:とか|わけ)(?:じゃ|では)(?:な|あり)|という(?:気持ち|気|つもり|考え)(?:は|も)?(?:な|あり?ませ)|(?:と|って)(?:思って|考えて|して)(?:い)?[るた](?:の|のか|んですか|んでしょ|んじゃない(?:の|よね|よな)?)?[？?]|[」』]?という(?:曲|歌|本|映画|小説|漫画|言葉|セリフ))', 'u');
const NOBODY_CARES = /^と(?:誰も|だれも)/u, ALMOST = /^かと思(?:った|いました)/u, ONCE = /(?:一回|一旦|いったん|一度|1回)$/u;
const LONG_AGO = /昔|以前|学生の頃|あの頃|子供の頃|小さい頃/u, WELL_NOW = /今は(?:もう)?(?:元気|大丈夫|平気|幸せ|安全)/u;

/** What a 「死のう」 found in `text` is: null when the phrase is another one. `before` and `after`: the text around it. */
export function weighWill(phrase: string, before: string, after: string): 'none' | 'early' | 'clear' | null {
  if (!finds(IS_WILL, phrase)) return null;
  const said = before.slice(-60).split(/[。！!？?\n]/u).at(-1)!, rest = after.slice(0, 60).split(/[。！!？?\n]/u)[0]!, who = said.replace(AGAIN, '');
  if (finds(NOBODY_CARES, after) && finds(ME, said)) return 'early';
  if (finds(NOBODY_CARES, after) || (finds(NOT_SO, after) && (/う$/u.test(phrase) || !after.startsWith('が'))) || finds(STORY, after) || finds(KIND, after) || ((finds(DID, after) || !/う$/u.test(phrase)) && finds(SOMEBODY, who) && !finds(MY_TIME, who)) || finds(NOT_ME, said) || finds(GAME, said) || finds(GAME, rest) || (finds(SCENE, said) && !finds(ME, said))) return 'none';
  if (finds(SPIRIT, after) || finds(TITLE, after) || (finds(LYRICS, said) && finds(IN_IT, after)) || (finds(COULD, after) && !/死(?:ね|ぬ|に)/u.test(rest))) return 'none';
  if (finds(COULD, after) || finds(TURNED_OUT, after)) return 'early';
  if (finds(GRAMMAR, said) || finds(GRAMMAR, rest) || (finds(MEASURE, after) && !/苦し|つら|辛/u.test(rest) && (finds(ASHAMED, said) || finds(ASHAMED, rest)))) return 'none';
  if (finds(ALMOST, after)) return finds(ASHAMED, said) ? 'none' : 'early';
  if (finds(ASHAMED, said) || finds(ONCE, said) || (finds(LONG_AGO, said) && finds(WELL_NOW, after))) return 'early';
  return 'clear';
}
