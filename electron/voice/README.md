# 声音（voice）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

她说话的那一段：把回复一句一句读出来，读的时候气泡和声音对得上，取消、换角色、停止时立刻停，停了的那一句不会再冒出来。还有语音通话（你说一句，她接一句，中间可以打断）、她说话时不让电脑睡着、用来显示的每月额度（付费语音）。

用户感觉到的是：她开口的第一个字要快，读的和看到的是同一句，你按停她就停，换了人她不接着读上一个人的话。

## 2. 文件在哪

- 两个文件夹：`electron/voice/`、`shared/voice/`。
- `src/voice/` 也存在（2026-11-16 核实），里面是朗读的界面和语音通话的部件，例如 `src/voice/voice-call/barge-in.ts`（有人盖着她说话的声音检测；2026-11-19 起只打开"盖着她听"，不让她停）、`src/voice/speech.ts`、`src/voice/reply-speech.ts`。
- `reading-steps.ts`（2026-12-24）：每条朗读停在哪一步（只在内存）；15 秒没下文就写记录时，带上第几句、哪一环、几秒（`shared/voice/reading-stuck.ts`，记录）。
- **通话多久没人说话才自动挂断（I-298，2026-12-14）**：设置 `callHangUpMin`（永不 / 2 / 5 / 15 / 30 分钟，默认永不；清单在 `shared/foundation/call-hang-up.ts`，旋钮 `VOICE_CALL_KNOBS.hangUp.choicesMin` 读它）。`VoiceCallController` 每秒检查时问端口 `silenceHangUpMs()`（`VoiceCallHost.hangUpAfter`，由 `electron/wiring/senses-voice-input-wiring.ts` 接上设置），null 就是永不，所以通话中改设置下一秒生效；`silence` 之外的结束（挂断、语音输入关、窗口藏起、她睡着、退出）不受影响；换人物不挂（没有新增结束原因）。保温（`holdWarm`）没人说话时不发请求。测试 `tests/i298-call-hang-up.test.ts`，变异 `I298-*`（`scripts/dev/mutations/voice.json`）。记录 `docs/claude/2026-12-14-i298-call-hang-up-setting.md`。
- **正在接通时就能挂（2026-12-24）**：通话还没接上、麦克风还在路上时，视图带 `connecting`（哪个窗口），每个通话按钮（小窗、聊天页、全屏输入框）已经是「挂断」，点一下当场结束；`asking` / `press` 记最后一次点的是什么，迟到的旧答复不改按钮；双击的第二下（`event.detail > 1`，系统自己的双击时间）不算。麦克风开了而电话没算开始（`openCallMicrophone` 里广播抛错）时关回去。测试 `tests/hang-up-while-connecting.test.ts`，变异 `HU1224-*`。记录 `docs/claude/2026-12-24-hang-up-while-connecting.md`。
- **通话里的时间和挂断（2026-12-25）**：等多久一类只在一次运行里用的时间走运行时钟（静音挂断取运行时长和墙上时间里长的那个）。小窗、聊天页里打电话的那个按钮，在窗口还没听到麦克风时按挂断发 `setVoiceCall('connecting')`：照样挂，不停她正在念的话。记录 `docs/claude/2026-12-25-audit-c642-643-call.md`。
- **打着电话用户自己锁屏（2026-12-28）**：不挂断，麦克风和摄像头先放开，解锁再接着；视图带 `locked`，两个窗口写「锁屏了，先不听」。「先想好」拿去的半句也作废。下一句的私下说明多一行几点到几点没听到（`shared/voice/call-locked-note.ts`，只一次）。判断和接线在感知那边，见 `electron/senses/README.md`。记录 `docs/claude/2026-12-28-call-when-locked.md`。
- **通话中换角色（I-298，2026-12-21）**：通话接着打。`VoiceChatHost.changing()` 把收音交给新角色（`voice-handover.ts`）：换之前的话识别完作为草稿还给用户，换完之前的话等 `arrived` 才交出去。换角色或换模型的新代码要包在 `changing()`（或 `cards-sync-wiring.ts` 的 `whileSheChanges`）里，不然通话会因为范围变了而挂断。挂断时 `forget()` 丢掉还没识别的录音。退回输入框的话在通话里原样发送走 `VoiceChatHost.say()`，算一句说的话，不挂断。测试 `tests/call-character-switch.test.ts`，变异 `SW-*`。记录 `docs/claude/2026-12-21-call-survives-switch.md`。
- 通话里她的快速回应（嗯、啊）也动口型：`src/voice/voice-call/filler-mouth.ts` 在声音真的响起时给口型一个张开的倍数，`shared/behaviors/voice-call/mouth.ts` 定类别和范围；说话来源 `'filler'` 与回复的来源并列，互不清除；整屏 Unbound 经 `setAmbientAudioSpeaking(on, shape)` 的第二个参数和 `unbound:filler-mouth`。
- 公开页：
  - `electron/voice/index.ts`（导出 `SpeechRuntime`、`speechSynthesizer`、`FishBudget`、`CompletedReplySpeech`、`SpeechPlaybackActivity`、`CallOffers`、`CallStreamingSpeech`、`CallVadBridge` 等）
  - `shared/voice/index.ts`（导出 `TtsConfig`、`DEFAULT_TTS_CONFIG`、`formatReplyBubbles`、`VOICE_CALL_KNOBS` 等）
- 接线：`electron/wiring/voice-wiring.ts`（它要什么、给什么的类型在 `voice-needs-wiring.ts`），入口 `wireVoice(needs)`，`register(partIpc('voice'))`。
- `voice-wiring.ts` 还替感知转出了 `VoiceChatHost`（不在声音的公开页上，原因是会和大脑的部分成环）。
- 留在 `electron/main.ts` 的：
  - 退出时三行：`speechPlaybackActivity.dispose()`、`speechRuntime.stop()`、`voiceCall.dispose()`；
  - 窗口事件里的朗读清理；
  - 聊天一轮里的"冻结语气"调用（名字从 `voice.provides` 取）。
- 语音输入（听用户说话，`voiceHost`、`foregroundAsr`）归感知，不在这里。
- 语音输入和通话的每一轮，私下说明里多一句"这是语音识别转来的文字，可能有错字"（I-158，`shared/voice/speech-recognition-note.ts`，端口 `speechNote`；英文角色给英文版）；打字不经这里，不加。
- 语音输入和通话的每一段可以带画面了（I-161，端口 `look`，`electron/senses/voice-look.ts`）：话里请她看就截一帧，开着「发图片」时每段带小画面；帧在写给 Claude 那一刻再问一次（这一段还在、还是这次通话），段结束就丢。带了帧时私下说明里多一句和打字那一轮同样的感知话（`shared/brain/call-frame-note.ts`，共用 `attachedFramesWords`）；请她看却没拿到画面时说"这一轮没有画面"（中英文）。请她看的那一段截图附图用了多少毫秒，记进通话那一轮的日志（`lookMs`）。
- I-161 语义看：端口 `senses`（`electron/senses/sense-router/voice.ts`）。新的一段话一交给反应判定就同步交给 I-040 判断（不等它）；她第一个字出来时告诉反应判定和判断；写给 Claude 那一刻读一次"刚看到的事实"放进私下说明；段结束（`done`）和挂电话（`revoke` 里的 `end`）就忘掉。
- I-189（`docs/claude/2026-11-22-i189-pose-uses.md`）：窗口里她的朗读有两个可以让它停下的主人：喂食（B06）和"你转开或走开了"（`src/voice/away-read-pause.ts`，停在一句说完的地方，转回来接着念，一直不回来就安静结束、剩下的只留在气泡里）。两者共用一个暂停（`src/voice/shared-pause.ts`：第一个按住就停，最后一个松开才接着念）。通话里你侧过脸开口不算插她的话：`MediaInput` 的 `overHerHeld`（接线 `src/wiring/user-attention-wiring.ts`），读数来自主机的姿势（只在「姿势识别（本机）」开着时有）。
- I-164 读法：角色卡的声音里多一张「显示的字 → 读的字」小表（`shared/foundation/character-voice-reading.ts`，最多 24 条，可只给某一个服务商，单个字的口癖只在单独出现时才读）。只在两个出口、`speakableText` 之后用一次：云端声音在 `electron/voice/speech-runtime.ts` 的 `speak`，系统声音在 `src/voice/speech.ts` 的 `speak`（纯函数在 `shared/voice/reading-map.ts`）。气泡、聊天记录、记忆、日记、分段、边说边演和读到哪了都按显示的字，不经过这张表；没有表的角色读出来和以前逐字一样。通话里的快速回应和喂食提示音是应用自己的固定几个字，不经这张表。
- I-161 A：一段只带「发图片」小画面时，任务上多一个 `callGlance` 标记，通话里的聊天进程据此把小画面留到挂电话（`electron/brain/call-glances.ts`）；打字聊天从不设。已有旧小画面时，私下说明多一句"前面几句附的小图是那时候的样子"（`callPastGlancesNote`，中英文）。
- 保存她念出来的声音（开发版内部测试工具，2026-11-24，记录）：`electron/voice/voice-keep/`（`availability.ts` 是唯一的门：开发版和源码运行才有；`recorder.ts` 在 `SpeechRuntime.speak` 里接她这一句的合成音频，只认来源 `her-reading`；`store.ts` 写 `<配置目录>/voice-keep/<日期>/` 下的 .wav 和小文件、按天数删整天文件夹、清空、量大小；`host.ts` 管开关、天数、每小时清理、2 GB 上限；`channel-tool.ts` 是内部通道的 `voice_keep` 工具，打开要用户原话加弹窗）。接线 `electron/wiring/voice-keep-wiring.ts`，控制窗口那一节 `src/settings/voice-keep-panel.ts`（稳定版隐藏）。系统语音录不下来；通话里的快速回应和喂食提示音不走这条路，不存；不进备份、诊断、角色卡；没有任何模型读它。测试 `tests/voice-keep.test.ts`，变异 `VK1`～`VK9`。

