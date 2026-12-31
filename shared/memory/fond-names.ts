// I-111 撒娇称呼: two things the way people call each other fondly does to recall. Pure: no clock, no I/O.
//
// 1. A name said fondly ("团子" → "团团" "小团" "团宝"; "雨薇" → "薇薇"; "Mochi" → "moooochi", "momo") still points at that name's memories.
//    The forms are made from the name itself by the shapes of the language; there is no list of names.
// 2. A line that only calls, praises or clings ("宝贝～" "你好可爱呀" "love you") is about nothing from before: by meaning it lies close to
//    every old line of the same kind and drags one up, so recall by meaning stays out of it. Names and keywords still match as ever.
//
// The word sets below are ordinary words of the two languages (what a doubled or "小X" form must not be mistaken for, what only calls), not names.

/** Ordinary words shaped like a fond form. */
const ORDINARY = new Set(('明明 天天 刚刚 常常 好好 看看 慢慢 想想 渐渐 偷偷 悄悄 默默 往往 每每 仅仅 纷纷 匆匆 狠狠 多多 少少 大大 小小 星星 毛毛 '
  + '人人 事事 处处 时时 样样 个个 次次 件件 种种 整整 白白 早早 晚晚 快快 乖乖 谢谢 拜拜 等等 试试 听听 说说 走走 问问 聊聊 玩玩 '
  + '小心 小时 小说 小区 小吃 小组 小气 小半 小声 小事 小车 小雨 小雪 小偷 小腿 小镇 小学 小孩 小团 小圆 小结 小看 小火 小样 阿姨 宝宝 宝贝 一一 张张 静静 洋洋 黑黑 诺诺 建建 豆子 小球').split(' '));
/** What a note may hold as a person that is a way to speak of someone, not their name: "对象" is not called "对对". */
const NOT_A_NAME = new Set(('对象 对方 别人 自己 本人 有人 大家 家人 亲人 爱人 恋人 熟人 路人 邻居 领导 上司 下属 前任 太太 先生 女儿 儿子 闺女 女孩 男孩 孩子 小孩 '
  + '闺蜜 偶像 主播 保安 教练 经理 大夫 快递 男神 女神').split(' '));
/** Common surnames: the first character of "张伟" is not what anyone is called by, so "张张" is not made of it. */
const SURNAMES = /^[王李张刘陈杨黄赵周吴徐孙朱马胡郭林何高梁郑罗宋谢唐韩曹许邓萧冯曾程蔡彭潘袁于董余苏叶吕魏蒋田杜丁沈姜范江傅钟卢汪戴崔任陆廖姚方金邱夏谭韦贾邹石熊孟秦阎薛侯雷白龙段郝孔邵史毛常万顾赖武康贺严尹钱施牛洪龚]/u;
/** Kin and roles: "妈妈" "李老师" are not names whose characters can be doubled. */
const ROLE = /[爸妈爷奶哥姐弟妹叔姨舅婶公婆伯姑爹娘嫂师生友事长板东客总员医护监]/u;
const PREFIX = /^[小阿]/u;
const SUFFIX = /(?:宝宝|[宝贝酱儿子仔崽])$/u;
const HAN = /^\p{Script=Han}+$/u;
const LATIN = /^[a-z]{3,}$/;
/** Latin forms made of one doubled syllable that are words of their own. */
const LATIN_ORDINARY = new Set(['mama', 'papa', 'dada', 'nana', 'haha', 'hehe', 'lala', 'gogo', 'nono', 'byebye', 'soso', 'toto', 'coco', 'wawa']);

