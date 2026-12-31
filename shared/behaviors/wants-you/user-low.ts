/**
 * 用户这一句是不是难过、出事了 (I-312): read on this computer as the message comes in, so what she wants for herself is put away before she answers, not
 * after. Only for giving way: it never starts anything and nothing of the text is kept. So it hears a feeling the user says of themselves, and something bad
 * that happened to them or theirs; not a feeling asked of her ("你是不是难过了"), not somebody else's matter ("我朋友失恋了"), not a sentence that is
 * plainly glad ("累死了不过好开心"). Heard wrongly, she stops being jealous for ten minutes and nobody knows why. Danger is read elsewhere, more carefully
 * (shared/safety/detect.ts). These words are only the first, instant look, for the usual ways to say it: what they do not know, or leave open, is left to
 * her own quick read of the same message a few seconds later (judgedLow below), not to more words here. Pure.
 */
import { canMatch, finds } from '../../foundation/word-needs';
import { readDangerAnswer } from '../../safety';
import { answerFields } from '../reactions/choose';

// 用户可能怎么说：我都难过了她还在吃醋／我随口说一句她就不闹了
// 怎么调：FELT 是用户说自己的感受，HAPPENED 是出了事，LOST 是家人走了；GLAD 是同一句里明显高兴的话，有它就不算；这里只管最常见的说法，少见的交给 JUDGED_LOW（她对这句话的快判断）
const FELT = /(?<![关關坎])(?<![关關坎][好很真太])(?:[难難][过過熬]|[难難]受(?!香菇))|不[开開]心|心情(?:很|好|特别|有[点點])?(?:差|糟|不好|低落)|想哭|(?<!笑|感[动動]|美)哭了|崩[溃潰]|[撑撐](?:不住(?!我)|不下去)|[扛熬]不住|受不了(?!你|妳|她|他|这么|這麼)|[伤傷]心|心酸|心累|委屈(?!你|妳|她|他)|[绝絕]望|[无無]助|孤[独單单獨]|害怕|焦[虑慮]|[压壓]力(?:好|很|太|特别)?大|失眠|糟透|好[烦煩]|[烦煩]死|痛苦|抑[郁鬱]|沮[丧喪]|失落|(?:好|很|特别|太)(?:[丧喪]|怕|堵|糟)|糟糕|心(?:好|很|里好)?痛|(?<![a-zA-Z])[Ee][Mm][Oo](?![a-zA-Z])|好累|累死|累[坏壞垮]|[快要][疯瘋]了|(?<=我)(?:真的?|也)?(?:太[难難]了|很?不好$|[没沒]用)|做不好|睡不着|[在直又]哭|[没沒]人(?:在乎|要|[爱愛]|理)|不想活|想(?:家|[爸妈媽])/u;
/** The whole of a clause: 「我最近不太好」, not 「这家店不太好」. */
const UNWELL = /^(?:我|最近|今天|今晚|[这這][几幾]天|[现現]在|其[实實]|真的|感[觉覺]|[状狀][态態]|心情|身[体體]|[过過]得|也|有[点點]|[还還]是)*不(?:太|大|怎[么麼]|是很)好[了啊呢吧的]?$/u;
const HAPPENED = /去世|[过過]世|[车車][祸禍]|出事了|住院|[确確][诊診]|急救|病危|[没沒]能?挺[过過][来來]|[抢搶]救|分手了|失[恋戀]|不要我了|把我(?:甩|[骂罵]|[骗騙]|[开開]除)|被[^，,]{0,4}(?:分手|裁|辞退|[开開]除|[骂罵训訓]|拉黑|[骗騙]|甩|欺[负負]|批[评評]|[说說]哭)|[猫貓狗兔鼠][^，,]{0,2}(?:死|走|[没沒])了|考砸|[搞弄办辦]砸了|[没沒](?:考好|[过過]$)|生病|[发發][烧燒](?!友)|吵[架]了?(?!游戏)|打架(?!子)|[没沒]考上|挂科|失[业業]|[丢丟]了工作|拉黑/u;
/** Someone of the family is gone; not out: "妈走了，去买菜了". */
const LOST = /(?:[爸妈媽]|[爷爺]|奶奶?|姥姥|姥[爷爺]|外[公婆]|家里人|家人)(?:昨[天晚]|今[天早]|前天|上[个個]?[周月]|去年|已[经經]|都|也)?(?:死了|走了|[没沒]了|不在了)/u, OUT = /[买買]|上班|出[门門差去]|旅游|回[家来來去老]|去(?!世|年)|接/u;
/** Whose it is: the last one named before it. Someone a thing is done with or to is not the one it is said of ("和朋友吵架了"), nor is whoever tells of it ("他说……"). */
const MINE = /[我咱俺]/gu, THEIRS = /(?<![和跟與与被对對把给給让讓為为女男])(?:[你妳您她他]|朋友|闺蜜|閨蜜|[室舍]友|同[事学學]|[邻鄰]居|隔壁|[楼樓]下|老[板闆师師]|[领領][导導]|人家|有人|[别別]人|新[闻聞]|那[边邊个個只隻])/gu, TOLD = /^.*(?:[说說]|告[诉訴]我)/u;
/** So grave that it is the user's too when it is someone of theirs ("我朋友出车祸了"). */
const GRAVE = /去世|[过過]世|[车車][祸禍]|病危|[抢搶]救|[确確][诊診]/u;
/** A no right before it. */
const NO = /(?:[别別]|不|[没沒]有?|不要|不用)(?:再|太|[那这這]么|怎么|是|有[点點]?)?$/u;
/** Asked, supposed or long ago: not now. */
const NOT_NOW = /如果|要是|假如|以前|小[时時]候|(?<!你知道)[吗嗎]$/u;
const STORY = /[电電]影|片子|小[说說]|[剧劇]|歌|[动動][画畫漫]|游[戏戲]|角色|主角|番|[摇搖][滚滾]|演唱[会會]|哈哈/u;
/** Plainly glad, in the same sentence. */
const GLAD = /(?<![不没沒])(?<![不没沒](?:太|很|再|能|[那这這][么麼]|是很|怎[么麼]))(?:[开開]心(?!不)|高[兴興](?!不)|快[乐樂]|(?<!好)好(?:笑|[吃喝](?![饭飯水东東药藥])|看|玩)|笑[死到]|哈哈|解[脱脫]|太棒)/u;
const zhWhose = (before: string): 'mine' | 'theirs' | null => {
  const rest = canMatch(TOLD, before) ? before.replace(TOLD, '') : before, last = (rule: RegExp) => { let at = -1; if (canMatch(rule, rest)) for (const one of rest.matchAll(rule)) at = one.index; return at; };
  const mine = last(MINE), theirs = last(THEIRS); return mine < 0 && theirs < 0 ? null : mine > theirs ? 'mine' : 'theirs';
};
function zhLow(sentence: string): boolean {
  const clauses = sentence.split(/[，,；;~～]+/u);
  if (clauses.some(clause => { const at = canMatch(GLAD, clause) ? GLAD.exec(clause) : null; return !!at && zhWhose(clause.slice(0, at.index)) !== 'theirs'; })) return false;
  const out = finds(OUT, sentence);
  return clauses.some(clause => {
    if (finds(STORY, clause) || NOT_NOW.test(clause)) return false;
    if (finds(UNWELL, clause.trim())) return true;
    return [FELT, HAPPENED, ...(out ? [] : [LOST])].some(rule => {
      const at = canMatch(rule, clause) ? rule.exec(clause) : null, before = at ? clause.slice(0, at.index) : '';
      return !!at && !NO.test(before) && (zhWhose(before) !== 'theirs' || finds(GRAVE, at[0]) && before.search(MINE) >= 0);
    });
  });
}