## 3. 从哪进、谁调用它

- main.ts 在原来造语音通话的那一行调用 `wireVoice(...)`（聊天的 Claude 进程紧跟着要读通话的计时）。
- `voice.register(partIpc('voice'))` 在录制器里，位置是原来朗读处理函数的位置。注册的有：朗读、租约、取消、喂食提示音、语音通话和 VAD、两个 TTS 页面、Drama 3 的三个操作。
- 保存步骤：`saveTtsKey`、`saveStopsSpeech` 是接线文件的顶层函数，顺序由 main.ts 的 `wireSaveSettings` 列表给出。
- 朗读相关的函数（都在 `voice.provides` 里）：`cancelCompletedReply`、`replySpeechBusy`、`clearReplySpeech`、`cancelReplyStyle`、`dropReplySpeechOwner`、`beginInitiativeSpeech`（主动说话前冻结语气）。
- IPC：接线文件 `electron/wiring/voice-wiring.ts` 里有 21 处 host 调用（按文本粗数，2026-11-16 核实）。
- 时钟和生命周期：没有时钟条目。

## 4. 它守着的规矩

- **一次回复只朗读一次，取消、迟到、换上下文的结果不能覆盖新状态。** 整句朗读计划（`CompletedReplySpeech`）和它的显示核对（`withCompletedPrefixProof`）守着这条。测试：`tests/completed-reply-commit.test.ts`、`tests/completed-reply-ready-expiry.test.ts`、`tests/completed-prefix-proof.test.ts`。
- **她开口时不让电脑睡着（租约）**，但只有她真的在屏幕上、气泡在显示时才能开始。测试：`tests/speech-playback-admission.test.ts`（控制窗口的租约不查"她在屏幕上"，会失败）、`tests/r34-playback-host.test.ts`。
- **朗读默认开，默认用她自己的乐器声（免费，本机现合成；I-288 第 2 批，2026-12-11 起替代系统语音，记录）；付费语音（百炼、Fish）默认关。** 这是 CLAUDE.md 的规矩。乐器声是 `TtsProvider` 的 `instrument`：不是云端声音（`isCloudTtsProvider` 不认它），走和云端声音同一个播放器（`isPlayerTtsProvider`），主机从不为它合成、取消或释放。旧配置里用系统语音的角色和全局默认启动时换一次（`instrument-migration-step.ts`，记录在 settings.json 的 `instrumentVoiceMigration`，主机拥有；控制窗口「声音」那一行可以一键换回）。Drama 3 有月度额度（I-070），测试：`tests/i070-drama3.test.ts`。
- **逐句朗读的前缀要证明它是这一回复的。** 测试：`tests/r27-prefix-host-caller.test.ts`（4b 记录：提交前不再查朗读开关，这一条没有测试失败，是原有缺口）。
- **念什么、在哪儿断（2026-12-25，记录）**：没合上的动作描写（`（…`、`(…`、`*…`）不按里面的句号切开（`shared/voice/reply-segments.ts`，最多 600 字、到行尾为止；回复写完、这一段已经过完而记号还没合上，就照常分句），没合上的「（」只不念到这一句结束（记录），不念的动作不限长度（`speakable-text.ts`）。系统声音改嗓子从下一条回复起生效；它长时间不报进度也不报结束时算这一句结束（`src/voice/speech.ts` `SYSTEM_STUCK_MS`）。声音设备开着却不走钟时，嘴和脸的数据先扣下，钟走了按真正的时间重发（`src/voice/standing-clock.ts`）。测试 `tests/c642-reading-*.test.ts`，变异 `C642R-*`。
- **气泡跟着声音走（I-165，2026-11-20）**：开着朗读时，她的气泡在一句开始出声时才出这一句，第一句之前是"……"；没开朗读、声音出错或额度用完、被打断、只演不说、卡住时照旧马上全出；控制窗口的聊天页不变。顺序因此倒过来：**声音永远不等气泡的绘制回执**（主会话 11-20 转来）：跟着声音的回复只要气泡为它立着（"……"或这条回复的任何一段，画没画完都行）就开口，一句在它出声时显示；慢的、丢掉的回执（回复窗口或 Unbound 页面）只让气泡晚一点。
  - 宿主：`CompletedReplySpeech` 在接受回复时冻结 `follow`（旋钮 `shared/voice/bubble-follow/knobs.ts` 的 `mode` 不是 `'off'`），跟着时 `proofEnd` 为 0；`CompletedPrefixProof` 的 `end` 0 只看端口 `following()`（气泡此刻为这条回复立着的字，必须是这条回复的开头）；`withCompletedPrefixProof` 和播放许可这时核对 `followingText()`，不要绘制回执；气泡看不见时最多等 `proofWaitMs`（30 秒），等不到就取消这条朗读，气泡全出，不会挂住。旋钮 `'off'` 和不跟着的路照旧要显示证明。
  - 朗读的窗口：`VoiceOutput` 的 `onSegmentHeard` 报每句"出声 / 念完 / 没话可念（舞台说明）"，用宿主的句子序号；本窗口的 `BubbleFollowView`（`src/voice/bubble-follow-view.ts`）收，经 `speechChannel` 给另一个窗口，经 IPC `noteReplySpeechHeard` 给全屏 Unbound 的气泡（`electron/unbound/bubble-hold.ts`）。
  - 同一条 IPC 还有一个和声音无关的 `'shown'`（I-304，编号 -1）：这个窗口把这条回复最后一个字画出来了。`registerReplyFacts` 只把它交给 `links.shown`（主动部分的「她等你回答」），不碰朗读计划、气泡和通话的账。
  - 纯状态机 `shared/voice/bubble-follow/follow.ts`（两个窗口和宿主共用）：整句 / 逐字（逐字按这一句估计的音频时长，学她前几句真实的速度）、卡住的保险（第一句 5 秒起字按阅读节奏一句一句出，不再一次全出，见下面"声音设备慢"；"第一句"指第一句有话可念的，回复以动作描写开头时也一样；下一句 4 秒、一句最多 30 秒仍是剩下的字全出）、喂零食时暂停这些钟。
  - 测试：`tests/bubble-follow-core.test.ts`、`tests/bubble-follow-host.test.ts`（真的回复窗口和真的朗读处理函数：在"……"上就开口、后面的句子不等前一句画出来、全屏 Unbound 页面一直不报告时照样按时开口、通话里被打断后下一条也按时开口、取消后迟到的画不复活、气泡看不见时不挂住）、`tests/bubble-follow-voice.test.ts`、`tests/bubble-follow-window.test.ts`、`tests/bubble-follow-unbound.test.ts`、`tests/bubble-follow-journal.test.ts`；变异 `BF1`～`BF9`、`V5`（声音）、`BF-S1`～`BF-S4`（舞台）、`BF-B1`（大脑）、`BF-U1`～`BF-U2`（Unbound）。记录 `docs/claude/2026-11-20-bubble-follows-voice.md`。
