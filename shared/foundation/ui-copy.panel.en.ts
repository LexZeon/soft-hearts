/** I-264 part B: English for the control window's home page, its four pages and their sections (src/settings/panel-registry.ts, home.ts, home-cards.ts).
 *  Listed first in ui-copy.en.ts, so a word the app already says keeps its wording. */
export const ENGLISH_PANEL_UI_COPY: Readonly<Record<string, string>> = {
  // Pages
  '首页': 'Home', '她': 'Her', '聊天与记忆': 'Chat and memory', '声音与感知': 'Voice and senses', '更多': 'More', '分区': 'Sections',
  '想改什么，直接对 Claude 说': 'Tell Claude what to change',
  '角色、模型、动作、表情、心情': 'Characters, model, motion, emoji, mood',
  '对话、称呼、记忆和你们的小东西': 'Conversation, names, memory and your little things',
  '朗读、听你说话、麦克风屏幕摄像头': 'Reading aloud, listening, microphone, screen, camera',
  'Claude 任务、内部通道、语言、数据和备份': 'Claude tasks, internal channel, language, data and backup',
  // Sections
  'Claude 助手': 'Claude assistant', '角色': 'Character', '人设与心情模板': 'Persona and mood template', '模型与动作': 'Model and motion',
  '镜头与物理': 'Camera and physics', '软软的': 'Softness', '表情与贴纸': 'Emoji and stickers', '自然表现': 'Natural behaviour', '心情与反应': 'Mood and reactions',
  '新的反应方式': 'New ways to react', '心情调整员': 'Mood adjuster', '当前对话': 'Current conversation', '画像与称呼': 'Profile and names',
  '聊天模型': 'Chat model', '记忆': 'Memory', '她的文件夹': 'Her folder', '她自己的时间': 'Her own time', '她的一天': 'Her day', '她的开关、她写的日子和她的世界': 'Her switch, the days she wrote, and her world', '最打动她的一件事': 'The thing that moved her most',
  '我们的小东西': 'Our little things', '你们的暗号': 'Your signals', '你生活里的人和事': 'People and things in your life', '朗读与试听': 'Read aloud and preview', '她的声音': 'Her voice',
  '语音输入': 'Voice input', '麦克风、屏幕和摄像头': 'Microphone, screen and camera', '认出是不是你': 'Recognizing you', '姿态与视线感知': 'Posture and gaze sensing',
  '知道你是不是在忙': 'Knowing when you are busy', '知道你别的程序的窗口在哪': 'Knowing where your other windows are', '喂食认图': 'Recognizing what you feed her', '她主动找你说话': 'She starts talking to you',
  'Claude 任务': 'Claude tasks', 'Claude 内部通道': 'Claude internal channel', '还在试用的功能': 'Features still on trial', '语言与外观': 'Language and appearance',
  '桌宠窗口': 'Companion window', '所在地区': 'Region', '体验记录': 'Experience log', '数据、备份与退出': 'Data, backup and quit', '开发者入口': 'Developer entry',
  // Home cards
  '常用': 'Quick access', '换个角色': 'Switch character', '换声音': 'Change voice', '这些全关': 'Turn these off', '管理': 'Manage',
  '麦克风、屏幕、摄像头、电脑的声音都关着': 'Mic, screen, camera and computer sound are off', '开着：{0}': 'On: {0}', '另外开着：{0}': 'also on: {0}', '麦克风': 'Microphone', '屏幕': 'Screen', '摄像头': 'Camera', '现在没有选定声音': 'No voice chosen yet',
  '主动找你说话': 'Starting to talk to you', '外观': 'Appearance', '、': ', ',
  // Home
  '想改什么，直接说：给她换个声音': 'Say what you want changed, for example: give her another voice',
  '你自己的 Claude，帮你用和调整 soft hearts。要你同意的操作，会先弹窗问你。': 'Your own Claude, for using and adjusting soft hearts. Anything that needs your yes is asked in a popup first.',
  '给 Claude 助手的消息': 'Message for the Claude assistant', '发给 Claude': 'Send to Claude', '试试这样说': 'Try saying',
  '给她换个声音': 'Give her another voice', '让她少主动找我说话': 'Have her start talking to me less', '关掉摄像头和屏幕': 'Turn off the camera and screen',
  '全部设置': 'All settings', '搜索设置，比如：声音、记忆、摄像头': 'Search settings, for example: voice, memory, camera', '搜索全部设置': 'Search all settings',
  '找到 {0} 项': '{0} found', '没有找到。换个词试试，或者直接问上面的 Claude 助手。': 'Nothing found. Try another word, or ask the Claude assistant above.',
  'Enter 发送，Shift + Enter 换行': 'Enter to send, Shift + Enter for a new line',
  // The action library's preview, when a motion has nothing to move on the chosen layer (src/actions/MotionLibrary.ts, Codex T-777)
  '动作没有有效轨道。': 'This motion has no usable tracks.', '当前模型未匹配到对应轨道。': 'This model has no matching tracks for it.', '请等模型载入后重试。': 'Try again once the model has loaded.',
  '当前层没有轨道，请选「{0}」。': 'This layer has nothing for this motion; choose "{0}".', '{0} · {1}': '{0} · {1}',
  // The data page: who receives what (moved here from ui-copy.en.ts for its size, 2026-12-30).
  '配置、心情和文字记忆保存在本机系统用户目录，API 密钥由操作系统加密。双方聊天文字与时间持续保存，可在「聊天记忆」单独删除；自动召回按当前角色和连接隔离。图片和快照不存入记忆。Claude 聊天不在 Claude Code 里保存会话。聊天时，Claude 会收到当前消息、本轮选取的相关文字记忆、你附的快照，和开着屏幕共享或摄像头时带上的画面。用百炼、Drama 3 或兼容识别地址时，要念的文字或要识别的录音也会发给那一家。': 'Settings, mood and text memory stay in your local user data. The operating system encrypts API keys. Chat text and timestamps are saved; delete entries in Chat memory. Recall is isolated by character and connection. Images are not saved to memory. No Claude Code session is saved for Claude chat. When you chat, Claude receives the current message, selected relevant text memories, snapshots you attach, and the pictures that go with it while screen or camera sharing is on. With Bailian, Drama 3 or a compatible recognition address, the text to be read aloud or the recording to be recognised also goes to that service.',
};
