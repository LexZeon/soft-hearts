/** 体验记录: the fixed words of the 2026-11-24 voice-gap rows (shared/voice/voice-gaps-journal.ts, shared/brain/stream-gaps-journal.ts, the new cancel causes and the first-char timer note). Authored copy only. */
import { CAMERA_LOCK_ENGLISH, CAMERA_LOCK_TEXT } from './camera-lock-text';

export const ENGLISH_VOICE_GAPS_UI_COPY: Readonly<Record<string, string>> = {
  // 2026-12-21: the call button's sentence, the line a call shows when it ends by itself, and those ends in the journal
  '像打电话一样聊天：直接说话就行，不用按任何键。她说话时你开口，她会放轻声音听着，听出完整的一句话才停；一声「嗯」她会接着说。你自己锁屏时先不听，解锁再接着。': 'Talk as on a phone call: just speak, there is no button to hold. If you start while she is talking, she lowers her voice and listens, and stops only when she makes out a full sentence; after a short "mm" she goes on. Lock the screen yourself and she stops listening until you unlock it.',
  '很久没说话，已自动挂断。': 'Nobody spoke for a while, so the call hung up.', '语音输入关了，通话已挂断。': 'Voice input was turned off, so the call ended.',
  '她睡着了，通话已挂断。': 'She fell asleep, so the call ended.', '桌宠不在屏幕上，通话已挂断。': 'She is not on screen, so the call ended.',
  '控制窗口收起来了，通话已挂断。': 'The control window was put away, so the call ended.', '麦克风断开了，通话已挂断。': 'The microphone disconnected, so the call ended.',
  '没有找到麦克风，通话已挂断。接上麦克风后再打一次。': 'No microphone was found, so the call ended. Connect one and call again.', '没有拿到麦克风权限，通话已挂断。允许之后再打一次。': 'Microphone permission was not given, so the call ended. Allow it and call again.',
  '系统默认的麦克风换了，通话已挂断。要用新的，再打一次。': "Your system's default microphone changed, so the call ended. Call again to use the new one.",
  '麦克风打不开，可能正被别的程序占用，通话已挂断。': 'The microphone would not open (another program may be using it), so the call ended.', '电脑的喇叭一直没醒，麦克风也开不了，通话已挂断。过一会儿再打一次。': 'The speaker never woke up, so the microphone could not open. The call has ended. Try again in a while.', '麦克风一直没有回应，通话已挂断。': 'The microphone never answered, so the call ended.', '麦克风没能打开，通话已挂断。': 'The microphone could not be opened, so the call ended.',
  '没有找到麦克风': 'no microphone was found', '没有麦克风权限': 'no microphone permission', '麦克风被占用': 'the microphone was in use', '麦克风没有回应': 'the microphone never answered', '电脑的喇叭一直没醒': 'the computer\'s speaker never woke up', '麦克风没能打开': 'the microphone could not be opened',
  '麦克风无法启动，请重新开启。': 'The microphone could not start. Turn it on again.',
  '系统默认的麦克风换了，收音已停止。要用新的，请再打开一次麦克风。': "Your system's default microphone changed, so listening stopped. Turn the microphone back on to use the new one.",
  '没有找到麦克风。接上麦克风后再打开一次。': 'No microphone was found. Plug one in and turn it on again.',
  '麦克风打不开，可能正被别的程序占用。关掉那个程序后再打开一次。': 'The microphone would not open; another program may be using it. Close that program and turn it on again.',
  '收音出了问题，通话已挂断。': 'The microphone stopped working, so the call ended.', '语音识别出了问题，通话已挂断。': 'Speech recognition failed, so the call ended.',
  '本机语音识别移除了，通话已挂断。': 'Local speech recognition was removed, so the call ended.', '她这一句回复出了问题，通话已挂断。': 'Her reply failed, so the call ended.',
  '这句话没有发出去，放在输入框里了。': 'That was not sent. It is in the text box.',
  '这句原本是说给{0}的，没有发出去，放在输入框里了。': 'This was meant for {0}. It was not sent and is in the input box.',
  '换角色时没有接上，通话已挂断。': 'The call could not go on after the switch, so it ended.', '这句话是换角色之前说的，没有发出去，放在输入框里了。原样发送就是在通话里对她说。': 'Said before the switch and not sent: it is in the input box. Send it as it is to say it to her in the call.', '这句话是换角色之前说的，没有发出去，放在输入框里了。': 'You said this before the switch, so it was not sent. It is in the input box.', '开了新对话，通话已挂断。': 'You started a new conversation, so the call ended.',
  '你打字发了消息，通话已挂断。': 'You sent a typed message, so the call ended.', '你点了停止，通话已挂断。': 'You pressed stop, so the call ended.',
  '语音或连接设置改了，通话已挂断。': 'Voice or connection settings changed, so the call ended.', '恢复了默认设置，通话已挂断。': 'Settings were reset to default, so the call ended.',
  '电脑睡眠过，通话已挂断。': 'The computer went to sleep, so the call ended.', '窗口刚才出了问题，已经重新打开，通话已挂断。': 'The window ran into a problem and was opened again, so the call ended.', '窗口出了问题': 'the window ran into a problem',
  '控制窗口收起来了': 'the control window was put away', '麦克风断开了': 'the microphone disconnected', '收音出了问题': 'the microphone stopped working',
  '语音识别出了问题': 'speech recognition failed', '本机语音识别移除了': 'local speech recognition was removed', '她的回复出了问题': 'her reply failed',
  '换了角色或她的设定': 'the character or her settings changed', '开了新对话': 'a new conversation', '你打字发了消息': 'you sent a typed message',
  '你点了停止': 'you pressed stop', '语音或连接设置改了': 'voice or connection settings changed', '恢复了默认设置': 'settings reset', '电脑睡眠过': 'the computer slept',
  // speech row: the error kind, the retry, which reply and sentence
  '连不上服务': 'could not reach the service', '等太久超时了': 'timed out', '被停掉了': 'was stopped', '服务拒绝了这次请求（4xx）': 'the service refused the request (4xx)',
  '服务那边出错了（5xx）': 'the service failed (5xx)', '服务没有给出声音': 'the service gave no sound', '其他原因': 'another reason',
  '重试了一次还是不行': 'tried a second time and it still failed', '第 {0} 条回复': 'reply {0}', '第 {0} 条回复的第 {1} 句': 'sentence {1} of reply {0}',
  '，重试一次后仍然失败': ', and still failed after one retry',
  // the causes of a cancelled reading (the first six had no English line until now)
  '她的下一条回复开始了': 'her next reply began', '你打断了她': 'you interrupted her', '电话挂断了': 'the call ended', '叫停了朗读': 'the reading was stopped',
  '朗读出错': 'the reading failed', '这条回复被换掉了（合并、换了上下文）': 'this reply was replaced (merged, or the context changed)',
  '你开口说话了': 'you started speaking', '桌宠窗口收起了': 'her window was put away', '换了模式、声音或设置': 'the mode, the voice or a setting changed', '窗口关了': 'the window closed',
  '你走开了，朗读安静结束': 'you stepped away and the reading ended quietly', '有一条取消的路没记原因': 'a cancel path that gave no reason',
  // 2026-11-24 12:26: why a reply that was shown was never read
  '你的下一句话先到了，这条没交给声音': 'your next line arrived first, so this reply was not handed to her voice', '这条回复没有语气评估，没交给声音': 'this reply had no mood reading, so it was not handed to her voice',
  '这段话没处理完整，这条没交给声音': 'your passage was not fully handled, so this reply was not handed to her voice', '交给声音以后，声音一直没来要第一句': 'handed to her voice, which never asked for the first sentence',
  '窗口没显示，这条没读': 'the window was not showing, so it was not read', '新的一轮已经开始，这条没读': 'a new turn had already begun, so it was not read', '气泡还没就绪，这条没读': 'the bubble was not ready, so it was not read',
  '这条太长，没法朗读': 'this reply is too long to read aloud', '声音设备一直没醒，字出来太久了，没再念': 'the sound device never woke; her words had been up too long to read them out', '声音设备还没醒，这条没来得及出声': 'the sound device was still asleep, so this reply had no chance to be heard',
  '声音拿到了第一句，但一直没响': 'her voice had the first sentence but never made a sound',
  '一开始没读出来（{0}），又补读了一次': 'not read at first ({0}), then read once after all',
  // per-sentence timing
  '这条回复每一句的合成和空档时间': 'Synthesis time and gaps for each sentence of this reply', '第 {0} 句 {1} 合成 {2} 秒': 'sentence {0}, {1}, synthesis {2} s', '前面空了 {0} 秒': '{0} s of silence before it',
  '（被取消）': ' (cancelled)', '（出错）': ' (failed)', '第 {0} 条回复：': 'Reply {0}: ', '；': '; ', '系统语音': 'system voice', '百炼': 'Bailian', 'Drama 3': 'Drama 3', '其他': 'other',
  // where a reply's text stopped arriving
  '这条回复的文字到达得有多连贯': 'How steadily the text of this reply arrived', '当时没有在等什么': 'nothing was pending', '当时有一个括号标记没写完': 'a bracketed tag was unfinished',
  '当时停在强调符号上': 'it stopped on an emphasis mark', '当时有一段字在协议里等着放行': 'some text was held back by the reply protocol', '模型的字没有隔开过': 'the model’s text never paused',
  '模型的字最长一次隔了 {0} 秒（到第 {1} 个字；{2}）': 'the longest pause in the model’s text was {0} s (at character {1}; {2})', '，送出给气泡的字最长隔了 {0} 秒（到第 {1} 个字）': ', the longest pause in the text sent on to the bubble was {0} s (at character {1})',
  '；共收到 {0} 段': '; {0} chunks received',
  // 2026-11-25 a change that waited for her to finish
  '一项设置的改动等她说完才生效，没有打断她': 'A setting change waited until she had finished, so she was not cut off', '{0}（{1}，{2}）': '{0} ({1}, {2})',
  '换了连接': 'the connection changed', '她的角色设定变了': 'her character text changed', '关掉了看': 'sight was turned off', '她读过的内容被删掉或改了': 'something she had read was deleted or changed', '关掉了「允许记录」': '“Profile recording” was turned off', '她正在回复': 'she was replying', '她正在朗读': 'she was reading aloud',
  // first-char
  '；这一行是定时器收尾时写的（回复结束约 15 秒后），不是第一个字出现的时刻': '; this line was written by the settle timer (about 15 s after the reply ended), not when the first character showed',
  // What turning the microphone on means (the consent dialogs: electron/safety/agent-channel/tools/setting-values.ts), with what a locked screen does (2026-12-28)
  [CAMERA_LOCK_TEXT]: CAMERA_LOCK_ENGLISH,
  '锁屏了，先不看': 'Screen locked · not watching',
  '打开后会用麦克风听你说话，停顿时转成文字发给她；声音只在这台电脑上识别（用本机识别时）。你自己锁屏时，麦克风和摄像头先停，解锁再接着；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。随时可以关。': 'Once on, the microphone listens to you and your words are sent to her as text when you pause. Sound is recognised on this computer only (with local recognition). When you lock the screen yourself, the microphone and the camera stop until you unlock it; when the computer locks itself because nobody touched it, she goes on listening. When it cannot tell, it counts as you. To tell the two apart, how long ago you last touched the keyboard or mouse is read once at that moment; it is not saved, sent or told to her. You can turn it off at any time.',
  '打开后会用麦克风听你说话，停顿时转成文字发给她；识别方式是「兼容接口地址」：每段话会发到你填的识别服务地址，应用不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。随时可以关。': 'Once on, the microphone listens to you and your words are sent to her as text when you pause. The recognition method is a compatible address: every phrase is sent to the recognition address you entered, and the app keeps no recording. When you lock the screen yourself, the microphone and the camera stop until you unlock it; when the computer locks itself because nobody touched it, she goes on listening. When it cannot tell, it counts as you. To tell the two apart, how long ago you last touched the keyboard or mouse is read once at that moment; it is not saved, sent or told to her. You can turn it off at any time.',
  '通话时麦克风一直开着在听（不用按 T），你说完她就接；她说话时你开口，她会放轻声音听着，听出完整的一句话才停，一声「嗯」她会接着说。声音只在这台电脑上识别，不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着，不会挂断；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。默认没人说话也不挂（可以设几分钟后挂），随时可以挂。朗读用百炼或 Drama 3 时，通话会让朗读次数变多（会计费），她先"嗯"一下的几个小片段也要生成一次；系统声音免费。': 'During a call the microphone is on and listening all the time (no need to press T), and she answers when you finish. If you speak while she is talking, she lowers her voice and listens, and stops only for a whole sentence; a short “mm” and she goes on. Sound is recognised on this computer only and no recording is kept. When you lock the screen yourself, the microphone and the camera stop until you unlock it and nothing is hung up; when the computer locks itself because nobody touched it, she goes on listening. When it cannot tell, it counts as you. To tell the two apart, how long ago you last touched the keyboard or mouse is read once at that moment; it is not saved, sent or told to her. By default the call does not end when nobody speaks (you can set a number of minutes), and you can hang up at any time. With Bailian or Drama 3 a call means more reading, which is charged, and her few short “mm” clips have to be made once too; the system voice is free.',
  '通话时麦克风一直开着在听（不用按 T），你说完她就接；她说话时你开口，她会放轻声音听着，听出完整的一句话才停，一声「嗯」她会接着说。识别方式是「兼容接口地址」：通话里每段话会发到你填的识别服务地址，应用不保存录音。你自己锁屏时，麦克风和摄像头先停，解锁再接着，不会挂断；电脑没人动自己锁的，照旧听着；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。默认没人说话也不挂（可以设几分钟后挂），随时可以挂。朗读用百炼或 Drama 3 时，通话会让朗读次数变多（会计费），她先"嗯"一下的几个小片段也要生成一次；系统声音免费。': 'During a call the microphone is on and listening all the time (no need to press T), and she answers when you finish. If you speak while she is talking, she lowers her voice and listens, and stops only for a whole sentence; a short “mm” and she goes on. The recognition method is a compatible address: every phrase in the call is sent to the recognition address you entered, and the app keeps no recording. When you lock the screen yourself, the microphone and the camera stop until you unlock it and nothing is hung up; when the computer locks itself because nobody touched it, she goes on listening. When it cannot tell, it counts as you. To tell the two apart, how long ago you last touched the keyboard or mouse is read once at that moment; it is not saved, sent or told to her. By default the call does not end when nobody speaks (you can set a number of minutes), and you can hang up at any time. With Bailian or Drama 3 a call means more reading, which is charged, and her few short “mm” clips have to be made once too; the system voice is free.',
};