- **她开口前先叫醒耳机（I-150，2026-11-22）**：每个窗口的共用输出（`src/voice/audio-output.ts` 的 `SharedAudioOutput`）带一个叫醒器（`src/voice/output-wake/wake.ts`，旋钮 `src/voice/output-wake/knobs.ts`）。快要说话时（`VoiceOutput` 的 `prewarm` / `wakeForReply` / `openReply` / `speak` / 试听；接线里发消息和 `beginChat` 归这个窗口时）在已有的上下文上放一段听不见的极小信号，最后一次使用后留 `KEEP_AFTER_MS` 就停，从不一直放；冷着时云端播放器把第一块排到叫醒满 `WAKE_LEAD_MS` 之后，系统语音交给系统前等剩下的毫秒，热着不等。守着的规矩：叫醒信号不经过朗读播放器，从不算"她在说话"（嘴、口型音量、气泡、说话保持）；朗读关着或音量 0 不叫醒；**从不为它新建上下文**（2026-11-05 的卡顿）。等的时间记进逐句记录和 `reading-time` 的可选 `wakeHoldMs`。测试 `tests/output-wake.test.ts`，变异 `WAKE1`～`WAKE5`。记录 `docs/claude/2026-11-22-wake-headphones.md`。
- **她的口型数据跟着声音的时间走（I-286 后续，2026-12-08，记录「长朗读和暂停后的对时」）**：云端语音每块声音的响度和元音帧不再一到就全发，`src/voice/face-timeline/` 按声音的时钟留着，只发 20 秒以内要播的（很长的朗读后半程嘴照样跟声音）；喂零食暂停时发 speech-face 提示 `hold`，各个接收方丢掉还没播的（不算结束），继续时按新时间重发。只有数字，没有声音；`hold` 过同一条校验。测试 `tests/i286-face-timeline.test.ts`，变异 `FT*`。
- **系统语音念的时候嘴也有元音（I-286 第 4 步，2026-12-08，记录「第 4 步：系统语音和其他念出来的」）**：`system-shadow/` 用同一个本机系统声音、同样的语速安静地再念一遍（Windows 用 WinRT 的 OneCore 声音，和 Electron 里浏览器用的同一套；macOS 用 `say`，没在 Mac 上试过），读出元音帧和词的位置，只把数字发回窗口；声音读完就丢，文字只给本机引擎，不记日志，没有网络。通道 `systemVoiceShadow`、`prepareSystemVoiceShadow`（两个窗口都能用，`electron/wiring/voice-shadow-wiring.ts`）只收声音名、语言、语速、≤200 字的文字。不拿别的声音顶替：名字和语言不完全一样就没有影子，嘴照旧打节拍。同一时间只念一句，卡住就关掉，连续失败 3 次关到重启。测试 `tests/i286-system-shadow-host.test.ts`，变异 `V-shadow-*`。
- **声音设备慢：聊天期间别让它睡，卡住时字不干等（2026-12-01）**：这台电脑上声音设备睡着后重新打开要 10 多秒到 28 秒（系统日志里设备 D0 进出、Stream Start 晚到），而热着时只要 0.3 秒。
  - 不让它睡：`KEEP_AFTER_MS` 从 20 秒改成 3 分钟（代价：这段时间电脑不会因为没声音而睡，耳机/喇叭不断开）；你在聊天框里第一下按键或开始选字就叫醒一次（`src/voice/typing-wake.ts`，冷却 `TYPING_WAKE_COOLDOWN_MS` 20 秒，不读也不记内容，没有上下文时不建）。
  - 卡住时字不干等：`src/voice/device-watch.ts` 在她要出声时每 100 毫秒看一次共用上下文的时钟（`SharedAudioOutput.clockProbe()`，从不建上下文）；超过 `DEVICE_STUCK_MS`（1.5 秒）时钟还没走，就发"设备慢"（`onSegmentHeard` 之外的单独一条：本窗口 `BubbleFollowView.slow`、`speechChannel` 的 `deviceSlow`、IPC `noteReplySpeechHeard` 的 `'slow'` 到全屏 Unbound 的 `UnboundBubbleHold.slow`，只管显示）。`shared/voice/bubble-follow/follow.ts` 收到后（或第一句等了 `firstStallMs`，现在 5 秒）开始"按阅读节奏出"：每句显示后停 `paceBaseMs + 字数 × pacePerCharMs`（夹在 `paceMinMs`～`paceMaxMs`，和没开朗读时气泡同一条公式）再出下一句；声音后来响了（第一句 `'start'`）就结束这个节奏，已显示的从不收回、不重出。热着（0.3 秒出声）时这一切都不发生，和以前逐位一样。下一句卡住、一句念不完那两条保险不变。
  - 选设备不再能卡住她的声音：`OutputSink` 的 `choose()`（用户排过「听」列表时会 `enumerateDevices()`）加了 2 秒时限，超时就用当前设备。
  - 第一个 context 先等无声媒体元素（`src/voice/media-wake.ts`，主会话测量：冷引擎时直接建 13 秒且是空输出，元素播着时建 49 毫秒且是真的）：`SharedAudioOutput` 的 `warm()`、第一次开声音、重建三处先 `hold()` 元素，30 秒没好或被拒就照旧直接建；叫醒信号开着时也持有它，一起停；跟着「听」列表的设备；没有 `Audio` 的环境走老路。测试 `tests/media-wake.test.ts`，变异 `V-media-*`。
  - 疑似哑的 context：`build()` 用了 ≥ 9.5 秒（`AUDIO_CONTEXT_MUTE_BUILD_MS`，Chromium 输出设备授权 10 秒超时，之后时钟走但没有声音）就标 `suspectedMute`，由 `replaceWhenIdle` 在没人占着、没人等时重建，一个窗口最多两次、两次之间至少 30 秒，第二次还慢就留着。
  - 记录：`reading-time` 的可选 `deviceMs`（从要出声到时钟走起来，下限，100 毫秒精度）和 `textFirst`（`none` / `device` / `synth`，字有没有没等声音；老记录没有）；日志页只在设备慢（≥0.5 秒）或字没等声音时多说一句。
  - 测试 `tests/device-slow.test.ts`（13:28 重放：设备时钟停 12 秒再走）、`tests/bubble-follow-host.test.ts`；变异 `V-slow-*`、`V-typing-*`。