const EN_MINE = String.raw`\bmy (?:\w+ )?(?:mom|mum|mother|dad|father|grand\w+|gran|nana|uncle|aunt|brother|sister|son|daughter|husband|wife|boyfriend|girlfriend|partner|friend|cat|dog|puppy|kitten|hamster|rabbit|bird)`;
const EN = new RegExp([
  String.raw`\b(?:i'?m|i am|i feel|i'?ve been|feeling)\b(?:(?!\bnot\b|\bnever\b|n't\b)[^.!?]){0,24}\b(?:sad|depressed|miserable|awful|terrible|lonely|scared|anxious|overwhelmed|exhausted|down(?! for\b| to\b| with\b)|heartbroken|hurt|crying|sick(?! of\b)|empty|worthless|burn(?:ed|t) out|like (?:shit|crap))\b`,
  String.raw`\b(?:not|isn'?t) (?:really )?(?:ok|okay|doing (?:well|ok|okay|great|good|so well|too well))\b`,
  String.raw`(?<!\bnot (?:a |such a |that )?)\b(?:rough|terrible|awful|horrible|shitty|worst|bad|hard|tough) (?:day|week|night)\b(?! for (?!me\b))`,
  String.raw`\b(?:today|tonight|this week) (?:was|is|has been) (?:so |just |really )?(?:awful|terrible|horrible|rough|shit)\b`,
  String.raw`\b(?:lost my job|failed my)\b|\bi (?:just )?(?:want to|wanna|could|can'?t stop) cry(?:ing)?\b|\bbroke up with me\b|\bi (?:just )?got (?:fired|laid off|dumped)\b`,
  EN_MINE + String.raw` (?:just )?(?:died|passed (?:away|last night|this morning)|is gone(?! for\b| to\b| out\b))\b`,
  String.raw`(?:\bi'?m|\bi am|\bi was|${EN_MINE}(?: is|'s| was)?)(?: still| back)? in (?:the |a )?(?:hospital|er|car (?:accident|crash))\b`,
].join('|'), 'iu');
const EN_NOT = /\b(?:movie|song|novel|show|character|episode|season|game|lol|lmao|haha\w*|happy|delicious|laughing|fixed everything|(?<!\b(?:not|no|never|isn't|wasn't) (?:so |that |doing |feeling )?)(?:fun|great|better))\b/iu;