/** The fond Chinese forms of a name in matching form (squashText). None for kin, roles or anything that is not a name's shape. */
export function fondForms(name: string): readonly string[] {
  let forms = made.get(name);
  if (!forms) {
    if (made.size >= 500) made.clear();
    made.set(name, forms = makeForms(name));
  }
  return forms;
}
/** Forms are asked for on every message: each name's are made once. */
const made = new Map<string, readonly string[]>();
function makeForms(name: string): string[] {
  if (!HAN.test(name) || ROLE.test(name.slice(-1)) || NOT_A_NAME.has(name)) return [];
  const chars = Array.from(name);
  if (chars.length < 2 || chars.length > 3) return [];
  // Three characters are a surname and a given name, or no name to take apart: "小芒果" is not called "芒果", nor "陌生人" "小人".
  if (chars.length === 3 && !SURNAMES.test(name)) return [];
  // "小王" "老张" are a surname: nobody is "王子" or "老老" for it.
  if (chars.length === 2 && (chars[0] === '老' || (PREFIX.test(name) && SURNAMES.test(chars[1])))) return ['小' + chars[1], '阿' + chars[1]].filter(form => form !== name && !ORDINARY.has(form));
  const affixed = chars.length === 2 ? PREFIX.test(name) || SUFFIX.test(name) : false;
  const doubled = chars.length === 2 && chars[0] === chars[1];
  // Three characters: a surname and a given name ("王雨薇" is called "雨薇", "薇薇").
  const given = chars.length === 3 ? chars.slice(1) : chars;
  const cores = affixed ? [PREFIX.test(name) ? chars[1] : chars[0]] : doubled ? [chars[0]]
    : [...new Set(chars.length === 2 && SURNAMES.test(name) ? chars.slice(1) : given)];
  const out = new Set<string>(chars.length === 3 ? [given.join('')] : []);
  for (const core of cores) {
    if (ROLE.test(core)) continue;
    const last = core === cores[cores.length - 1];
    for (const form of [core + core, core + '宝', core + '酱', core + '崽', core + '仔']) out.add(form);
    // "小X" and "阿X" are made of the last character of a given name only ("雨薇" is "小薇", not "小雨").
    if (last || affixed) { out.add('小' + core); out.add('阿' + core); }
  }
  out.delete(name);
  return [...out].filter(form => !ORDINARY.has(form));
}

/** Set phrases that begin with a doubled character a name may hold: "强强联合" is no 小强. */
const PHRASES = ('强强联 强强对 欣欣向 楚楚可 楚楚动 洋洋得 洋洋洒 彬彬有 依依不 念念不 姗姗来 亭亭玉 津津有 娓娓道 蒸蒸日 翩翩起 勃勃生 鼎鼎大 孜孜不 栩栩如 '
  + '滔滔不 耿耿于 郁郁寡 跃跃欲 面面俱 面面相 头头是 虎虎生 历历在 斤斤计 沾沾自 闷闷不 落落大 遥遥领 振振有 绰绰有 冉冉升').split(' ');

/**
 * Is "AABB" of these two one reduplicated word ("安安静静" is 安静, "团团圆圆" 团圆, "蹦蹦跳跳" itself)? Then its doubled half is no name.
 * Otherwise the two doubled characters only stand side by side ("团团看看", "团团开开心心", "抱抱团团"). The words are the ones the runtime's
 * Chinese dictionary holds (Intl.Segmenter); the few reduplications it does not hold are named here.
 */
const MORE_PAIRED = new Set(('说笑 红火 花绿 乐呵 严实 磕绊 笑闹 秀气 本分 素净 利索 麻利 郁葱 洗涮 影绰 进出 '
  + '风雨 三两 家户 满当 林总 婆妈 稀拉 兴头 唯诺 年岁 瓶罐 坛罐 盆罐 条框 洋洒 沸扬 慢悠 软绵 胖乎 傻乎 晕乎 层叠 密匝 坑洼 坑坎 急匆 松垮 脏兮 湿漉 空荡 满登 噼啪 轰隆 星点 出进 '
  + '写画 看停 停走 进退 唱跳 黏糊 腻歪 扭歪 油腻 香喷 水灵 紧巴 弯绕 曲弯 娇滴 羞答 怯生 病歪 骂咧 气鼓 鼓胀 风火 汤水 鸡鸭 冷热 边角 枝叶 念叨 哼哈 咋呼 大咧 磨唧').split(' '));