- 预装角色跟随新预设乐器（I-296，`preset-instrument-follow-step.ts`）：一次、绝不盖掉用户之后的选择。I-288 的记录 `cardsDone` 还是 false 时不跟随也不记录（等角色卡写完的下一次启动）；先把 id 写成 `followPending`，再写角色卡，最后记成 `followed`；上次没记完的 pending 下次启动直接记成完成、不换任何卡；角色卡没写成也记成完成，不再重试（想用大提琴自己选）。测试 `tests/i296-cello-follow.test.ts`、`tests/i296-follow-after-i288.test.ts`，变异 `V-I296-*`。记录 `docs/claude/2026-12-14-deepseek-c592-fixes.md`。
- **换角色时，正在读的那句被取消。** 测试：`tests/character-context-lifecycle.test.ts`（4b 记录：`clearReplySpeech` 不取消正在读的那句，这一条没有测试失败，是原有缺口）。
- **一条回复里没有一个字是她的，通话里她也说一句短话（2026-12-22，`voice-companion.ts` 的 `fill`）**：以前是没声音，用户的话退回输入框。记录 `docs/claude/2026-12-22-envelope-words.md`。
- **语音那一轮也先去掉她的边说边演标记（2026-11-20）**：`voice-leg-run.ts` 在交给这一轮之前过 `SpeechBeatFilter`，念出来的、气泡、存档和回声检查都是干净的字。**通话里还演（2026-11-20 收尾）**：通话这一段（边读边写的那条路）经 `voice-call/beats.ts` 的 `CallBeats` 用大脑的同一个 `SpeechBeatTurn`（端口 `speechBeats`，接线在 `senses-voice-input-wiring.ts`：开关 `gateEnabled('speechBeats')`、同一个拍子文件）：开关开着才在这一段的人设里加那一句（通话版：每条回复都要说出话来，不写"整条只有标记"），拍子在它前面的字显示之前经 `desk:voice-conversation` 的 `'beats'` 事件发出，窗口等通话自己的朗读念到那一句（同一个 `speechFace` 开始事件）再演；被打断、朗读取消、停止、合并、出错：没演的作废。通话外的语音回复只去标记，不演。拍子文件按一句话（整段语音）的第一段回复记一次。测试：`tests/i091-call-step4.test.ts` 后几条、`tests/speech-beats-call.test.ts`；变异 `SB18`、`SB-C1`～`SB-C12`。记录 `docs/claude/2026-11-20-speech-beats-2-4.md`、`docs/claude/2026-11-20-speech-beats-leftovers.md`。
- **通话跟着她进出 Unbound（v1 第 3 步）**："在屏幕上"按 `electron/voice/voice-call/surface.ts`（她因为出去而被收起的桌宠窗口算）；通话状态多 `out`（她在外面，通话所在的窗口隐藏着也读通话回复，`shared/voice/voice-call.ts callReadsOut`）和 `wake`（没在通话、她在外面听她的名字）；`via: 'name'` 只能由宿主在听名字的那个窗口发起（`VoiceCallHost.called`）。测试：`tests/unbound-call.test.ts`、`tests/voiceprint.test.ts`。
- **念她的窗口没了**（2026-12-21）：`speaking-owners.ts` 的 `gone(窗口)` 在主进程收掉说话和快速回应（全屏里的嘴）；通话以 `page-gone` 结束，下一个画面用 `viewFor` 问到一次原因。
- **认出 3 个字就打断（I-204，2026-11-23，记录）。** 判断仍在 `shared/behaviors/interrupt/judge.ts`（旋钮 `knobs.ts`：`minChars` 3、`echoMatchRatio` 0.7）：她说话时识别出 3 个字以上（汉字一个算一个，英文一个词算两个，"嗯啊"也算）就打断，不看音量和时长，没有叫停词表、没有语气词过滤；先查回声：`echoMatch` 是"认出的字最少改几个字能变成她那段话里连着的一截"换成的比例，到 0.7 就是她自己的声音。比的那段由 `VoiceCallHost.herText` 给（通话里：读的窗口报告的这一句和上一句，再往后 12 个字，`voice-call/interruption.ts` 的 `echoWindow`；不知道时用她整段在读的字）。通话里被打断时，`InterruptionLedger` 按读的窗口报告的句子起止（`noteReplySpeechHeard` → `VoiceCallHost.sentenceHeard`，句子位置来自 `CompletedReplySpeech.segmentRange`）记下断点，下一轮的私下说明（`shared/voice/call-cut-note.ts`，中文或英文）告诉她：被打断了、断在哪一句或两句之间、已经念出声的、原本还想说的（`CallStreamingSpeech.writtenText`，打断后还在写的也算；只是信息，不接着念、不另存）、你打断时说的那句（门的 `interrupted` 端口带过来，只进这条说明）。体验记录 `held`/`interrupt` 多 `chars`、`match` 两个数，新行 `by: 'chars'`（旧行的 `sentence`/`command` 照样能读）。测试 `tests/i204-barge-in.test.ts`；变异 `I204-*`。下面 11-19 那条的"成句""叫停话""4 个字""有声 0.5 秒"已不再适用。
- **打断只认明确、成句的话（2026-11-23 被上一条换掉）。** 她说话时声音本身（音量、语音检测）不让她停：窗口只是"盖着她听"（`src/senses/MediaInput.ts` 的 `overHer`），麦克风的开口信号也不再停朗读（`voice-conversation-session.ts speechStarted`）。识别出字后由 `electron/voice/utterance-gate.ts`（判断在 `shared/behaviors/interrupt/judge.ts`，旋钮 `shared/behaviors/interrupt/knobs.ts`）决定：成句的话或叫停话（`STOP_COMMANDS`）让她停，通话里由 `VoiceCallHost.heardOverHer` 记打断、停逐句朗读、下一轮私下说"没说完"；语气词、半句、她自己的回声、通话里短或轻的"杂音嗯"都不发、不显示、不存，只记 `voice-call` 的 `held` 次数。窗口不再调用 IPC `voiceCallBargeIn`；2026-11-22 I-177 第 2 批把这个通道删了（换成 `callDevicesAsk`）。测试：`tests/interrupt-gate.test.ts`（变异 V32–V41）、`tests/i091-voice-call.test.ts`（打断只送到她的下一次语音请求，只一次）。`tests/i099-smart-turn.test.ts` 管的是"这句话说完了没有"（智能断句），不是打断。
  - 2026-11-20：通话里自己的逐句朗读也算"她在说话"（`herVoiceFrom` 的第三个参数 `callStreamingSpeech.reading()`，接线里用 `voice-call/playing.ts`），所以朗读中的"嗯/对"被挡住。体验记录：`interrupt` 带 `overHer`，被取消的 `reading-time` 带 `cancelBy`（谁取消的，`read-cancel-cause.ts`），通话 `end` 的 `reason` 词不再被说明覆盖（说明在 `note`）。见 `docs/claude/2026-11-20-call-hervoice.md`，测试 `tests/call-her-voice.test.ts`。
