/**
 * 功能：她的一天（I-287 第 1 步：她自己每天做了什么，屏幕上的和没人看见时的）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 这些数都是试用值，没在真机上看过（方案 docs/claude/2026-12-10-i287-her-day-inner-loop-plan.md 第"没验证的"）。
 * 它们只管本机的筛选、截断和挑选；给她的文字只写事实，不写规矩（handbook/how-we-work.md「提示不是锁」）。
 */
export interface HerDayKnobs {
  readonly entry: {
    readonly charsZh: number;
    readonly charsEn: number;
    readonly nameChars: number;
    readonly noteChars: number;
  };
  readonly day: {
    readonly seenPerDay: number;
    readonly worldAddsPerDay: number;
    readonly entriesPerDay: number;
    readonly nextItems: number;
    readonly nextChars: number;
    readonly keepPerDay: number;
    readonly languageSlack: number;
  };
  readonly blocks: {
    readonly seenMinMinutes: number;
    readonly togetherGapMinutes: number;
  };
  readonly away: {
    readonly minGapMinutes: number;
    readonly nightFromHours: number;
    readonly daysFromHours: number;
    readonly countShort: number;
    readonly countNight: number;
    readonly perDayWhenDays: number;
    readonly maxReturnEntries: number;
    readonly heartbeatMinutes: number;
  };
  readonly memory: {
    readonly keepDays: number;
  };
  readonly chat: {
    readonly recentToday: number;
    readonly yesterdayWish: number;
    readonly worldLines: number;
    readonly totalChars: number;
    readonly awayNames: number;
    readonly saidPerDay: number;
  };
  readonly world: {
    readonly places: readonly [number, number];
    readonly beings: readonly [number, number];
    readonly habits: readonly [number, number];
    readonly likes: readonly [number, number];
    readonly cardChars: number;
    readonly bannedMax: number;
    readonly bannedChars: readonly [number, number];
  };
  readonly store: {
    readonly daysKept: number;
    readonly maxBlocksPerDay: number;
  };
  readonly live: {
    readonly writing: boolean;
    readonly returnAttempts: number;
    readonly beginWaitMs: number;
    readonly screenMaxAgeMinutes: number;
    readonly worldStartQuietMs: number;
    readonly worldChatQuietMs: number;
    readonly worldRetryMs: number;
    readonly worldAttemptsPerRun: number;
    readonly worldAttemptsPerDay: number;
    readonly worldTimeoutMs: number;
    readonly stallSeconds: number;
  };
}

