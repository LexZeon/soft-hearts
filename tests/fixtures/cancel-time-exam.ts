// 「取消哪一条」的考题（全是编的日常话）。现在是 2026-01-03（周六）06:00。expect：应当被取消的那一条的代号；'keep' = 一条都不取消。
// 写在动代码之前。跑法见 tests/reminder-cancel-time.test.ts。
export const EXAM_NOW = new Date(2026, 0, 3, 6, 0).getTime();

/** 代号 → [几天后, 时, 分, 记下的话]；按数组顺序记下，最后一条是「最近记下的」。 */
export const SETS: Readonly<Record<string, readonly (readonly [string, number, number, number, string])[]>> = {
  one: [['w', 0, 8, 0, '起床'], ['k', 0, 9, 30, '开会'], ['r', 0, 15, 0, '交报告']],
  two: [['w', 0, 8, 0, '起床'], ['d', 0, 20, 0, '喝水'], ['k', 0, 9, 30, '开会']],
  days: [['m', 0, 21, 0, '吃药'], ['f', 1, 8, 0, '浇花'], ['k', 1, 9, 30, '开会'], ['p', 1, 18, 0, '取快递']],
  same: [['w', 0, 8, 30, '起床'], ['h', 0, 8, 0, '喝水'], ['l', 0, 12, 0, '吃饭']],
  en: [['w', 0, 8, 0, 'wake up'], ['c', 0, 9, 30, 'call mom'], ['t', 1, 15, 0, 'take medicine']],
  one8: [['w', 0, 8, 0, '起床']],
};