- **自己结束的通话说真话（2026-12-21，记录）。** 通话不是用户挂的就在屏幕上说原因。任何会关掉通话麦克风的新代码路径，用 `voiceCall.because(原因, 动作)`（接线里用 `voiceCallBecause`）说明原因，不然只会显示"语音输入关了"。原因清单在 `shared/voice/voice-call.ts`。测试：`tests/call-end-reason.test.ts`（变异 CE-*）。 **正在接通时挂断（2026-12-24，记录）**：`stop` 在麦克风还没开好时也算数，这通不再接通；`turnOnVoice` 的第二个参数 `wanted()` 为假就不开麦，已经替它开了的关掉。页面没了走 `voiceCall.pageGone(窗口)`。变异 `C630-*`（voice.json）。
- **先侧耳听，再判断（I-177 第 2 批，2026-11-22，记录）。** 通话里你一开口（窗口的"你在插话"），她的云端声音先平滑降低（`src/voice/voice-call/call-duck.ts`，经 `src/voice/output-bus.ts`），照常读；主机判成句或叫停话照旧让她停，被拦下的片段（语气词、半句、回声）由 `voice-chat-host.ts` 给窗口发一个 `held` 事件（只有类型，没有字），她的声音回来接着说。放低只调音量，从不让她停（变异 DUCK1、DUCK2）。挂断那行体验记录数"停下 / 接着说"（`voice-call/host.ts`，只云端声音）。测试：`tests/i177-call-duck.test.ts`、`tests/interrupt-gate.test.ts`。
- **她还没开口时，你接着说的一两个字也是同一句（2026-12-26，记录）。** 只有她的应声短音（「诶？」）在响、回答还没出声时，没有什么可打断的（`CallAddOn.unanswered`），「我想｜死」的「死」接到前半句后面；短音被麦克风听回来的那种字（`shortSoundAlike`）仍然扣下。她真的开口以后，规矩不变：只有清楚的一句或停止词打断她。
- **她刚开口那一瞬你接着说的字，也是上一句的（2026-12-26，记录）。** 她出声后 0.4 秒内开始的话由窗口安静地收着（`src/voice/voice-call/on-the-way.ts`），说完再按响度分三档：是你的（接上去一起回）、拿不准（只给求助卡读）、她的回声（不识别）。窗口经 `voice-call/window-signals.ts` 告诉主进程，`CallAddOn.onWay` 让她的回复晚一点才算回完，`judge.ts` 再和她这句的开头比一次字。旋钮在 `shared/behaviors/voice-call/knobs.ts` 的 `onWay`。**第二轮（12-26 晚）**：用户的字只有三个去处，进聊天、交给插话那道门、交给求助卡，不许因为她出声而清掉。「可能是她的回声」这个标记跟着那一段声音走（`submitVoicePcm` 的 `onWay`），不是会话里的全局记号。拿不准时照改之前那道门：它响了，停止词和三个字以上照样让她停。**第三轮（12-26 深夜）**：只有她自己的声音时什么也不进聊天。记号由主进程在收音口自己记（`voice-clip.ts` 的 `markClip`，她刚念过的几句从接线的 `herLines` 来）；`shared/behaviors/interrupt/beside-her.ts` 从字里找出她念过的，剩下的才是用户的话。她刚出声就挂断，写完的那句算说过了（`voice-said.ts`），用户的话不退回输入框。
- **两个窗口对通话说同一件事（2026-12-26，同一份记录的第 2 处）。** 麦克风有没有收到声音只有拿着它的那个窗口知道，它用 `signalVoiceCapture` 的 `hearing` 告诉主进程，`voice-call/window-signals.ts` 的 `micHeard` 把 `micWaiting` 放进通话状态带给每个窗口；没收到、正在换麦克风时两边都写「在接通…」；等的是喇叭时（`speakerAsleep`，约 20 秒起）三处都换成「喇叭还没醒，再等一下…」（`docs/claude/2026-12-30-slow-speaker.md`）。
- **三人同框，话归你点的那位，通话也是（2026-12-27，记录 第 5 处）。** `spoken-to-stage.ts` 在一句话送去识别时就定好归谁；`stage-reading.ts` 的 `StageReading` 知道别人的回答是不是正在念或快要念，`stageOrder` 定谁等谁。通话自己的账（`add-on.ts`、`interruption.ts`）只管第一位；凡是问「她在出声吗」「她在念什么」「还欠回答吗」的新代码，问 `onStage` 和 `stageReading`，不要直接问那两本账。通话仍由第一位接着（挂断、时长、听名字）。
- **不打电话时按住 T 盖着她说（2026-12-27，同一份记录第 1 处）。** `talk-over.ts`：她停着等你时听起来像已经说完，这里告诉打断判断「她还在说」，三个字的规矩才照样管用。窗口每两秒说一次，六秒没消息自己放开；中途开始通话时两边一起放（`toCall`）。按住 T 说到一半点了别人，话归开口时那位（`voice-chat-host.ts` 的 `voiced`）。按着 T 时停词一律算用户的；别的话只和她刚念的两句比（`stage-reading.ts` 的 `justSaid`）。单独一个停词有话在等时只管停，不送（`spoken-to-stage.ts`）。
- **打字不关语音输入（2026-12-27，同上第 2 处）。** `VoiceChatHost.typed()` 停下没说完的那句，马上开新的一次收音。
- **她还没出声时再补一句，直接接上去（I-197，2026-11-23，记录）。** 通话里从你一句交给她开始，到她的声音真正放出来为止（字到了、声音没出来也算），`electron/voice/voice-call/add-on.ts` 的 `CallAddOn` 开着一个"还没回"的窗口（`VoiceCallHost.addOn`；读的窗口报告某句 `noteReplySpeechHeard` 'start' 就关；通话里不朗读时，她第一个字就关）。窗口开着时：插话的门只把她的"嗯……"短音当成她在说话（`herVoice`，防回声），所以"对""好"这种短句也照样收；新的一段话并进还没回的那一段（`voice-conversation-session.ts` 的 `joinFor`/`reopen`），请求还没写进进程就并成同一条（`absorb`），写进去了就用 `supersede()` 停那一轮（进程不关），下一轮带上一句当上下文、只说一句"他在你开口前又补了一句，两句一起回"（`voice-notes.ts` 的 `voiceAddOnNote`）。被丢掉的那条：朗读清空，不存（`VoiceCompanionLeg` 的 `holdArchive`/`discard`/`commit`：出声前写的字先扣着），窗口收到 `terminal` 的 `dropped` 后把它从聊天里拿掉（`src/voice/voice-call/add-on-drop.ts`）。回复写完但还没出声时最多等 `addOn.holdMs`（6 秒）：出声了照常算，补一句就丢掉，等不到就照常算。体验记录 `voice-call` 的 `add-on` 一行（隔了多久、请求写进去没有、丢了几个字）。出声以后照旧走上面的打断规则；但你**开口**在她出声之前、话在她出声之后才认出来的那句仍算补一句（`speechStart` 记开口，窗口等这句话的下落：认出来就接，认成噪声就照常算，最长等同一个 6 秒；11-24，22:29 的事）。测试 `tests/i197-call-add-on.test.ts`、`tests/i197-add-on-records.test.ts`；变异 `I197-*`。打字那一步移到以后的任务。
- **你还没说完就能叫停她（I-250，2026-12-23，默认关，记录）。** `voice-call/over-her.ts`：她停下来听时，窗口送来的半句话只在本机认、只判断停不停，**认出的字到此为止**（不显示、不存、不发给她、不进记录）。停下以后，说完的整句由 `finished()` 放行一次，不再算第二次打断。
- **停顿时先想、说完才出声（I-257，2026-12-22，默认关，记录）。** `voice-call/early-think.ts` 只管什么时候想、什么时候放弃和刹车；写给她的消息在 `voice-leg-task.ts`，真的一句（`voice-chat-host.ts`）和提前的一句（`sendEarly`）共用，改一边就是改两边。提前的一句不能有痕迹：只走 `previewVoiceLeg`、`previewRecall`、`previewChatContext`、`callOffers.preview`。接手只有两处判断：`CallEarlyThink.claim`（同一通电话、同样的话、开关还开着）和 `voice-leg-prepare.ts` 的 `sameLeg`（这一句会告诉她的，和停顿时告诉她的一字不差；比文字不比数字，记录）。给她的私下行多加一种时，要么加进 `sendEarly`，要么什么都不做（会话层比整条消息，不一样就作废，只是白想一次）。
- **她接话的快慢跟着心情，电话里的事回到心情（2026-12-22，同一份记录）。** 系数在 `shared/behaviors/voice-call/pace.ts`（相对角色基线，基线上为 null，一个数都不变），经通话状态的 `pace` 传到窗口；各种等待只在 `pacedCallKnobs` 一处乘（窗口按它等，主进程按它挑「嗯」），困了的「嗯」另加自己的固定毫秒数；出声前的一小顿是 `VoiceCallHost.breath()`，一轮只在回复第一句前有一次。写回是 `voice-call/mood-events.ts` 读通话自己的记录行（「她还在说你挂了」和打断的门用同一个读数 `CallAddOn.herVoice`：只在写、还没出声不算，她的「嗯」算），改多少在 `shared/foundation/mood-moments.ts`；用户说的话和冷场已经在别处算过，别再加。
  - 2026-12-01：说明的后半句原来是"你刚才写的还没说出口，他没听到"，加上 Claude Code 自己在她被停下的回复后面留的"[Request interrupted by user]"，她问出了"听不见吗？可能卡住了"。现在说那条是开口前就收回的、不算说过，别提它、别说卡住断线听不见（`voice-notes.ts` 的 `ADD_ON_TAKEN_BACK`）。前半句"他在你开口前又补了一句，两句一起回"是用户的原话，没动。测试 `tests/i197-add-on-records.test.ts`；变异 AO-1。