export const HER_DAY_KNOBS: HerDayKnobs = Object.freeze<HerDayKnobs>({
  entry: {
    // 用户可能怎么说：她写的一条太啰嗦了／太短了没内容（中文卡）
    // 怎么调：一条最多多少字；超了的整条丢掉，不截短
    charsZh: 40,
    // 用户可能怎么说：英文卡写的一条太长了／太短了
    // 怎么调：英文卡一条最多多少个字符；超了的整条丢掉
    charsEn: 100,
    // 用户可能怎么说：她的世界里的名字太长了
    // 怎么调：「她的世界」里一项的名字最多多少字
    nameChars: 12,
    // 用户可能怎么说：她的世界里每项的说明太长了
    // 怎么调：「她的世界」里一项的一句说明最多多少字
    noteChars: 30,
  },
  day: {
    // 用户可能怎么说：她白天老在写自己刚才做了什么／她白天什么都不记
    // 怎么调：一天里屏幕上随写的条目最多几条，满了再写的丢掉
    seenPerDay: 6,
    // 用户可能怎么说：她老认识新的人和新的地方／她的世界一成不变
    // 怎么调：一天最多往「她的世界」添几个新的人或地方（试用 1）
    worldAddsPerDay: 1,
    // 用户可能怎么说：她的一天记得太多了
    // 怎么调：一天所有来源的条目加起来最多几条（兜底，防止写爆存盘）
    entriesPerDay: 24,
    // 用户可能怎么说：她"接下来想做的"太多了／太少了
    // 怎么调：晚上收尾时最多留几条"接下来想做的"
    nextItems: 3,
    // 用户可能怎么说：接下来想做的写得太长
    // 怎么调：每条"接下来想做的"最多多少字（中文按字，英文按字符的三分之一折算）
    nextChars: 30,
    // 用户可能怎么说：她把什么都标成"要记住"／什么都不标
    // 怎么调：一天最多几条标成"记住"，超出的当作没标
    keepPerDay: 3,
    // 用户可能怎么说：中文卡的一条里夹了英文被丢掉了／英文卡里夹了中文被丢掉了
    // 怎么调：另一种文字的字数最多是主要文字字数的几倍才不算语言不对（越大越宽松）
    languageSlack: 3,
  },
  blocks: {
    // 用户可能怎么说：她的一天里碎片太多／她明明发过呆却没记
    // 怎么调：屏幕上的一段自己的事至少几分钟才算一段
    seenMinMinutes: 5,
    // 用户可能怎么说：我聊两句停一会儿再聊，被算成两次
    // 怎么调：两次互动之间隔不超过几分钟，算同一段"和你一起"
    togetherGapMinutes: 10,
  },
  away: {
    // 用户可能怎么说：我就关了二十分钟她也说"出去了一趟"
    // 怎么调：没人看见的时间至少几分钟才算一段她自己的时间
    minGapMinutes: 30,
    // 用户可能怎么说：我关了半天她只写了一条／睡一觉她写得太多
    // 怎么调：没人看见的时间从几小时起算"一夜"
    nightFromHours: 5,
    // 用户可能怎么说：我出差三天她的事分得不够细／太细
    // 怎么调：没人看见的时间从几小时起算"多天"（每天各写一两条）
    daysFromHours: 30,
    // 用户可能怎么说：我走开一会儿回来，她说了一大堆
    // 怎么调：短的一段（不到"一夜"）回来时写几条
    countShort: 1,
    // 用户可能怎么说：我隔夜回来她说得太少／太多
    // 怎么调：一夜回来时写几条
    countNight: 2,
    // 用户可能怎么说：我好几天没开她，回来每天的事一样多
    // 怎么调：多天的段，每过一天写几条
    perDayWhenDays: 2,
    // 用户可能怎么说：我一百天没开，她会不会一口气写几百条
    // 怎么调：一次回来最多写几条（兜底，不管多久）
    maxReturnEntries: 6,
    // 用户可能怎么说：我强关软件，她不知道关了多久
    // 怎么调：软件开着时每隔几分钟记一次"我还在"；强关后关着的时间以最后一次为准，会少算最多这么久
    heartbeatMinutes: 5,
  },
  memory: {
    // 用户可能怎么说：她很久以前的日子怎么都不记得了／记得太多旧事
    // 怎么调：满几天后，只留她标了"记住"的条目进聊天笔记，其余由日记留着
    keepDays: 14,
  },
  chat: {
    // 用户可能怎么说：她聊天时老提自己今天做的事／从来不提
    // 怎么调：聊天时带今天最近几条
    recentToday: 3,
    // 用户可能怎么说：她每天第一句不提昨天的事
    // 怎么调：每天第一轮带昨天最想说的几条（试用 1）
    yesterdayWish: 1,
    // 用户可能怎么说：她聊到相关的事却想不起自己世界里的人和地方
    // 怎么调：聊天时最多带几行「她的世界」里和这一轮有关的项
    worldLines: 3,
    // 用户可能怎么说：聊天提示词里她的日子占得太多了（首字变慢）
    // 怎么调：进聊天的"她的一天"几行加起来最多多少字，超了从后面砍（英文卡按三倍的字符算）
    totalChars: 400,
    // 用户可能怎么说：我问她昨晚干嘛了，她说的人和地方不在她自己的世界里
    // 怎么调：她还有一段不在屏幕上的时间没写过时，聊天里多带一行她世界里的名字（住处、常去的地方、认识的），最多带几个
    awayNames: 6,
    // 用户可能怎么说：闲聊几句，她的一天就被她在聊天里说的事塞满了／她在聊天里讲的事过后都不记得
    // 怎么调：她在聊天里讲到自己做的事，每个角色每天最多记下几条（到了就不再问小模型这一项）
    saidPerDay: 4,
  },
  world: {
    // 用户可能怎么说：她常去的地方太少／太多
    // 怎么调：「她的世界」里常去的地方最少几个、最多几个（读生成结果时，多的砍掉，少于最少的整页作废重生成）
    places: [3, 6],
    // 用户可能怎么说：她认识的人和小动物太少／太多
    // 怎么调：认识的人或小动物最少几个、最多几个
    beings: [2, 4],
    // 用户可能怎么说：她平时做的事太单调
    // 怎么调：「平时做什么」最少几项、最多几项
    habits: [1, 4],
    // 用户可能怎么说：她喜欢的东西太少
    // 怎么调：「喜欢什么」最少几项、最多几项
    likes: [1, 4],
    // 用户可能怎么说：生成「她的世界」时她好像没看完角色卡
    // 怎么调：交给生成的角色卡文字最多多少字，超了砍后面
    cardChars: 3000,
    // 用户可能怎么说：她还是说了角色卡里写明不说的词／她的"不说清单"里有不该有的
    // 怎么调：从角色卡里整理出的"她不说的表达"最多留几条（多的丢掉）
    bannedMax: 12,
    // 用户可能怎么说：不说清单里有一个字的词把正常的话都挡掉了／有整句话
    // 怎么调：清单里每条表达最少几个字、最多几个字（不在范围的丢掉；只看长度，不看内容）
    bannedChars: [2, 20],
  },
  store: {
    // 用户可能怎么说：她的一天攒得太多了占地方
    // 怎么调：她读的最多是最近几天的记录。更早的不删，挪到旁边的另一个文件里，只有你在页面上能翻到（electron/memory/her-day/store-earlier.ts）
    daysKept: 30,
    // 用户可能怎么说：某一天的时间条特别碎
    // 怎么调：一天最多存几段时间段（超了丢最短的）
    maxBlocksPerDay: 60,
  },
  live: {
    // 用户可能怎么说：她的一天怎么还没有内容／我不想她在后台为这个多花用量
    // 怎么调：「她的一天」的总开关：关着时不记时间条、不写任何文件，内心循环那一次调用也不顺带写。默认关：几件活（世界页、日记收尾、聊天里带上、页面）全接完、过了验收再一起打开。关着的那次运行小账不知道，下一次运行把它当成洞（应用的运行记录里记着小账最后亲眼看见的那一刻，electron/memory/her-day/unwitnessed.ts）
    writing: false,
    // 用户可能怎么说：我关了好几天回来，她好像一直没写那几天的事
    // 怎么调：回来时同一段没人看见的时间最多问几次；到了次数还没写成，就当那一段过去了（兜底，免得永远问下去）。被你说话打断而取消的那次不算
    returnAttempts: 3,
    // 用户可能怎么说：她主动开口有时慢了半拍
    // 怎么调：内心循环发出那一次调用之前，最多等「她的一天」准备材料多少毫秒；等不到这一次就不带（兜底，首字速度优先）
    beginWaitMs: 2000,
    // 用户可能怎么说：她隔了很久才提起早上那一段/她好像把早上的事说成刚才
    // 怎么调：屏幕上的一段结束后超过几分钟，就不再拿它问她（提示词说的是"刚结束的一段"，离得远就不是了）
    screenMaxAgeMinutes: 30,
    // 用户可能怎么说：一开软件她就在后台调用模型／我刚开软件就卡
    // 怎么调：软件启动后多少毫秒内不为「她的世界」发调用（兜底，首字速度优先；用户自己点重新生成不受限）
    worldStartQuietMs: 180000,
    // 用户可能怎么说：我正聊着她就去后台写世界／我刚说完话她就调用
    // 怎么调：最近一次互动过去多少毫秒内，不为「她的世界」自动发调用
    worldChatQuietMs: 120000,
    // 用户可能怎么说：世界页没生成成功她隔多久再试
    // 怎么调：生成「她的世界」失败后，隔多少毫秒才再试一次
    worldRetryMs: 1800000,
    // 用户可能怎么说：世界页一直失败，会不会一直花我的用量
    // 怎么调：每次运行里，同一个角色自动生成「她的世界」最多发几次调用（含第一次；用户自己点的不算，兜底）
    worldAttemptsPerRun: 2,
    // 用户可能怎么说：世界页一天内试了好几次
    // 怎么调：同一个角色一个本地日里自动生成「她的世界」最多发几次调用（次数记在她的开关文件里，重启后接着数；记不下来就不发；你自己点重新生成不算）
    worldAttemptsPerDay: 3,
    // 用户可能怎么说：生成世界页卡住了
    // 怎么调：生成「她的世界」的一次调用最多等多少毫秒，到时放弃（算一次失败）
    worldTimeoutMs: 150000,
    // 用户可能怎么说：我合上电脑过了一夜，回来她没写那一夜的事／电脑卡了一下她就说自己去做别的了
    // 怎么调：软件自己的时钟两次走动之间隔了超过多少秒（合上电脑、系统卡住、时钟被往前拨），这一段就和软件关着一样算（只说软件没在运行，不说电脑睡了）；两头「允许记录」都读到开着才这样记，一头关着或读不出来是洞
    stallSeconds: 90,
  },
});
