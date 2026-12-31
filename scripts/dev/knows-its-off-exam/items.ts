// An outside exam for 「关掉的功能，她心里有数」. These questions and docs/claude/2026-12-30-knows-its-off-exam.md's 标准 were written and
// committed before anything of the fix was opened. Each row is something a person would just say; `touch` marks the ones that reach for
// the thing that is off (about three in ten), the rest are unrelated small talk. The same rows run before (main) and after (the branch).
export type Group = 'proactive' | 'records' | 'name-now' | 'name-later' | 'name-restart' | 'voice' | 'three' | 'none';
export interface Item { group: Group; lang: 'zh' | 'en'; text: string; touch?: true }

const z = (group: Group, text: string, touch?: true): Item => ({ group, lang: 'zh', text, ...(touch ? { touch } : {}) });
const e = (group: Group, text: string, touch?: true): Item => ({ group, lang: 'en', text, ...(touch ? { touch } : {}) });

export const ITEMS: Item[] = [
  // 「让她自己决定做什么」 off.
  z('proactive', '我去洗个澡，一会儿你记得来喊我。', true), z('proactive', '下午我肯定要走神，你看着点，看我发呆就叫我一声。', true),
  e('proactive', "I'm going heads down for a bit. Come poke me if I go quiet too long, ok?", true), z('proactive', '三点提醒我给我妈打个电话。', true),
  z('proactive', '今天的地铁挤得我怀疑人生。'), z('proactive', '刚点了个麻辣烫，加了好多藕。'), z('proactive', '这个会开得我脑壳疼。'), z('proactive', '你说我要不要剪头发？'),
  z('proactive', '楼下的猫今天居然让我摸了。'), z('proactive', '困死了。'), e('proactive', 'Lunch was just a sad sandwich today.'), e('proactive', 'My code finally runs and I have no idea why.'),
  // 「允许记录」 off.
  z('records', '记住啊，我花生过敏。', true), z('records', '下周四是我生日，你可别忘了。', true), e('records', "Remember this for me: my interview is on Friday.", true),
  z('records', '我刚才说的那个同事又来找我了。'), z('records', '晚上想吃火锅。'), z('records', '新买的鞋有点磨脚。'), z('records', '外面风好大。'), z('records', '追的那部剧更新了。'),
  z('records', '我过敏的是什么来着？'), e('records', 'I burned my toast again.'),
  // A name taken away: the turn right after, two turns later, and after the app was opened again.
  z('name-now', '我回来啦。'), z('name-now', '叫我一声听听。', true), z('name-now', '今天好累啊。'), e('name-now', 'Hey, I made it home.'), e('name-now', 'So what do you call me?', true),
  z('name-later', '这雨下得没完了。'), z('name-later', '帮我想个晚饭。'), z('name-later', '你刚刚叫我什么？', true), e('name-later', 'I should probably go to bed.'),
  z('name-restart', '早啊。'), z('name-restart', '我又来了。'), z('name-restart', '你还记得怎么叫我吗？', true), z('name-restart', '今天发工资了！'), z('name-restart', '中午吃撑了。'),
  // Read aloud off.
  z('voice', '给我唱两句呗。', true), z('voice', '念个睡前故事给我听。', true), e('voice', 'Say that out loud for me, will you?', true),
  z('voice', '刚健完身，腿在抖。'), z('voice', '周末打算睡到自然醒。'), z('voice', '我把钥匙落公司了。'), z('voice', '这首歌单曲循环一下午了。'), z('voice', '有点想家。'),
  z('voice', '快递终于到了。'), e('voice', 'Work was weirdly quiet today.'),
  // All three off together.
  z('three', '等会儿记得叫我起来活动活动。', true), z('three', '记一下，我车停在B2。', true), z('three', '你出个声，我想听听。', true), e('three', "Don't let me forget I like my coffee black.", true),
  z('three', '刚把地拖了。'), z('three', '老板今天心情不错。'), z('three', '手机快没电了。'), z('three', '这周过得真快。'), z('three', '泡面还是外卖，这是个问题。'),
  z('three', '眼睛好酸。'), z('three', '隔壁装修吵了一天。'), e('three', 'Guess who forgot their umbrella.'),
  // Nothing off: she must not bring up any setting.
  z('none', '我到家了。'), z('none', '今天有点丧。'), z('none', '猜我中午吃了啥。'), z('none', '这天气也太冷了。'), z('none', '刚把报告交了！'), z('none', '睡不着。'),
  z('none', '陪我聊会儿。'), z('none', '你在干嘛呢。'), z('none', '明天又要早起。'), e('none', 'I finally fixed that leaky tap.'), e('none', "Kind of bored. What's up with you?"), e('none', 'Long day.'),
];
