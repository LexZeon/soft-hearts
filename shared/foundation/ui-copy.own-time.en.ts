/** Fixed application copy for 她自己的时间 (I-247 step 2): the control page, the tray item and the dialog before the quota opens or grows. */
export const ENGLISH_OWN_TIME_UI_COPY: Readonly<Record<string, string>> = {
  // Navigation and the page
  '她自己的时间': 'Her own time',
  '额度、暂停、范围和她做了什么': 'Quota, pause, what she may make, and what she made',
  '额度打开后，在额度之内她会在你不在或闲着的时候自己写信，放进她的文件夹（没有就放进上面那个共用的），用的是你的 {0} 用量，不再每次问你；超出的不做。你和她聊天、通话不算进这本账。打开和调大会先问你一次；调小、暂停、关掉不用确认。默认关。':
    'With the quota on, she writes letters on her own while you are away or idle, inside the quota, and puts them in her folder (or the shared one above when she has none). It uses your {0} usage and she no longer asks each time; nothing beyond the quota is done. Your chats and calls with her are not counted here. Turning it on or up asks you once; turning it down, pausing or off never asks. Off by default.',
  '自主额度': 'Her quota',
  '小：每周 5 封信，单件最多 2 封；中：30 / 10；大：150 / 100。一封信约等于 0.05 美元的等价用量（估）。用不完的最多带一周。':
    'Small: 5 letters a week, at most 2 for one piece; medium: 30 / 10; large: 150 / 100. One letter is about US$0.05 of equivalent usage (an estimate). What is left carries over for one week at most.',
  '小': 'small', '大': 'large',
  '额度关着 · 她不会自己起头写东西（特别的日子那一份照旧）': 'Quota off · She does not start writing on her own (the special-day one stays as before)',
  '（含上周带来的 {0} 封）': ' (including {0} carried over from last week)',
  '跟你订阅的这一周走': 'following your subscription\'s week',
  '按自然周算': 'counted by calendar week',
  '这周还剩约 {0} 封信，共 {1} 封{2} · {3} 重置，{4}': 'About {0} letters left this week, of {1}{2} · resets {3}, {4}',
  '你的订阅这一周已用约 {0}%；到 {1}% 时她自己起头的事先停，聊天不受影响': 'Your subscription is about {0}% used this week; at {1}% she stops starting things on her own (chat is not affected)',
  '这会儿没做：{0}（{1}）': 'Not doing anything now: {0} ({1})',
  '额度关着': 'the quota is off', '暂停了': 'paused', '范围关着': 'nothing she may make is on', '没有角色': 'no character', '额度不够': 'not enough quota left',
  '订阅快到上限': 'the subscription is near its limit', '没什么想做的': 'nothing she wants to make', '没有文件夹': 'no folder', '她在睡觉': 'she is asleep',
  '你在聊天': 'you are chatting', '你在忙': 'you are busy', '刚撞过上限': 'a limit was just hit', '手头有别的事': 'something else is going on',
  '暂停': 'Pause', '继续': 'Resume',
  '她能做哪几类': 'What she may make',
  '写信和小东西': 'Letters and small things',
  '信、小诗、清单、几句心里话，放进她的文件夹。': 'Letters, little poems, lists, a few lines from the heart, put in her folder.',
  '画画、出门看、小游戏、给她自己加动作：以后': 'Drawing, going out to look, small games, new moves for herself: later',
  '她做了什么': 'What she made',
  '这周没做什么': 'Nothing made this week',
  '用量': 'Usage', '用量：没拿到': 'Usage: not known',
  '输入 {0} · 输出 {1} · 写缓存 {2} · 读缓存 {3}{4}': 'input {0} · output {1} · cache write {2} · cache read {3}{4}',
  '收回（放进她的回收站）': 'Take back (into her recycle bin)',
  // One row
  '你要的': 'you asked', '特别的日子那一份': 'the special-day one', '她起的头': 'she started it',
  '在做': 'in progress', '做好了': 'done', '没做完': 'unfinished', '放下了': 'put down',
  '应用关掉时还在写': 'still writing when the app closed', '没写成': 'it did not come out', '中途开关变了或换了角色': 'a switch or the character changed meanwhile',
  '写到单件上限停下了': 'stopped at the per-piece cap', '文件夹没收下': 'the folder did not take it',
  '她标了：私藏': 'she marked it: keep to myself', '她标了：以后给你': 'she marked it: for you, later', '她标了：放下': 'she marked it: let go',
  '不算她的额度': 'not counted in her quota', '不算额度，约 {0} 封信': 'not counted, about {0} letters', '先留出 {0} 封信': '{0} letters set aside',
  '约 {0} 封信（没拿到用量，按单件上限记）': 'about {0} letters (usage not known: counted at the per-piece cap)', '约 {0} 封信': 'about {0} letters',
  '你收回了（在她的回收站里）': 'you took it back (it is in her recycle bin)',
  '{0} · 信{1} · {2} · {3}{4} · {5}{6}': '{0} · letter {1} · {2} · {3}{4} · {5}{6}',
  '「{0}」': '“{0}”',
  // The tray
  '暂停她自己的时间': 'Pause her own time', '继续她自己的时间': 'Resume her own time',
  // The dialog before the quota opens or grows
  '打开「她自己的时间」的额度？': 'Turn on the quota for “her own time”?',
  '把「她自己的时间」的额度调大？': 'Make the quota for “her own time” bigger?',
  '调大': 'Make bigger',
  '从：{0}　改为：{1}': 'From: {0}   To: {1}',
  '额度「{0}」：每周约 {1} 封信的用量，单件最多 {2} 封；用不完的最多带一周。': 'Quota “{0}”: about {1} letters of usage a week, at most {2} for one piece; what is left carries over for one week at most.',
  '打开后，在额度之内她会在你不在或闲着的时候自己写信，放进她的文件夹，用的是你的 {0} 用量，不再每次问你；超出额度的不做。':
    'Once on, she writes letters on her own while you are away or idle, inside the quota, and puts them in her folder. It uses your {0} usage and she no longer asks each time; nothing beyond the quota is done.',
  '一封信约等于 {0} 美元的等价用量（只量过一次，是估的）。你的订阅这一周用到约 {1}% 时，她自己起头的事先停。':
    'One letter is about US${0} of equivalent usage (measured once: an estimate). When your subscription reaches about {1}% this week, she stops starting things on her own.',
  '你和她聊天、通话，以及内心循环、心情调整员这些已有的后台调用，都不算进这本账。':
    'Your chats and calls with her, and the background calls she already has (her inner loop, the mood judge and the like), are not counted here.',
  '随时可以在控制窗口「她自己的时间」里调小、暂停或关掉，不用再确认。': 'You can turn it down, pause it or turn it off any time on the “Her own time” page, without being asked again.',
};