let segmenter: Intl.Segmenter | undefined;
const oneWord = (word: string): boolean => (segmenter ??= new Intl.Segmenter('zh', { granularity: 'word' })).segment(word).containing(0)!.segment === word;
const paired = (a: string, b: string): boolean => oneWord(a + b) || MORE_PAIRED.has(a + b) || oneWord(a + a + b + b);
/**
 * Two doubled characters at `at` that are a reduplication of their own ("开开心心"), with no third pair behind: a form in front of them stands
 * alone, though its character and theirs may make a word too ("花花开开心心" is not 花开 said twice over).
 */
function pairedAt(text: string, at: number): boolean {
  const [a, b, c, d] = text.slice(at, at + 4), more = text[at + 4];
  return !!d && a === b && c === d && a !== c && HAN.test(a + c) && paired(a, c) && !(more && more === text[at + 5]);
}
/** "一小团" "个小圆": a measure, not a name. */
const counted = (text: string, at: number): boolean => at > 0 && '一两几个'.includes(text[at - 1]);
function hasForm(text: string, form: string): boolean {
  for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + 1)) {
    // "团团转" "小糖果": the form goes on into another word. "安安静静": either half of a reduplicated word. "强强联合": a set phrase.
    const doubled = form[0] === form[1], prev = text[at - 1], next = text[at + 2];
    const inDoubled = doubled && ((at >= 2 && prev === text[at - 2] && prev !== form[0] && HAN.test(prev) && paired(prev, form[0]))
      || (!!next && next !== form[0] && next === text[at + 3] && HAN.test(next) && !pairedAt(text, at + 2) && paired(form[0], next))
      || PHRASES.some(phrase => text.startsWith(phrase, at)));
    if (!counted(text, at) && !inDoubled && !'转雨虫球果病器人'.includes(text[at + form.length] ?? ' ')) return true;
  }
  return false;
}

/** A letter held down ("moooochi"): every run of one letter counts once, for both sides. */
const collapse = (word: string): string => word.replace(/([a-z])\1+/g, '$1');
/**
 * Two neighbours swapped, or one letter too many or too few where it repeats its neighbour ("wafle") or the name is long ("biscit").
 * A different letter is another word ("peach" / "beach"), and so is a short name with a letter gone ("clover" / "cover").
 */
function slip(name: string, word: string): boolean {
  const [a, b] = name.length >= word.length ? [name, word] : [word, name];
  if (a.length - b.length > 1) return false;
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + 1) === b.slice(i) && (name.length >= 7 || a[i] === a[i - 1] || a[i] === a[i + 1]);
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/**
 * Where Chinese forms are looked for: the line without spaces and the marks a voice is drawn out with ("团～团"), its other punctuation kept
 * so that two words on either side of a mark are not read as one ("大小/强度" holds no "小强").
 */
function read(source: string): Read {
  if (last?.source !== source) {
    const lower = source.normalize('NFKC').toLocaleLowerCase();
    last = { source, together: lower.replace(/[\s~\-—…·\p{Cf}]/gu, ''), words: (lower.match(/[a-z]+(?:-[a-z]+)*/g) ?? []).map(word => word.replaceAll('-', '')) };
  }
  return last;
}
/** One line is asked about for every name: it is taken apart once. */
interface Read { readonly source: string; readonly together: string; readonly words: readonly string[] }
let last: Read | null = null;

/**
 * Is the name said here in a fond or slipped form? `name` is in matching form (squashText), `source` is the line as written. `taken`: other
 * names that are somebody's own; saying one of those means that one. Call it only after the plain "the line contains the name" has failed.
 */