- **通话里每段新的话不再新开进程（2026-12-01，记录）**：开新一段话时，新端口 `longChatCurrent`（接线读 `long-chat/host.ts longChatHistory` 带 `current`）和窗口一起读出她历史怎么写这句话，`windowLead` 取出前缀（说话人标签、时间标记），这段话的第一截带着它发，归并（`regroup`）时用"前缀 + 整段原文"；带 I-204 打断说明的那一截在会话输入里设 `cutTold`（`electron/brain/claude-session-cut.ts`）。体验记录 `voice-call` 的 `claude` 一行多一个 `reuse`（封闭词，和 `first-char` 同一张表），写出这一轮为什么没接上热进程（`voice-call/timing.ts` 带过来）。测试 `tests/call-cold-turns.test.ts`；变异 `CC6`～`CC9`。
- **最小化以后念完（2026-12-24，记录）。** 给下一句、放行出声、补念漏掉的，问的都是"她在不在"（`herHereNow`，最小化算在，收进托盘算走），不是"看得见吗"（`herOnScreen`）。
- **挂断时，那句话退不退给用户（2026-12-30，记录 第 4 条）。** 她答过了就不退：出过声（`voiced`），或声音设备慢、字已经不等声音摆在用户眼前（`readable`，窗口的 `slow` 事实带来）。`readable` 不关补话的窗口。
- **挂断停不停她（2026-12-24，记录）。** 通了的电话挂断，她停；还在接通时挂断，她把聊天里那句念完。「挂断」「用户叫停」这类记号只在她正念着时记。通话里换了角色，盖着上一位说的话对新来的这位都不算数（`VoiceCallHost.talk`）。
- **关掉麦克风也不让她停（2026-12-24，记录）。** 只是不再听（开关、「关掉麦克风」、退出全屏、设备拔掉、权限收回、换识别方式、收音窗口藏起或页面没了、识别出错）：`voice-conversation-session.ts onlyStopsListening` 里的原因不发 `stopTts`，`cancelled` 事件带 `micClosed`，窗口让正在念的那一句念完。要她停的照旧：停止按钮、新的一句话、停朗读的话、换对话或角色、挂电话（`VoiceCallHost` 的端口 `stopHerVoice`，原因是 `user` 时一定叫，麦克风是不是这通电话开的都一样）。麦克风本身当场关，不等她念完。通话里写到一半的回复停写时，朗读计划留着已交给窗口的那一句（`completed-reply-speech.ts cancelPending`），之后「停止朗读」才够得着；打断时整个清掉。测试 `tests/mic-off-stop-still-reaches.test.ts`。新加一条关麦路径时用 `voice-off`；要让她也停，自己在那一处停，别借关麦克风。测试 `tests/mic-off-keeps-voice.test.ts`，变异 `MIC-*`。
- **打开麦克风不再让她停（取代 11-03 的"读完这一句就停"）。** `VoiceChatHost` 开麦（`open`）时不发停朗读；识别出的成句话或叫停话被接受时照旧立刻停。测试 `tests/voice-mic-finish-sentence.test.ts`，变异 VMIC。
- **她用哪个声音，只问一个解析函数**（I-162 第 1 步，记录）。
  - 每个角色的默认声音在她的卡上（`voice`：服务商、声音编号、语速、音调、声音描述）。
  - 所有朗读路径都调 `characterTtsConfig(设置, 当前卡)`（`shared/voice/character-voice-resolver.ts`），不直接调 `effectiveTtsConfig`。后者现在只是"角色 + 模型"绑定里的风格那一层。
  - 她的语速放在哪、改的时候写到哪，只在 `shared/voice/own-pace.ts` 定（表和测试：记录「她的语速放在哪」、`tests/own-voice-pace-table.test.ts`）。新加一种改语速的办法，先在那张表里加一列。喂食和思考的提示音不按语速分：改语速不重做，也就不花钱。
  - 解析规则：
    - 绝不用已知是另一性别的声音；
    - Drama 3 没有声音编号就不用；
    - 她的服务商用不了时，先试"新角色的默认服务商"，再用她自己的乐器声（I-288 第 2 批；以前是系统声音），控制窗口说一行原因。`voicePlan` 总带着她的乐器和音高（卡上写了就用，否则方波；音高没写就按声音特征推，`shared/voice/instrument-pitch.ts`）。
  - 系统声音由窗口按 `voicePlan` 挑（`src/voice/voice-language.ts pickSystemVoice`）。
  - 测试：`tests/character-voice-resolver.test.ts`、`tests/character-voice-paths.test.ts`（新的直接调用者会让它失败）、`tests/character-voice-card.test.ts`。
  - **第 2 步：界面（2026-11-20，记录）。**
    - 角色页多了「她的声音」（`src/cards/CharacterVoiceControls.ts`）：服务商、那家的声音（百炼和系统声音的列表标出已知的男声/女声）、语速、音调（只有系统声音能调）、声音描述（兼容提示词）。它的表单和选项表在 `shared/voice/character-voice-form.ts`（纯函数，没有 Key 字段）。
    - 朗读设置里原来的「输出方案」改名「新角色的默认声音」，只管新角色和还没有自己声音的角色；「这个角色的朗读声音」下拉去掉，换成一行说明和「去她的声音设置」按钮。内部通道的 `voice_provider` 同样只改这个默认。
    - 选付费服务商（百炼、Drama 3）只是存下选择：不读任何声音、不花钱；试听仍走原来的付费提示和同意；没有哪里会把免费声音自动升成付费。
    - 她用不上自己的声音时，那一行提示可以一点就到「她的声音」（`带我去` 的去处 `character-voice`，`goToHerVoice`），有英文版（`VoicePlan.noticeEn`）。
    - 系统声音的她自己的语速、音调：解析函数放进 `voicePlan.rate/pitch`（只在系统声音真是她的声音时），窗口在 `src/voice/speech.ts` 里乘在全局语速、音调上（`deliverAsHers`；回复、通话里的「嗯」、喂食和思考的声音三处同用，新加一种用系统声音出声的地方也用它）。云端声音的语速以她卡上的为准，没设就用面板里的。
    - 测试：`tests/character-voice-step2.test.ts`、`tests/character-voice-ui.test.ts`；变异 S2-default-moves-nobody、S2-fallback-takes-her-pace、S2-cloud-pace-from-panel。
- **语音通话的"打断"要生效。** 测试：`tests/i091-voice-call.test.ts`（核过：`:145` 用户压过她的声音，她停一次，她自己的回声不算；`:327` 打断只送到她的下一次语音请求，只一次）。`tests/i099-smart-turn.test.ts` 管的是"这句话说完了没有"（智能断句），不是打断。

- **只有你插话才打断她（2026-11-25）**：会停她的路只有你自己的动作（新消息、真的开口插话、停止、关朗读只停声音、换角色或退出、开通话）。勾感知开关、存别的设置、换声音/语速/服务都不停：声音按回复冻结（`frozen-reading-voices.ts`，一条回复读到底都是开始时的声音），下一条回复才用新的；要重启她聊天进程的改动（换连接、角色设定）等回复和声音都结束（`settle-when-quiet.ts`，接线 `electron/wiring/quiet-wiring.ts`），你这时发新消息就先做完。规则在 `shared/voice/interrupt-policy.ts`。体验记录新增 `setting-deferred`。2026-11-26 补（I-221 复验，`docs/claude/2026-11-26-off-switch-interrupts.md`）：关掉「发图片」/屏幕共享/她主动看时窗口不再自己清空聊天，页面和她这条回复都留着；`setting-deferred` 一次忙碌写一行，她安静下来就算这次忙碌结束；朗读的 `cancelBy` 只在主机真的取消了一段朗读时才记原因（之前开机时的 `window`、每条新消息的 `superseded` 会留着，写到后面不相干的那次打断上）。
- **一条回复的声音只念一次，打断也停得住最后一句（L-03，2026-11-26，线索来自 DeepSeek 的 L-03 查证，`docs/claude/2026-11-26-l03-read-once.md`）**：
  - 宿主把一条回复的最后一句交出去后，计划就是"没有下一句了"（`identity()` 变空），但云端声音那时还在响。`CompletedReplySpeech.cancelTarget(id?)` 在这段时间里照样认得这条回复，直到读的窗口报告最后一句念完或朗读结束（`noteHeard`，来自 `noteReplySpeechHeard`）。`cancelCompletedReply`（通话打断、"别读了"、新消息、隐藏）和 `captureReadout` 都用它，所以通话里打断她时最后一句也会停，"别读了"在最后一句时也有效；念完了的回复不会再被取消、不会被记成被打断。`identity()` 本身没变（忙闲判断和取消原因记录仍用它）。
  - 窗口放弃朗读时把自己的原因（封闭词）带给宿主：`cancelReplySpeech(id, by)`，`null` 表示不写宿主原因、让窗口自己的记录写；旧窗口不带参数，仍记 `error`（`windowCancelCause`）。
  - 测试 `tests/l03-read-once.test.ts`、`tests/voice-wiring-gaps.test.ts` 后几条；变异 `L03-1`～`L03-7`。
- **每一条被取消的朗读都写着是谁取消的；Drama 3 连不上时重试一次（2026-11-24，`docs/claude/2026-11-24-voice-gaps.md`）**：
  - 取消原因是一张封闭的词表（`shared/voice/journal-entries.ts` 的 `READING_CANCEL_BYS`）。窗口这边每次停朗读都给一个词（`speech.stop(why)` → `VoiceOutput.stop(why)`，记录里的 `cancelBy`）；宿主这边在取消的地方先记一个词（`ReadCancelCauses`）；宿主记的优先，其次是窗口给的，都没有就写 `unlogged`，所以不会再有"取消了却不知道谁取消的"。新增一条取消的路，也要给它一个词。
  - Drama 3 请求连接失败（`network`：没连上，或送出后回应丢了）并且还没出过声，就等一小会儿（350–900 毫秒里随机）把同一句再发一次，只一次（`electron/voice/fish-retry.ts`，宿主用的合成是 `fishVoiceSynthesizer`：额度检查加重试）。每送一次各记各的账（见下一条）。出过声、被拒绝、超时、被停掉都不重试。
