/** 语音输入 and 朗读回复 on the settings pages (2026-12-22, moved out of ui-copy.en.ts unchanged). Authored copy only. */
export const ENGLISH_VOICE_SETTINGS_UI_COPY: Readonly<Record<string, string>> = {
  '语音输入': 'Voice input',
  '开启后，在打开语音输入的窗口按住 T 说话，松开发送。用本机自带识别时，她也会听出你每句话的语气（笑、哭、生气、难过、开心，只记这几个词，不存声音），攒成她对你今天状态的一个大概感觉，只放在内存里，几小时后忘掉。': 'In the window where you enabled voice input, hold T to talk and release it to send. With the built-in recognizer on this computer she also hears the tone of each sentence (laughing, crying, angry, sad, happy; only those few words are kept, never the sound) and builds a rough feeling of how you are today from them, in memory only and forgotten after a few hours.',
  '识别服务地址': 'Transcription service URL',
  '识别模型': 'Transcription model',
  'whisper-1 / 你的本地识别模型': 'whisper-1 / your local transcription model',
  '语言': 'Language',
  '识别服务密钥': 'Transcription API key',
  '本地服务通常可留空': 'Usually optional for local services',
  '兼容音频转写接口：录音会发到你填的识别服务地址，应用不保存。开启语音输入后，按住 T 说话，松开就转成文字发给她；她回答时你接着说的，会并进这次回答，或等她说完再发，没能发出去的才留在输入框。': 'A compatible transcription service: the recording is sent to the address you entered, and the app does not keep it. When voice input is on, hold T to talk; when you let go, your words become text and go to her. What you go on to say while she answers joins that answer or is sent after it; only what could not be sent stays in the input box.',
  '识别方式': 'Recognition', '本机自带识别（推荐）': 'Built-in recognition (recommended)', '兼容接口地址': 'Compatible address',
  '本机识别语言': 'Language you speak',
  '自动识别语言': 'Detect language automatically',
  '普通话': 'Mandarin', '粤语': 'Cantonese', '日语（日本語）': 'Japanese', '韩语': 'Korean',
  '选你说话时用的语言。常换语言可以选自动识别。这里与兼容接口共用设置，切换界面语言不会改动它。':
    'If Mandarin is selected, calls still use Mandarin even when the app is in English. Choose English for English calls, or automatic detection if you switch often. Both recognition methods share this setting.',
  '服务识别语言代码': 'Language code for the service',
  '填写服务支持的语言代码。留空时不发送语言参数，由服务决定。两种识别方式共用这个设置。':
    'Enter a code supported by the service. Leave it blank to omit the language parameter and let the service decide. Both recognition methods share this setting.',
  '免费，声音只在这台电脑上识别，不保存、不上传。第一次使用要先下载识别组件。开启语音输入后，按住 T 说话，松开就转成文字发给她；她回答时你接着说的，会并进这次回答，或等她说完再发，没能发出去的才留在输入框。':
    'Free; your voice is recognised on this computer only, never saved or uploaded. The first time, the recognizer is downloaded. When voice input is on, hold T to talk; when you let go, your words become text and go to her. What you go on to say while she answers joins that answer or is sent after it; only what could not be sent stays in the input box.',
  '导入离线识别组件': 'Import offline recognizer', '识别组件': 'Recognizer files',
  '声音': 'Voice',
  '朗读回复': 'Read replies aloud',
  '按下方选择的语音方案朗读；百炼由你的账号提供服务': 'Uses the voice provider below. Bailian uses your own account.',
  '系统声音': 'System voice',
  '系统语速': 'System speech rate',
  '心情影响系统语音（语速和音调）': 'Mood shapes the system voice (rate and pitch)',
  '朗读从哪里开口': 'When reading starts',
  '整句读（默认）': 'After the first whole sentence (default)',
  '第一句遇到逗号先读': 'At the first comma of the first sentence',
  '逗号先读：第一句里遇到逗号、前面的字够多（系统声音 4 个，百炼 8 个），就先读这一段，后面照旧整句读；都只读气泡里已经显示的字，从下一条回复起生效。':
    'At the first comma: once the first sentence reaches a comma after enough words (4 for the system voice, 8 for Bailian), that part is read at once and the rest by whole sentences as before. Only text already shown in the bubble is read. Applies from the next reply.',
  '停停说说': 'Pause and talk',
  '她说一小段可能停一下，或者说完一段就停下来等你接话；在哪停、停多久由 haiku 按她的心情和性格定（每条回复多问一次 haiku，占你的 Claude 用量），第一个字照样马上出来。默认关。':
    'She may pause after a little, or stop after a few sentences and wait for you to answer; where and how long is decided by haiku from her mood and character (one more haiku call per reply, on your Claude allowance). Her first word still appears at once. Off by default.',
  '试听系统声音': 'Test system voice',
  '音量': 'Volume',
  '完整回复后开始合成，百炼音频可边接收边播放；播放时暂停语音识别，减少回声误识别。口型为轻量近似。': 'Speech synthesis begins after the completed reply. Bailian audio can play as it arrives. Voice recognition pauses during playback to reduce echo. Lip sync is approximate.',
};