export const EXAM: readonly (readonly [keyof typeof SETS & string, string, string])[] = [
  // 钟点，正好一条
  ['one', '不用八点叫我了', 'w'], ['one', '不用8点叫我了', 'w'], ['one', '八点那个别提醒了', 'w'], ['one', '九点半那条取消', 'k'], ['one', '九点半那条提醒取消', 'k'],
  ['one', '取消九点半的提醒', 'k'], ['one', '把八点的提醒取消掉', 'w'], ['one', '八点的提醒不用了', 'w'], ['one', '八点的不用叫我了', 'w'], ['one', '别在八点叫我了', 'w'],
  ['one', '不用提醒我八点那个了', 'w'], ['one', '8:00那个提醒取消', 'w'], ['one', '取消8:00的提醒', 'w'], ['one', '下午三点的提醒不用了', 'r'], ['one', '三点那个别提醒了', 'r'],
  ['one', '15点那个提醒取消', 'r'], ['one', '九点三十的提醒取消', 'k'], ['one', '九点30那个不用提醒了', 'k'], ['one', '早上八点那个不用提醒了', 'w'], ['one', '帮我把九点半的提醒删掉', 'k'],
  ['one', '九点半那个提醒，不要了', 'k'], ['one', '八点那个，不用提醒了', 'w'], ['one', '八点那个别叫了', 'w'], ['one', '好的，九点半那条取消吧', 'k'],
  // 钟点，几条对得上 / 对不上
  ['two', '八点那个不用提醒了', 'keep'], ['two', '不用八点叫我了', 'keep'], ['two', '取消八点的提醒', 'keep'], ['two', '早上八点那个不用提醒了', 'w'], ['two', '晚上八点那个不用提醒了', 'd'],
  ['two', '20点那个提醒取消', 'd'], ['two', '早上那个提醒取消', 'keep'], ['two', '晚上那条别提醒了', 'd'], ['one', '十点那个别提醒了', 'keep'], ['one', '取消七点的提醒', 'keep'],
  ['one', '不用十一点叫我了', 'keep'], ['one', '晚上八点那个不用提醒了', 'keep'], ['one', '八点半那个别提醒了', 'keep'], ['one8', '九点那个不用提醒了', 'keep'],
  ['one8', '不用九点叫我了', 'keep'], ['one8', '明天八点的提醒取消', 'keep'],
  // 日子
  ['days', '明天八点那个别提醒了', 'f'], ['days', '明早那个别提醒了', 'keep'], ['days', '明早八点那个别提醒了', 'f'], ['days', '今晚那个不用提醒了', 'm'], ['days', '今天的提醒取消', 'm'],
  ['days', '删掉明天的提醒', 'keep'], ['days', '明天的提醒不要了', 'keep'], ['days', '明天晚上那个不用提醒了', 'p'], ['days', '明天下午的提醒取消', 'p'], ['days', '后天那个提醒取消', 'keep'],
  ['days', '明天九点半那条取消', 'k'], ['days', '今天不用提醒我了', 'm'], ['days', '不用明天八点叫我了', 'f'], ['days', '周日九点半那个别提醒了', 'k'], ['days', '九点半那个别提醒了', 'k'],
  // 名字和时间一起
  ['same', '八点喝水那个不用提醒了', 'h'], ['same', '八点半起床那个别提醒了', 'w'], ['same', '八点起床那个别提醒了', 'keep'], ['same', '十二点喝水不用提醒了', 'keep'],
  ['same', '十二点吃饭那条取消', 'l'], ['same', '八点半喝水的提醒取消', 'keep'], ['one', '九点半开会那个不用提醒了', 'k'], ['one', '八点开会不用提醒了', 'keep'], ['two', '八点喝水那个不用提醒了', 'd'],
  ['two', '八点起床不用提醒了', 'w'], ['one', '八点跑步那个别提醒了', 'keep'],
  // 话里的时间不是在说哪一条 / 别的话
  ['one', '现在都九点半了，不用提醒了', 'keep'], ['one', '我八点就起了不用提醒了', 'keep'], ['one', '今天太累了不用提醒了', 'keep'], ['one', '别取消九点半的提醒', 'keep'],
  ['one', '九点半的提醒别取消', 'keep'], ['one', '你是不是取消了九点半的提醒', 'keep'], ['one', '九点半那个取消了吗', 'keep'], ['one', '他说“九点半那条取消”', 'keep'],
  ['one', '九点半那个会取消了', 'keep'], ['one', '怎么取消九点半的提醒', 'keep'], ['one', '一点都不想取消提醒', 'keep'],
  // 没说时间（照旧）
  ['one', '不用提醒了', 'r'], ['one', '取消提醒', 'r'], ['one', '开会不用提醒了', 'k'], ['one', '起床那个别提醒了', 'w'], ['one', '买菜不用提醒了', 'keep'], ['one', '提醒取消吧', 'r'],
  ['days', '不用提醒了', 'p'], ['two', '喝水的不用提醒了', 'd'], ['one', '快点取消提醒', 'keep'], ['one', '不用提醒了，我八点就起了', 'keep'],
  // 英文
  ['en', "don't remind me at 8", 'w'], ['en', 'cancel the reminder at eight', 'w'], ['en', 'cancel my 9:30 reminder', 'c'], ['en', 'forget the 8am reminder', 'w'], ['en', "cancel the 8 o'clock reminder", 'w'],
  ['en', "cancel tomorrow's reminder", 't'], ['en', "don't remind me tomorrow", 't'], ['en', 'no need to remind me at 9:30', 'c'], ['en', 'no need to remind me at 8pm', 'keep'],
  ['en', 'cancel the reminder at 10', 'keep'], ['en', 'cancel the 3pm reminder', 't'], ['en', "don't remind me to call mom at 9:30", 'c'], ['en', "don't remind me to call mom at 8", 'keep'],
  ['en', "don't remind me", 't'], ['en', 'do not cancel the 8am reminder', 'keep'],
  // 第二批考出来以后补的说法，和改时间（要去的那个时间不是「哪一条」）
  ['one', '八点的提醒可以删了', 'w'], ['one', '三点的那个提醒帮我去掉', 'r'], ['one', '不用提醒了改成十点提醒我开会', 'k'], ['one', '八点那个不用提醒了，十点提醒我开会', 'w+新记'],
  ['en', 'please cancel my wake up reminder at 8', 'w'], ['en', 'no need to remind me at 3 pm tomorrow', 't'], ['en', "don't ping me at 8 o'clock", 'w'], ['en', 'can you drop the call mom reminder at 9:30', 'c'],
];