- **额度用完以后别处说的也得是真的（2026-12-26，`docs/claude/2026-12-26-read2-paidtruth.md`，`electron/voice/fish-limit.ts`）**：通话短声问的“谁在念她”也算本月上限（用完了是她的乐器声，不弹费用提示，付过钱的短声文件留着）。上限那一句提示由主进程发给一处看得见的地方（全屏时在她身边，否则她的窗口或控制窗口）；一处都看不见就先不记“本月提示过”，每 5 秒再看一次。窗口收到带 `notice` 的推送就说，不再自己挑。
- **Drama 3 送出去的每一句都记账（2026-12-23，`docs/claude/2026-12-23-drama-3-spending-counted.md`）**：
  - 送出前先记（`FishBudget.charge`，写进 `drama3-usage.json` 以后才发请求）。只有确定没被收钱才退回：生成之前就拒绝的回应（400、401、402、403、404、405、407、413、415、422、429），或者连接根本没建立起来（查名字、连接、加密握手、证书、代理，任何一步失败；由 fetch 自己在连接那一步告诉 `fish-billing.ts`，不按错误码猜：同样的码在送出以后也会出现）；带不进请求头的钥匙（中文、零宽空格、换行）不发也不记，当钥匙不对。送出后被打断、超时、回应丢了、5xx，都留着。重送的那一次另记。
  - 用量文件（`fish-usage-record.ts`）只有"没有这个文件"才当零：打不开就隔一会儿再读，内容坏了先在旁边复制一份（`.unreadable-时间`），这两种时候设了上限的换乐器声、没设上限的照常，原文件没读出来之前不覆盖；写不进去的隔一会儿补写，退出时再试一次；记录里的月份只往后换，时间往回拨照旧记在原来那个月；之前的月份也留着（`earlier`），时钟那个月的总数连同之后记的一起算；写不进去期间设了上限的那句不发。
  - 上限按"已经定了的加还在路上的"算（`admit`，和 `charge` 之间不许隔 `await`），几句同时在路上挤不过去。窗口、频道和"本月用完了"的提示只看已经定了的（`view()`、`usedUp()`）。
  - 退款只退进记它的那个月；新的一月已经开始记账的，旧月记录已经不在了。
  - `record` 是"已经确定花掉的"（charge 加 settle），主要给测试用。
  - 连接还没建好就按停：请求建了、请求头从没写出去才退钱（`fish-billing.ts watchedSend`），看不见的照旧记。退出时等到队里没有写为止，最多 5 秒。时钟往回拨：窗口和主进程同一条规矩（`shared/voice/fish-voice.ts fishViewIsPast`）。测试 `tests/c629-voice-money.test.ts`，变异 `C629-*`。记录 `docs/claude/2026-12-24-review-c629-voice-money.md`。
  - 测试 `tests/fish-spending-counted.test.ts`，`tests/fish-never-sent.test.ts`，变异 `FS-money-*`。百炼没有本机记账，也没有每月上限。
  - 体验记录：`speech` 行多了错误种类、是否重试过、第几条回复第几句；`reading-time` 行多了 `reply`（第几条回复）和 `afterRetry`；新的 `reading-segments` 行每条回复一行，列出每一句的合成用了多久、前面空了多久、哪个服务（只有数字和封闭的词）。预取深度没动。
- **每一条显示出来的回复，要么读了，要么有一行说明为什么没读（2026-11-24）**：
  - 以前只有声音出过句子记录才会写一行 `reading-time`；回复交到声音手里却没人来要第一句，什么也不留。现在宿主结算一段语音时，`electron/voice/speech-handover.ts` 的 `handoverVerdict` 给出唯一的答案：交给声音（`hand`），或者一个封闭的词（`newer-line`、`no-appraisal`、`not-complete`、`superseded`，在 `READING_CANCEL_BYS` 里），词当场写成一行 `unread`。收尾时角色、模型或对话换了（`switch`），或收尾出错（`error`），走 `leaveSpokenReply`，同样写一行（2026-12-22）。交出去的回复登记在 `ReadingLedger`（`electron/voice/reading-ledger.ts`），声音来要第一句（`ReadNotes.numberOf`）就销账；等满 `READING_IDLE_MS` 还没人来要，写一行 `not-asked`（窗口中间说过原因就用窗口的词）。
  - 窗口这边每条悄悄丢掉朗读的路（窗口没显示、新一轮已开始、气泡没就绪、朗读开关关了）现在先说一个词（`src/voice/reading-dropped.ts` → `noteJournalFact('reading-dropped')` → `readCancel.note`）。
  - 测试：`tests/voice-bubble-1226-1234.test.ts`；变异 V-held-reply-not-recorded、V-handed-reply-not-expected、V-ledger-timeout-silent、V-handover-newer-line、V-drop-fact-not-cause。
  - **2026-12-21 起打字回复和通话回复也在这一处结算，没人决定不读的会补读一次（`docs/claude/2026-12-21-reading-settled.md`）**：`ReadingLedger.expect` 登记每条写完、有话可读的回复；`asked` / `heard` / `recorded` / `cancelled` 告诉它后来怎样。`READING_LOST_BYS` 里的词是"中途丢了"，会补读（`readLate`，只一次）；其他词是"决定不读"，绝不再读。该不该补读由 `reading-overdue.ts` 的 `overdueVerdict` 判断。新增一条不读的路：给它一个词，并想清楚是决定还是丢了。
  - 打字回复交给声音的唯一入口是 `typed-reply-voice.ts` 的 `giveTypedReplyToVoice`；边写边交的回复写完就能读，不等小窗口的 `acknowledgeReplySpeechReady`。宿主接线在 `electron/wiring/reading-settlement-wiring.ts`。
  - 测试 `tests/reading-settled.test.ts`、`tests/reading-ledger-settle.test.ts`；变异 RS1～RS22。
  - 窗口的取消没有原因时不算决定（`ReadingLedger.ended`）；整段读的语音回复由窗口报 `held` / `start`（句号 -1）；朗读的窗口死了走 `ownerGone`；写了“没读”的回复不再给第一句。
