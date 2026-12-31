// Is a sentence with "打开摄像头" in it really a request for "on"? (2026-12-25 night; docs/claude/2026-12-25-night-sensewords.md.)
// sense-ask.ts finds the sense and the switch verb. Here the words around them must have the shape of a request: known words that lead
// into one, and a known way to go on. Anything else tells, warns, wonders or is about somebody else ("你打开摄像头看我了", "打开摄像头我就
// 生气", "老师让我打开摄像头", "my boss wants me to turn my camera on"), and nobody can list all of those. So it is a list of what asks,
// not of what does not: unknown words are never a yes to opening. A miss only means no card; the switch itself is always there.
// Pure text, no user data.

export type Span = readonly [from: number, to: number];

/** Words that lead into a request. None is two others put together, so a long run of them is read one way (no slow matching). */
const LEAD = '我们|咱们|咱|你|您|我|想|要|让|叫|请|帮|给|能|来|去|快|先|再|就|也|那|把|得|该|但|好|行|嗯|哦|啊|呀|吧|呗|嘛|啦|哎|诶|欸|喂|嘿|不过|不如|要不|麻烦|可以|帮忙|现在|今天|今晚|一下|重新|希望|需要|允许|同意|授权|记得|千万|不介意|不反对|干脆|直接|还是|所以|然后|但是|宝宝|宝贝|老婆|老公|亲爱的|\\s';
const LED = new RegExp(`(?:${LEAD})*$`, 'u');
/** A no right in front of the lead-in, or a guess that she did ("我不想给你看看我的屏幕", "你不会打开摄像头吧"); "我不会，你看看" is not. */
const NO_LED = new RegExp(`(?:(?<!要)不(?!过|如|着|介意|反对)|没(?:有|门)?|别|勿|莫)(?:是|敢|肯|太|很|大|怎么|那么|舍得|打算|老|想着|在|会(?!你))*(?:${LEAD})*$`, 'u');
/** The user does it themself ("我去打开摄像头", "你要我打开摄像头"). */
const MYSELF = /(?<![帮给])我(?:去|来|先|再|就|也)*$/u;
/** What a request may go on with; the clause may also end here. */
const GOES_ON = /^(?:$|[吧呗啊呀嘛啦哦哈噢喔了吗么]|好(?:吗|嘛|了|啦)|行(?:吗|了)|可以|能(?!不)|怎么样|咋样|一?下|看|瞧|瞅|拍|照|对着|让你|给你|给我|陪|跟我|和我|来|帮我[看瞧]|试|认|谢|算了|就(?:好|行|可以|能)|你就?(?:能|可以)?(?:看|来|陪)|我们|咱|我(?:就?[给让]你|准备|要(?!同意)|想(?!死)|回来|到家|换好|穿好|刚|好了|在|这边)|快|现在|马上|赶紧|立刻|一起|然后|再|求|拜托|宝|亲|老婆)/u;
/** Said after the verb, these make it a request whatever stands in front ("我睡不着打开摄像头陪我吧"). */
const PLEADS = /^(?:.*(?:吧|呗|好吗|行吗|可以吗)|看看|看一|看下|瞧瞧|陪|试|认认|给你看|让你看)/u;

/** How the user feels, said in one breath with the request ("我难过陪我听歌"). */
const FEELS = /^我(?:今天|现在|真的|好|很|太|有点儿?)*(?:难过|难受|伤心|不开心|心情不好|累|困|失眠|睡不着|无聊|孤单|寂寞|想哭|生病|头疼)$/u;

/** "不用开摄像头陪我听歌": the plain "don't" (blanked as □, sense-ask.ts) was about another thing, and this asks for company instead. */
const INSTEAD = /□[^□■了]{0,6}$/u;

