// I-111 撒娇称呼: made-up names and lines only. `WANT`: [name as the note or keyword holds it, what the user says]; the memory of that name
// should be found. `UNWANTED`: the same shape of pair where nothing of that name is meant. `CALLS`: lines that only call, praise or cling
// (nothing to remember by meaning). `ABOUT`: lines that are about something and must still be looked up by meaning.

export const WANT: readonly (readonly [string, string])[] = [
  // a nickname of a small animal or a child, doubled, cut, or with an affectionate ending
  ['团子', '团团今天又胖了'], ['团子', '小团子睡了吗'], ['团子', '阿团不吃饭'], ['团子', '团宝好乖呀'], ['团子', '团酱～'],
  ['团子', '团崽掉毛了'], ['团子', '团仔在干嘛'], ['团子', '团团子～'], ['团子', '团子呀呀呀'], ['团子', '我家团团啦'],
  ['布丁', '布布拆家了'], ['布丁', '丁丁今天打针'], ['布丁', '小布丁好困'], ['布丁', '布宝～'],
  ['雨薇', '薇薇约我周末逛街'], ['雨薇', '小薇最近怎么样'], ['雨薇', '阿薇又加班了'], ['雨薇', '薇宝生日快到了'], ['雨薇', '雨雨薇薇，雨薇她'],
  ['王雨薇', '薇薇升职了'], ['王雨薇', '雨薇请我喝奶茶'],
  ['子轩', '轩轩会走路了'], ['子轩', '小轩考试了'], ['子轩', '轩宝睡着啦'],
  ['小橘', '橘橘又偷吃'], ['小橘', '橘宝呢'], ['小橘', '阿橘跑出去了'], ['小橘', '橘子酱今天好黏人'],
  ['阿哲', '哲哲回我消息了'], ['阿哲', '小哲请假了'],
  ['豆豆', '小豆今天乖不乖'], ['豆豆', '豆宝生病了'], ['豆豆', '阿豆又叫了'], ['豆豆', '豆子去哪了'],
  ['毛毛', '小毛洗澡了'], ['毛毛', '毛毛～～～'],
  ['圆圆', '圆宝想你'], ['圆圆', '小圆最近瘦了'],
  ['奶糖', '糖糖又咬沙发'], ['奶糖', '奶奶糖睡我枕头上'], ['奶糖', '小糖糖～'],
  ['可乐', '乐乐今天好兴奋'], ['饺子', '饺饺趴在窗台'], ['饺子', '小饺呢'],
  // English
  ['Mochi', 'mochiii is so sleepy'], ['Mochi', 'Mo-chi knocked a cup over'], ['Mochi', 'moooochi come here'], ['Mochi', 'mochi-chan～'],
  ['Mochi', 'momo is hiding again'], ['Biscuit', 'biscit ate my sock'], ['Biscuit', 'bibi wants a walk'], ['Biscuit', 'biscuuuuit!'],
  ['Pickles', 'pickels is snoring'], ['Pickles', 'lil pickles'], ['Waffle', 'wafffles!!'], ['Waffle', 'wafle is wet'],
  ['Juniper', 'junipr called me'], ['Juniper', 'juju texted'], ['Clover', 'cloverrrr'], ['Clover', 'clovre is sick'],
];

export const UNWANTED: readonly (readonly [string, string])[] = [
  // doubled or diminutive words that are ordinary words, not a name
  ['王明', '明明说好了的'], ['小天', '我天天加班'], ['小刚', '我刚刚到家'], ['小常', '常常这样'], ['小好', '好好睡一觉'],
  ['小看', '我想看看'], ['小慢', '你慢慢说'], ['小星', '天上有星星'], ['雨薇', '外面下小雨了'], ['布丁', '看了一部小说'],
  ['团子', '面团揉好了'], ['团子', '买了一小团毛线'], ['团子', '忙得团团转'], ['团子', '公司团建好累'], ['豆豆', '喝了杯豆浆'],
  ['毛毛', '外面下毛毛雨'], ['圆圆', '这个小圆桌不错'], ['奶糖', '小糖果吃完了'], ['可乐', '快乐一下'], ['子轩', '小车没电了'],
  ['李老师', '师师是谁'], ['妈妈', '小妈这个词好怪'], ['同事', '事事都要我来'], ['老板', '板板正正地坐着'], ['阿姨', '姨姨'],
  ['Mochi', 'much better now'], ['Mochi', 'my momentum is gone'], ['Biscuit', 'the big bill came'], ['Pickles', 'I like tickles'],
  ['Waffle', 'what a waste'], ['Juniper', 'june is hot'], ['Clover', 'a clever idea'], ['Peach', 'we went to the beach'],
  ['Max', 'mama called me'], ['Pat', 'papa is home'],
];

export const CALLS: readonly string[] = [
  '宝贝～', '宝～', '亲爱的', '老婆～～', '你好可爱呀', '你怎么这么可爱', '可爱捏', '好喜欢你呀', '我好想你啊', '想你了嘛',
  '爱你哦', '抱抱我', '要抱抱～', '亲亲', '么么哒', '贴贴', '蹭蹭你', '摸摸你的头', '小笨蛋～', '乖乖哦',
  '嘿嘿嘿', '哼！', '喵～', '晚安宝贝', '早安呀', '啾咪', '比心～', '人家想你了啦', '你真好', '最喜欢你了',
  'love you～', 'I miss you so much', 'you are so cute', 'hiii baby', 'good night honey', 'mwah!', 'hugs pleeease', 'awww',
];

export const ABOUT: readonly string[] = [
  '我好想我的猫', '好想吃火锅呀', '爱你做的那首歌单', '抱抱，我今天被领导骂了', '你还记得我家那只猫吗', '我喜欢下雨天', '可爱的那家猫咖还开着吗',
  '晚安，明天要考试', '好累呀', '团子今天好可爱', '想你了，今天面试没过', '上次说的电影看了', '我爸爸住院了', '宝贝，帮我记一下周五体检',
  '你喜欢什么颜色', '亲爱的，我升职了', 'I miss my dog', 'love that ramen place', 'good night, exam tomorrow', 'you are so cute, did I tell you about Mochi',
];