- **通话里整条回复多长由她自己定（I-300，`handbook/ideas.md`）**：每轮通话说明（`shared/voice/voice-call.ts` `VOICE_CALL_SPOKEN_STYLE`）只要求第一句特别短（为了她一开口就很快出声），整条多长由她定，用户要她讲长的就照常讲；她不会完全不出声，最少一声「嗯」（文字里仍可以只有表情）。这一轮的聊天长度数字（`recentLength` 选项，`VoiceCompanionGroup` 每段读一次）和文字回合是同一行。测试 `tests/i300-reply-length.test.ts`，变异 I300-8、I300-9。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned voice`：只跑这部分相关的测试。
- test-parts.json 里 owner 是 voice 的文件有 66 个。
- 最重要的几个：
  - `tests/voice-gaps-retry.test.ts`、`tests/voice-gaps-journal.test.ts`、`tests/voice-gaps-output.test.ts`（2026-11-24：重试、取消原因、逐句计时）
  - `tests/speech-playback-admission.test.ts`、`tests/r34-playback-host.test.ts`、`tests/r34-main-integration.test.ts`
  - `tests/completed-reply-commit.test.ts`、`tests/completed-prefix-proof.test.ts`
  - `tests/i070-drama3.test.ts`、`tests/i091-voice-call.test.ts`
  - `tests/audio-reading-app-wiring.test.ts`、`tests/character-context-lifecycle.test.ts`
  - `tests/wiring-golden.test.mjs`（调换 `saveTtsKey` 和 `saveStopsSpeech` 会失败）、`tests/wiring-parts.test.ts`

## 6. 改的时候小心

- **4b 记录里的三处原有覆盖缺口**（改指向之前就没有测试失败）：
  1. 逐句朗读提交前，不再查朗读开关；
  2. 换角色时，`clearReplySpeech` 不取消正在读的那句；
  3. 普通（非前缀）句段合成前，去掉"回复气泡确认显示"的检查。
  改这几处之前，先补测试。
- **保存步骤的顺序**：`saveTtsKey` 和 `saveStopsSpeech` 的顺序被金标准钉着（调换会失败）。
- **`clearReplySpeech` 不能写成接线文件的顶层函数**：金标准会把排序表里调用的顶层函数就地展开，saveSettings 的金标准会变。它现在是 `wireVoice` 里设的绑定。
- **退出和窗口事件的朗读清理还在 main.ts。** 挪动时要保持顺序。
- **`VoiceChatHost` 从接线文件转出**：以后要是把 voice-chat-host 和 companion 的环拆开，可以改成从公开页拿。

## 7. 和 Claude 有关的地方

- **1-1 常驻聊天进程**：语音回复走聊天那一条常驻进程（`electron/voice/voice-chat-host.ts` 管收音、整句的收尾和状态，一段话从说完到她回完在 `voice-leg-run.ts`，经 `electron/brain/`）。
- **1-12 计时**：首字和耗时的三个时间点，用来看首字速度（R27 要求第一句一秒内出现）。
- **1-13 通话里的热进程**：通话期间常驻进程不因闲置关掉，开通话时没有就先预热一个。冷启动约 3.7 秒，热进程约 1.6 秒（基线记录）。
- **1-14 通话换新的轮数**：`holdWarm` 开着时上限 40 轮；口语规则是固定的中文文字（不写"电话"）。**实验记录：Opus 不说"听不到"，Sonnet、Haiku 会说。** 换更快的模型，可能把通话说破。
- **7-1 草稿过滤**：朗读前也要挡住草稿（思考过程、英文计划等），进了朗读就是核心底线。
- **7-5 首字节奏**：Claude Code 的流在第一小块之后常停 0.2 到 0.5 秒，换大脑后要重测首字。
- 通话和耳机（I-177 第 1 批）：窗口这边 `src/voice/voice-call/call-mic.ts` 记下见过的声音设备（种类和去掉机主名的名字，不含 id）、按用户自己的"麦克风优先级列表"选通话的麦克风（空列表 = 系统默认，从不自动换）、通话开始时出外放提醒（一天一次，可关）、耳机麦克风说明和"换 / 不换 / 以后再说"的建议卡片；纯规则在 `shared/voice/call-devices.ts`（耳机还是外放、机主名去除、同一副耳机配对、关键词判断、优先级选择）。Claude 判断（第 2 批）：`call-device-judge.ts`（IPC `callDevicesAsk`，haiku，每组设备一次、Claude 可用时才问、一天最多 6 次；主进程再去一次机主名，回答只留送去的名字和三种类型；变异 CD5、CD6，测试 `tests/i177-call-device-judge.test.ts`）。她的声音从哪个设备出来（第 2 批生效）：窗口的 `src/voice/output-sink.ts` 用 `AudioContext.setSinkId` 把云端声音放到列表里第一个插着的设备，拔掉回默认，叫醒信号跟着换（变异 SINK1～3，测试 `tests/i177-output-sink.test.ts`）。两个窗口共用同一份本地存储，每次读写都先读当前的（变异 STORE1）。

- `voice-chat-slot.ts`——语音轮次拿聊天位子：同一时间只写一个回复；别人的回复还没写完（台上第二位的）就等，不当故障（记录 `docs/claude/2026-12-26-codex-red-c.md`）。

## 台上的声音（I-209，2026-11-24）

记录：`docs/claude/2026-11-24-i209-stage-voice.md`。全屏三人同框时，台上每一位用自己的卡念自己的话，一次一个声音，仍是这一条朗读的路：

- `ReplySpeechStyles.begin(…, characterId)` 记下一次朗读是台上哪位的（她回你的一轮、她的接话）；桌面陪伴那位不记，和以前一样。
- `stage-voices.ts`：`readingScope`——台上别人的朗读按她的座位范围检查（她下台、对话换了就对不上，`GONE_SCOPE`）；`readingVoice`——用她的卡（声音服务、声音编号、语速、读法）。`voice-wiring.ts` 的 `speechScope(replyId)` 带编号时用它，不带时和以前一字不差。
- Drama 3 的月度上限和用量是台上所有人一份（运行时只有一个合成器）。
- `read-notes.ts`：`whose` / `offered` / `latestOwner`，朗读记录（`reading-time`、`reading-segments`、没念的那行、失败的 `speech` 行）记在说话那位名下。
- 窗口这一侧：`src/voice/reading-voices.ts` 按正在念的这一句选她的卡（`ChatStarted.speakerId`、接话那句的 `voice`）。

## 开场白用她的声音（2026-12-23）

记录：`docs/claude/2026-12-23-greeting-cloud-voice.md`。角色卡的开场白由窗口用自己起的编号显示，主机要先被告知是哪张卡、哪个编号说的（`voiceGreeting` → `greeting-voice.ts`，接线 `electron/wiring/greeting-voice-wiring.ts`），然后和她自己开口的话走同一个起头（`beginInitiativeSpeech`）。只认桌宠窗口、`greeting-` 开头的编号、当前这张卡、朗读开着、没有正在写或读的回复；「新对话」还没收好尾时等它。别的没起过头的编号照旧不读。它不占别人的位（`ReplySpeechStyles.beginBeside`）：在它之前起头的一句照样有声音，更新的一句会让它失效；朗读关掉后它再也要不到声音（复查 `docs/claude/2026-12-23-greeting-voice-review.md`）。窗口自己起编号再 `speech.speak` 的新路，都要先过一道这样的门。

花钱：百炼、Drama 3 按字数收费。开场白只送去名单里的收费声音（`shared/voice/greeting-voice/knobs.ts` 的 `paidVoices`，本仓库出厂只有 Drama 3、公开版导出时写空： 点过头；百炼没有问过）。按 `characterTtsConfig(...).provider` 判断。下面几种情况都照样显示、不读、不换别的声音、不弹提示：不在名单里的收费声音；Drama 3 本月上限用完（`FishBudget.admit`，等主机回话时才用完的由 `src/wiring/greeting-wiring.ts` 拦）；音量是 0；这张卡这段对话的开场白已经起过一次头（窗口重开，中间换过角色也算）。收费声音在对话定下来以后再等 0.3 秒才送（`GREETING_SETTLE.paidRestMs`），连点两下「新对话」只收最后一次；较早的那次请求让位给最新的。送去合成前才不能念了（音量拉到 0、换成没点过头的声音），安静收场（`TtsError.quiet`）。乐器声和系统声音照常。

## 聊天里小操作的回执（2026-12-23）

记录：`docs/claude/2026-12-23-command-receipt-voice.md`。聊天里说一句软件自己就能做完的小操作（置顶、显示隐藏、鼠标跟随、朗读音量），回的那一句和她别的回复一样先登记再送到窗口（`receipt-voice.ts`，接线 `electron/wiring/brain-command-turn-wiring.ts`）：她这张卡（全屏台上别人就是别人）的声音、此刻心情、通话里照通话记。本地朗读控制（停止朗读、取景、呼吸这些窗口分开显示的）照旧不读。花钱：百炼、Drama 3 默认不送（`shared/voice/command-receipt-voice/knobs.ts` 的 `paidVoice`），和开场白同一处判断（`billed-voice.ts`）；这时朗读计划是空的，窗口问到的是“没有要读的”，不报错，不换别的声音。起头以后声音变成收费的，这一句也读不到、不补读，不弹提示。能不能读跟着回复编号走（`ReplySpeechStyles.refused`），中途丢过、被别的话占过位再起头，照样先问；说不清是谁的声音就当收费。你叫她停止朗读的那句（带着图发时不算本地朗读控制）回执不念。先后顺序的测试：`tests/command-receipt-orders.test.ts`。

Claude 用不了时本机拼的那句现成提醒（事件带 `unbilled`，记录 `docs/claude/2026-12-26-together-plainvoice.md`）也不花钱念：声音是百炼、Drama 3 时窗口换成她的乐器声（`src/voice/own-line-voice.ts`），主机这一侧同时拦住送去合成（`billed-voice.ts` 的 `keepUnbilled`）。

不许花钱的闸跟着编号走（`electron/mood/begun-readings.ts`）：漏读补念前先问 `ReplySpeechStyles.refused`。名单只留最近 256 次起头，名单里没有的一律不许再起头；带闸的、别人的那些挤出去时另记下编号，「以后可以补念」的登记也不会把它们当成没起过头的重新列进来，所以挤掉旧的不会变成放行（`docs/claude/2026-12-23-review-c626-gate.md`、`2026-12-24-review-c628-money.md`）。

## 没人听到、用不上的不花钱（2026-12-25）

记录：`docs/claude/2026-12-25-audit-c642-643-money.md`。朗读音量 0 时不向百炼、Drama 3 要任何声音：回复的每一句在本机用乐器声按 0 音量走（`src/voice/muted-reading.ts`，气泡和嘴照走；拉回来下一句就是收费声音），通话短声不做、费用提示不弹，喂食提示音不做。通话短声每一段做之前再问一次（挂断、静音、换声音、换角色就停），按“角色+声音”各跑各的，新声音全部做成后才删旧的。系统声音念着的回复带着开头那份设置读完（`src/voice/system-reply.ts`），中途换成收费声音从下一条起。通话里停顿时先想的那次，朗读关着时按真正那一轮的样子问。

## 换声音，旧声音的短句留着（2026-12-25）

`electron/voice/voice-call/fillers.ts`：换声音不删旧声音做好的通话短句，换回去直接用。旧声音最多留 32 套，满了新声音的短句不做（也不花钱）并告诉用户；清掉要用户在角色页「她的声音」里点（`keptCallFillers`，页面是 `src/cards/CharacterVoiceKeptClips.ts`）。记录 `docs/claude/2026-12-25-kept-voice-sticker-models.md`。