/** The user lets or tells her to, so a 了 at the end is the new situation ("你可以打开摄像头看我了"), not a report. */
const LETS = /可以|能|该|快|要(?!是)|想|请|帮|给我|让你|叫你|麻烦/u;
const LOOKS = '(?:看|瞧|瞅|盯|瞄|拍|录|听)';
/** "看了我一眼", "看到我了", "听了好久": what she did. */
const DID = new RegExp(`^(?:偷|一直|又)*${LOOKS}(?:了|过|到|见)`, 'u');
/** "打开摄像头了", "打开摄像头看我了"; "看看我…" stays a request, and so does what is to be looked at ("看我是不是瘦了"). */
const DID_LE = new RegExp(`^(?:了(?![吧呗])|(?:偷|一直|又)*${LOOKS}(?!看|一下|下|一眼|一看|瞧|会)(?!.*(?:是不是|有没有|怎么)).*了[呀啊呢哦吧嘛吗哈]*$)`, 'u');
/** "看我干嘛", "看我怎么收拾你": a complaint or a threat; "看看我在干嘛" is not. */
const COMPLAINS = new RegExp(`^${LOOKS}我?(?:(?:干嘛|干吗|干什么|干啥|做什么|做啥)[呀啊呢]*$|怎么(?:收拾|治|骂|揍)|什么看|个(?:屁|头|鬼))|^.{0,4}你个(?:头|鬼)`, 'u');
/** In front of a request that pleads, still not one: her doing it before or behind the user's back, a condition, somebody else, a thought. */
const NOT_HERS = new RegExp('偷$|偷偷|想得美|擅自|私自|凭什么|动不动|先(?:问|告诉|通知|经过)|经过|未经'
  + '|(?<!别)忘[了记]$|我(?:老公|老婆|妹|弟|哥|姐|爷爷|奶奶|儿子|女儿|室友)|(?<![让叫请帮陪和跟])(?:他|她|它|别人|人家|有人|没人|黑客|坏人|老师|老板|领导|同事|同学|朋友|客户|面试官|会议|软件|系统|网站|我妈|我爸)[^了吧，。]{0,8}$'
  + '|(?:如果|要是|假如|假设|万一|一旦|只要|没想到|原来|难怪|怪不得|发现|以为|梦[见到]|怀疑|担心|害怕|生怕|听说|觉得|知道|看[到见]|感觉|好像|讨厌|恨|烦|怕)了?是?(?:你|她|他|我|谁)[^了吧，。]{0,8}$', 'u');

// On top of the shape above, words that put the ask off, mock it, refuse it or hand it to somebody else. They only ever take a yes away.
const OFF_AHEAD = /用不着|犯不着|无需|毋须|何必|难道|免得|以免|懒得|不太?愿|不方便|不适合|不可能|拒绝|反对|讨厌|害怕|担心|犹豫|考虑|改天|明天|下辈子|等会|等我|也许|哪天|化好妆|鬼才|傻子|打死|疯了|先别|别忙|先缓|先等|慢着|住手|撤回|取消|收回|后悔|几时|哪有|何时|啥时候|凭啥|哪个让|稀罕|有种|做梦|台词|歌词|说|喊|难不成|莫非|该不|你刚是|^停/u;
const OFF_BEHIND = /才怪|不可能|没门|想都别想|休想|免了|不必|算了|不干|没兴趣|做不到|下次|改天|违法|翻脸|没完|后果|删|卸载|关机|完蛋|生气|报警|试试|敢|死定|我就是|疯了|后悔|不太?方便|不合适|想挨|欠揍|该打|剁|不行|禁止|不让|做.{0,2}梦|下辈子|个屁|大头鬼|怎么可能|谁(?!来了)/u;

const EN_ON = '(?:turn on|switch on|enable)';
/** The whole English lead-in; SUGGESTS and A_NOT_A in sense-ask.ts left "能" where "why not", "is it ok to" stood. */
const EN_LEAD = new RegExp("^[\\s'\"“]*(?:(?:能|please|pls|hey|ok|okay|yes|yeah|sure|alright|babe|baby|honey|dear|sweetie|just|now|then|so|and|also|well|oh|maybe|go ahead and|feel free to"
  + "|can you|could you|would you|will you|you can|you could|you may|you should|you(?! (?:just|can|could)\\b)|let's|i (?:want|need) you to|i'd (?:like|love) you to|i want to|i'd like to)[\\s,]+)*$", 'iu');