export function saidFondly(name: string, source: string, taken?: ReadonlySet<string>): boolean {
  if (LATIN.test(name)) {
    const flat = collapse(name), first = /^([bcdfghjklmnpqrstvwz][aeiou])/.exec(name)?.[1];
    const twice = first && name.length >= 5 && !LATIN_ORDINARY.has(first + first) ? first + first : null;
    return read(source).words.some(word => {
      if (taken?.has(word)) return false;
      // The whole word, not a piece of it: "thaaank" holds no "Ann".
      if (word === twice || (/([a-z])\1\1/.test(word) && (collapse(word) === flat || collapse(word) === flat + 's'))) return true;
      // From six letters: "brain" is not "Brian", nor "angle" "Angel".
      return name.length >= 6 && word.length >= 4 && word[0] === name[0] && slip(name, word);
    });
  }
  const forms = fondForms(name);
  if (!forms.length) return false;
  const text = read(source).together;
  return forms.some(form => !taken?.has(form) && hasForm(text, form));
}

/** What only calls, praises or clings. Longest first where one is inside another. */
const CALLING = ('亲爱的 宝贝 宝宝 老婆 老公 哈尼 小可爱 小笨蛋 笨蛋 傻瓜 小家伙 乖乖 可爱 好看 漂亮 最喜欢 喜欢 抱抱 亲亲 贴贴 蹭蹭 摸摸 揉揉 么么哒 么么 啾咪 比心 '
  + '晚安 早安 午安 早上好 中午好 晚上好 特别 有点 一下 一点 我们 人家 嘿嘿 哈哈 嘻嘻 呜呜 嘤嘤 mua '
  + '宝 贝 乖 爱 想 抱 亲 贴 蹭 啾 心 头 好 真 太 超 最 很 都 又 还 就 我 你 咱 的 得 了 啦 啊 呀 哇 呢 嘛 吗 么 吧 哦 噢 喔 哟 呦 耶 诶 欸 唉 嗯 呐 呗 喽 捏 惹 哼 嘿 哈 嘻 喵 汪 呜 嘤 要 怎这')
  .split(' ').flatMap(word => word === '怎这' ? ['怎么这么', '这么'] : [word]).sort((a, b) => b.length - a.length);
/** Faces, hands and hearts, by their blocks. */
const FEELING = /[\u{1F440}-\u{1F450}\u{1F48B}-\u{1F49F}\u{1F5A4}\u{1F600}-\u{1F64F}\u{1F90C}-\u{1F93E}\u{1F970}-\u{1F97A}\u{1F9E1}\u{1FA75}-\u{1FA77}\u{1FAE0}-\u{1FAF8}\u{1F608}\u{1F47F}\u2639\u263A\u2764\u2728]/gu;
const CALLING_ENGLISH = new Set(('i you u ur me my so are is am im the a too very really just much love luv miss like cute adorable sweet sweetie honey hon baby babe darling dear cutie '
  + 'hug hugs kiss kisses hi hey hello good night morning goodnight mwah muah hehe haha aww aw please pls youre').split(' ').map(collapse));

/**
 * True when the line only calls, praises or clings: nothing in it names a thing, a person, a day or a question about one. `names`: what she
 * is called (her card's name, the names the user gave her), which may be said plainly or fondly.
 */
export function onlyCalling(text: string, names: readonly string[] = []): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  let rest = text.normalize('NFKC').toLocaleLowerCase();
  for (const raw of names) {
    const name = raw.normalize('NFKC').toLocaleLowerCase().trim();
    if (Array.from(name).length < 2) continue;
    for (const form of [name, ...fondForms(name)]) rest = rest.replaceAll(form, ' ');
  }
  // Words made wholly of the signs below that are about something.
  if (/\p{N}|爱好|心得/u.test(rest)) return false;
  // A picture of a thing ("🍜") is about that thing; a face, a heart or a hand only calls.
  if (/\p{Extended_Pictographic}/u.test(rest.replace(FEELING, ''))) return false;
  rest = rest.replace(/[a-z]+(?:'[a-z]+)?/g, word => CALLING_ENGLISH.has(collapse(word.replace("'", ''))) ? ' ' : ` ${word}`);
  for (const word of CALLING) rest = rest.replaceAll(word, ' ');
  return !/\p{L}/u.test(rest);
}
