// Lines the English interface still showed in Chinese (2026-12-25, docs/claude/2026-12-25-night-english.md): two consent dialogs and one
// clearing dialog of the main process, the rock-paper-scissors buttons' screen-reader names, and the keys scripts/dev/english-ui-audit
// found without English. tests/english-gaps.test.ts fails when a looked-up key has no English again.
export const ENGLISH_GAPS_UI_COPY: Readonly<Record<string, string>> = {
  // Turning Claude tasks on (electron/safety/claude-tasks/electron-wiring.ts).
  'soft hearts · 允许桌宠通过 {program} 帮你做事': 'soft hearts · Let her do things for you with {program}',
  '开启前请先看一下：': 'Please read this before turning it on:',
  '· 桌宠会把你交代的事交给你本机的 {program}，只在你选定的一个文件夹里做。': '· What you ask her to do is handed to {program} on this computer and done only in the one folder you choose.',
  '· 读取这个文件夹里的文件会自动放行；修改文件和运行命令，每一次都会先在控制窗口里问你，120 秒不回应就算拒绝。': '· Reading files in that folder is allowed automatically. Changing a file or running a command asks you in the control window every time; no answer within 120 seconds counts as no.',
  '· 不能联网查资料，也不能碰文件夹以外的文件。但你批准的命令会以你的身份运行。': '· It cannot look things up online or touch files outside the folder. A command you approve, however, runs as you.',
  '· 注意：Windows 上的 {program} 没有沙箱。批准一条命令，就等于你自己在终端里运行它。': '· Note: {program} has no sandbox on Windows. Approving a command is the same as running it in a terminal yourself.',
  '· 注意：任务没有启用沙箱。批准一条命令，就等于你自己在终端里运行它。': '· Note: tasks run without a sandbox. Approving a command is the same as running it in a terminal yourself.',
  '· 用的是你自己的 {name} 额度。随时可以在「{name} 任务」里关掉。': '· It uses your own {name} quota. You can turn it off at any time under “{name} tasks”.',
  '开启': 'Turn on',
  // 更真实的情绪: the card editor's dialog and the notice (electron/mood/realer-emotions-host.ts; shared/mood/realer-emotions.ts).
  'soft hearts · 更真实的情绪': 'soft hearts · Realer emotions',
  '要给「{name}」打开“更真实的情绪”吗？': 'Turn on realer emotions for “{name}”?',
  '已给「{name}」打开“更真实的情绪”': 'Realer emotions is now on for “{name}”',
  '打开以后，她的情绪会更真，也更不懂事：\n· 可以说更重的话，闹别扭更久；\n· 不一定先给台阶、先和好，可能要你来哄；\n· 吃醋会更明显。\n她还是她，还是偏心你；这些是因为在乎，不是恶意。\n\n这两条始终保留，不受这个开关影响：\n1. 你非常难过、接近想轻生，或者有伤害自己的念头时，她不加码，先陪着你；有危险的信号时，她照样会温柔地提到现实中的帮助。出现让人担心的信号时，这个开关暂时不起作用，她回到最温柔的样子。你说很累时，应用只把这件事告诉她，怎么对你由她自己定。\n2. Claude 自己的安全规则不变。\n\n只对这一张角色卡生效。随时可以在角色卡编辑器里关掉，关掉后马上恢复原来的样子。':
    'With this on, her feelings are more real, and less well-behaved:\n· she may say harsher things and sulk for longer;\n· she may not offer a way out or make up first, and may want you to coax her;\n· her jealousy shows more.\nShe is still herself and still on your side; this comes from caring, not from malice.\n\nThese two always stay, whatever this switch says:\n1. When you are very low, close to not wanting to live, or thinking of hurting yourself, she does not push harder: she stays with you first. When there are signs of danger she still gently mentions real-world help. While there are worrying signs this switch does nothing, and she is at her gentlest. When you say you are very tired, the app only tells her so, and how to treat you is up to her.\n2. Claude’s own safety rules do not change.\n\nThis applies to this character card only. You can turn it off in the card editor at any time, and she goes back to how she was at once.',
  '开多久？到时间它会自己关掉，她回到原来的样子；到期不会弹窗，她也不会提。想再开，就再打开一次，这个说明会再给你看一遍。': 'For how long? It turns itself off when the time is up and she goes back to how she was, with no pop-up and no word from her. To have it again, turn it on again and you will see this explanation once more.',
  '先不打开': 'Not now',
  '打开一天': 'Turn on for a day',
  '打开一周（推荐）': 'Turn on for a week (recommended)',
  '打开一个月': 'Turn on for a month',
  '一直开着': 'Keep it on',
  '这次会一直开着，直到你自己在角色卡编辑器里关掉。': 'It stays on until you turn it off yourself in the card editor.',
  '这次会开一天，到时自动关闭（角色卡编辑器里能看到截止时间）；不弹窗，她也不会提。': 'It is on for a day and then turns itself off (the card editor shows when); no pop-up, and she will not mention it.',
  '这次会开一周，到时自动关闭（角色卡编辑器里能看到截止时间）；不弹窗，她也不会提。': 'It is on for a week and then turns itself off (the card editor shows when); no pop-up, and she will not mention it.',
  '这次会开一个月，到时自动关闭（角色卡编辑器里能看到截止时间）；不弹窗，她也不会提。': 'It is on for a month and then turns itself off (the card editor shows when); no pop-up, and she will not mention it.',
  // Clearing the kept sound of her voice (development build; electron/wiring/voice-keep-wiring.ts).
  'soft hearts · 开发版': 'soft hearts · development build',
  '清空保存下来的她的声音？': 'Clear the saved recordings of her voice?',
  '现在存着 {sentences} 句，约 {megabytes} MB。清空后收不回来。': 'Saved sentences: {sentences}, about {megabytes} MB. This cannot be undone.',
  // The two image pickers of the eyebrow and body-pose studies (electron/wiring/stage-body-wiring.ts).
  '选择一张用于眉眼研究的静态图片（选择不会发送）': 'Choose a still picture for the eyebrow study (choosing does not send it)',
  '选择一张用于身体姿态观察的静态图片（选择不会发送）': 'Choose a still picture for the body pose study (choosing does not send it)',
  '静态图片': 'Still pictures',
  // Rock paper scissors: what a screen reader says on the three buttons (src/initiative/RpsOverlay.ts).
  '出石头': 'Play rock',
  '出剪刀': 'Play scissors',
  '出布': 'Play paper',
  '猜拳记录的文件现在打不开，回收站里还留着这一项，稍后再试。': 'The file with the rock-paper-scissors record cannot be opened right now. The entry is still in the recycle bin; try again later.',
  // Speaking first: the developer mood panel's group (src/initiative/inner-loop-panel.ts).
  '主动发言': 'Speaking first',
  '让她自己决定做什么（内心循环）': 'Let her decide what to do (inner loop)',
  '说话时机来了，她先按性格和心情挑这次说什么（屏幕、刚听完的、她的小情绪、邀你玩，或者这次不说；屏幕和声音只在你开着时才有），挑中自己的小情绪或邀你玩时，再用小模型想怎么说。频率和上限沿用角色卡，困了或深夜只做小动作。关掉后她不再说自己的小情绪、也不邀你玩，只剩固定的小动作；你定的提醒照样到点说，屏幕和一起听照常。':
    'When a chance to speak comes, she first picks what about, by her personality and mood (the screen, what you just listened to, a small feeling of hers, an invitation to play, or nothing this time; screen and sound only while you have them on). For a feeling of hers or an invitation, the small model then works out how to say it. How often, and the limits, follow the character card; when sleepy or late at night she only makes small movements. Off, she no longer brings up her own feelings or invites you to play, and only the fixed small movements remain; reminders you set still come at their time, and the screen and listening along work as before.',
  '最近 20 次（只读诊断，不含原文）': 'Last 20 (read-only diagnostics, no text of yours or hers)',
  '这次挑了什么、为什么（只在内存，只有类别和理由）': 'What she picked and why (in memory only; categories and reasons)',
  '说话时机': 'chance to speak',
  '小动作时机': 'chance to move',
  '问了模型': 'model asked',
  '未调用模型': 'model not asked',
  '决定：{0}': 'decided: {0}',
  'token 入 {0} / 出 {1}': 'tokens in {0} / out {1}',
  '开发者模式关闭时不记录内心循环。': 'The inner loop is not recorded while developer mode is off.',
  '还没有记录。她空闲一段时间后出现小动作或说话时机时才会记录。': 'Nothing yet. A line appears when she has been idle for a while and a chance to move or speak comes.',
  '一起听的停顿点': 'a pause while listening along',
  '这次：{0}': 'this time: {0}',
  '分量：{0}': 'weights: {0}',
  '还没有说话时机。': 'No chance to speak yet.',
  // The window log of developer mode (src/stage/PetWindowDiagnosticsPanel.ts). // no-pet-ok: the file's existing name
  '开发者模式关闭时不记录桌宠窗口诊断。': 'The companion window is not logged while developer mode is off.',
  '还没有记录。启动、显示或一键恢复桌宠后再刷新。': 'Nothing yet. Start, show or restore her, then refresh.',
  '桌宠窗口诊断': 'Companion window diagnostics',
  '记录桌宠窗口的显示、隐藏、最小化、位置与画面状态，用于排查“看不见桌宠”。只在开发者模式下记录，不含聊天、设置或文件路径。':
    'Logs when the companion window is shown, hidden or minimized, where it is and whether it draws, to track down “I cannot see her”. Recorded in developer mode only; no chats, settings or file paths.',
  '刷新诊断': 'Refresh',
  '没认出眼睛': 'Eyes not found',
  // The agent's API key and channel setup on an edition other than Claude's (src/settings/AgentKeyPanel.ts, src/safety/agent-channel-hints.ts).
  '怎么接上 {0}': 'How to connect {0}',
  '{0}：第一次安装时由它接上，soft hearts 自己不改它的配置；要再接一次，在终端运行下面这行，或者让它照这行重新登记。': '{0}: it connects itself when first installed; soft hearts does not change its settings. To connect again, run the line below in a terminal, or ask it to register again from that line.',
  '用配置文件登记服务器的客户端：把下面的条目合并进它的配置文件，保存后重启它。': 'For a client that registers servers in a settings file: merge the entry below into that file, save, and restart the client.',
  '她通过 {0} 的接口和你聊天，要用你自己的 API Key。Key 由这台电脑的系统加密保存，只在后台用来发请求；这里只显示已填或未填，不会再显示 Key 本身，她和内部通道都拿不到它。': 'She chats with you through the {0} API, which needs your own API key. The key is stored encrypted by this computer’s system and only used in the background to send requests; this page only shows whether it is set, never the key itself, and neither she nor the internal channel can read it.',
  '请先填写 API Key。': 'Please enter an API key first.',
  '已加密保存。要换就填一个新的再保存；要删掉，点清除。': 'Saved, encrypted. To replace it, enter a new one and save; to delete it, press Clear.',
  '已清除。': 'Cleared.',
  '已填': 'Set',
  '未填': 'Not set',
  '已加密保存；要换就填一个新的': 'Saved and encrypted; enter a new one to replace it',
  '填写 {0} 的 API Key': 'Enter the {0} API key',
  '打包后的程序只认这里保存的 Key；环境变量只在开发运行时有用。': 'The packaged app only uses the key saved here; environment variables work in development runs only.',
};