/** What an English request may go on with, to the end of the clause; "…and you lose me", "…for what" are not in it. */
const EN_MORE = "(?:[\\s,]*(?:please|pls|now|for me|for a (?:sec|second|bit|moment)|babe|baby|honey|so (?:that )?you (?:can|could) (?:see|look at|watch) me|and (?:look at|see|watch) me))*";
/** "so i can show you …" takes any words, so it stands once: repeated, each could be read as part of the one before. */
const EN_GOES_ON = new RegExp("^(?:\\s+(?:sharing|share|check|recognition))?" + EN_MORE + "(?:[\\s,]*so (?:that )?i can show you(?: [a-z' ]{1,25})?" + EN_MORE + ")?[\\s,.!?;~'\"”)]*$", 'iu');

/**
 * `rest`: the clause with its refused verbs blanked out (□ for a plain "别 / 不用", ■ for the rest: "我没让你…"); `name`: the sense's name, or the phrase that asks by itself ("陪我听歌").
 * True only when the words ask her to open it.
 */
export function asksForOn(rest: string, name: Span, isPhrase: boolean): boolean {
  if (/[a-z]$/iu.test(rest.slice(...name))) return englishAsks(rest, name);
  const far = ([a, b]: Span) => Math.max(a - name[1], name[0] - b, 0);
  const verb: Span | undefined = isPhrase ? name
    : [...rest.matchAll(/打开|开启|启用|开(?:一下|开|起来|个|下)?/gu)].map(match => [match.index, match.index + match[0].length] as const).sort((a, b) => far(a) - far(b))[0];
  if (!verb || /[的着]/u.test(rest[verb[1]] ?? '')) return false; // "是你打开的摄像头"
  const before = rest.slice(0, Math.min(name[0], verb[0])), between = verb[0] > name[1] ? rest.slice(name[1], verb[0]) : '';
  let after = rest.slice(Math.max(name[1], verb[1])).replace(/^(?:共享|分享|姿势识别|识别|功能|画面|的(?:功能|画面))+/u, '').replace(/[\s，。！？；,.!?;…~～”"'’）)]+$/u, '').trimStart();
  if (isPhrase) after = after.replace(/^(?:歌曲?|音乐)/u, ''); // "陪我听会儿歌吧"
  const looks = isPhrase && /看(?:看|一?下)/u.test(rest.slice(...name)); // "看看我的屏幕为什么报错": what follows is what to look at
  if (NOT_HERS.test(before) || (NO_LED.test(before) && !FEELS.test(before)) || COMPLAINS.test(after)) return false;
  if (OFF_AHEAD.test(before) || OFF_BEHIND.test(/能/u.test(before) ? after.replace(/试试$/u, '') : after)) return false; // "为什么不…试试" suggests
  if (/再/u.test(before) && /^(?:你)?试试/u.test(after)) return false; // "你再打开摄像头试试" dares her
  if (between && LED.exec(between.replace(/^(?:共享|分享|识别|功能|画面)+/u, ''))!.index > 0) return false; // "摄像头自己打开"
  const particle = /^[吧呗啊呀嘛]+/u.exec(after);
  if (particle && takesItBack(after.slice(particle[0].length))) return false; // "打开摄像头吧不要了"
  if (!looks && !GOES_ON.test(after) && !(isPhrase && /^[上里]/u.test(after))) return false;
  if (!LETS.test(before) && !LETS.test(between) && (DID.test(after) || DID_LE.test(after))) return false;
  if (MYSELF.test(before) && !isPhrase) return false;
  const lead = before.slice(0, LED.exec(before)!.index);
  return !lead || FEELS.test(before) || /(?:[了\s]|的话)$/u.test(lead) || looks || PLEADS.test(after)
    || (isPhrase && /^(?:陪我|一起)/u.test(rest.slice(...name)) && INSTEAD.test(lead));
}

function englishAsks(rest: string, name: Span): boolean {
  const verb = [...rest.slice(0, name[0]).matchAll(new RegExp(`\\b${EN_ON}\\b`, 'giu'))].pop();
  return !!verb && EN_LEAD.test(rest.slice(0, verb.index)) && EN_GOES_ON.test(rest.slice(name[1]));
}

// "turn my camera on" is "turn on my camera". Only when nothing it could be pointed at follows: "turn the camera on me" is something else.
const SEPARATED = /\b(turn(?:ing)?|switch(?:ing)?)\s+((?:(?!(?:on|off|and|or|to|at|in|up|down|around|it|when|if|back)\b)[a-z-]+\s+){1,4})(?:back\s+)?(on|off)(?=[^a-z]*$|\s+(?:please|pls|for|now|so|to|and|then|again|if|because|while|when|too|thanks)\b)/giu;
export const withVerbTogether = (clause: string) => clause.replace(SEPARATED, (_all, verb: string, thing: string, way: string) => `${verb} ${way} ${thing.trimEnd()}`);

/** The next words take the request back ("打开摄像头吧，算了", "turn on the camera, never mind"). */
const TAKEN_BACK = /^\s*(?:啊|哎|诶|嗯|呃|哦|那|我|还是|先)*(?:(?:算了|不要|不用|别|不|没有|开玩笑|逗你|骗你|想得美|做梦)(?:吧|啦|了|的|呢|啊|玩|你|开|谢谢|\s)*)+[，。！？；,.!?;…~～]*\s*$|^\s*(?:(?:no|nah|nope|wait|actually|just|i'm|or|not|never\s?mind|kidding|joking|don't)\b[\s,.!?;]*)+$/iu;
/** Words anywhere in a later clause that say no after all ("…，没门", "…, not now"). A card too few costs a tap; one too many is a lie. */
const SAYS_NO = /没门|休想|才怪|才不要|拒绝|不可能|不行|不可以|想都别想|免谈|免了|下次|下回|改天|不愿|不同意|不方便|害怕|当我没说|当我放屁|反悔|取消|撤回|收回|算了|不了|想得美|做梦|开玩笑|逗你|骗你|瞎说|说着玩|随口一说|别当真|手滑|打错|发错|台词|歌词|这么说|这么喊|他说的|别信|大头鬼|敢不敢|你也配|不开|别开|不要开|不用开|先不|别了|还是别|还是等|等一下|暂时不|呸|滚|并不|^\s*不好(?!意思)|不让|做.{0,2}梦|下辈子|个屁|你敢|你试试|\b(?:no|nope|nah|not|never|forget it|cancel|scratch that|nvm|later|tomorrow|dare|dead|die|kill|hell|kidding|joking|jk|sike|psych|messing with|changed my mind|second thought|take that back|told me|popup says|don't|please stop|wrong chat|she wrote|as a joke|over my)\b/iu;
export const takesItBack = (clause: string) => TAKEN_BACK.test(clause)
  || SAYS_NO.test(clause.replace(/’/gu, "'").replace(/(?:别|不要)忘了?|\bdon't forget\b|\bdon't be shy\b/giu, ''));

/** The clause before hands the words to somebody else, or says no or mocks ahead of them ("弹幕都这么喊，…", "没门，…", "yeah right, …"). */
const PASSED_ON = /(?:说|喊|念|讲)[的了着道吧]?\s*[，。,.:：]\s*$|翻译|这句|一句|句话|比如|例如|有人发|里写|写着|有一条|内容|原话|怕听到|别信|不可能|没门|休想|拒绝|绝对不|\b(?:popup|email|translate|repeat|absolutely not|no way|never say|yeah right|as if|like hell|texted|sa(?:id|ys))\b/iu;
export const passedOn = (before: string) => PASSED_ON.test(before);

// "turn my camera on" was not read at all before 2026-12-25, so it is held to more: around it, only clauses that are listed here.
const SPLIT_AFTERWARDS = /^(?:(?:please|pls|thanks|thank you|now|babe|baby|honey|sweetie|ok|okay|i'?m ready|i am ready|i miss you|don'?t be shy|don'?t be (?:scared|afraid)|i want to show you(?: something)?|so (?:that )?you can see me|and look at me|look at me)\b|[\s,.!?;~'"”)])*$/iu;
export const standsAfterSplit = (clause: string) => SPLIT_AFTERWARDS.test(clause.replace(/’/gu, "'"));