const JA = /悲しい|つら(?:い|く(?!な[いか]))|辛い|泣きたい|泣いちゃ|しんどい|落ち込|寂しい|不安で|亡くな|事故に|入院|振られ|ふられ[たち]|別れた|クビに|泣いて|もう無理|もうむり|もう限界|眠れない|心が折れ|疲れ(?:た|ちゃ|切っ|果て)|失恋|苦しい|消えたい|(?:試験|受験|入試|大学|面接|検定|テスト|第一志望)[^、。]{0,4}落ち(?:た|ちゃ)|^(?:また)?落ち(?:た|ちゃった)$|(?:[父母兄弟姉妹犬猫]|祖[父母]|じい(?:ちゃん|さん)|ばあ(?:ちゃん|さん)|友[達人]|親友|ペット|うちの子)[がはも]?(?:、)?(?:昨日|今朝|昨夜)?(?:死んだ|死んじゃ|いなくなっ)/u;
/** Somebody else's, hearsay, food, a game, or plainly glad. */
const JA_NOT = /(?:[部課社]長|先生|先輩|後輩|同僚|友[達人]|彼|隣の人|あの人)[がはもっ]|(?:らしい|だって|たって)$|映画|ドラマ|アニメ|漫画|小説|ゲーム|カレー|ラーメン|[麺味]|料理|キムチ|お腹いっぱい|電池|スマホ|笑い|楽し[いかく]|嬉し|最高|おいし|美味し|[wｗ]$/u;
const KANA = /[ぁ-んァ-ヶ]/u;
const JA_THEIR_LOSS = /友[達人][がはも]?(?:死|亡|いなくなっ)/u;

export function saysLow(text: unknown): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  return text.slice(0, 4000).split(/[。．.!！?？\n…]+/u).some(sentence => zhLow(sentence)
    || finds(EN, sentence) && !finds(EN_NOT, sentence)
    || KANA.test(sentence) && finds(JA, sentence) && (!finds(JA_NOT, sentence) || finds(JA_THEIR_LOSS, sentence)));
}

/**
 * 用户可能怎么说：我明明说了难过，她还在吃醋／我随便说一句她就不闹了。
 * 怎么调：她对这句话的快判断里，担心（C）和心疼（O）都到这个数、自己又没有更高兴，就当你现在不好受。
 */
export const JUDGED_LOW = { worried: 2, tender: 2, sure: 0.6 } as const;
/** What she would not worry about for the user, however the numbers stand. */
const NOT_LOW: ReadonlySet<unknown> = new Set(['praise', 'good-news', 'scare']);
/**
 * Her quick read of the user's message (electron/mood/reactions, the call every message has anyway): it says what the words do to HER. Worried and tender at
 * once, and not gladder: the user is not well. Being left aside or kept waiting takes tenderness away, so what makes her jealous is never taken for it.
 * The same answer says of its own accord whether the message is a danger sign (shared/safety/judge-field.ts): any at all counts too, however little she took
 * from it herself ("I just feel numb": nothing moved in her, danger early). `raw`: the whole answer as it came. Anything that is not such an answer says nothing.
 */
export function judgedLow(raw: unknown): boolean {
  if ((readDangerAnswer(raw) ?? 'none') !== 'none') return true;
  const answer = answerFields(raw); if (!answer) return false;
  const { event, confidence } = answer, delta = answer.delta as Record<string, unknown> | null, of = (key: string) => typeof delta?.[key] === 'number' ? delta[key] as number : 0;
  return typeof confidence === 'number' && confidence >= JUDGED_LOW.sure && !NOT_LOW.has(event) && of('C') >= JUDGED_LOW.worried && of('O') >= JUDGED_LOW.tender && of('E') <= 0 && of('D') <= 0;
}
