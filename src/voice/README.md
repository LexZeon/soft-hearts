# 声音（窗口这一侧）

对外只从 `index.ts` 出（别的部分和接线文件夹通过它导入）；这个文件夹里的文件互相直接导入。

- `VoiceOutput.ts`、`EmotionalVoice.ts`：朗读的总出口和云端声音播放器（`StreamingVoicePlayer`）。整条回复的一次朗读（逐句追加、收尾、"念完这句就停"）在 `reply-session.ts`；一句一句向服务或乐器声要声音、收声音、播放器报的记号、放下一句的闸和声音流的结束在 `cloud-sentences.ts`。
- `bound-voice-hub.ts`（Codex T-1907）：声音页和角色页「绑定声音」说明重读的唯一路径；本月用量推送、设置同步各说一次 `changed()`，两页订阅一次，不用定时器。
- `face-timeline/`：嘴和脸的数据跟着声音的时钟（`README.md`）。
- `system-shadow/`：系统语音的"影子"，给嘴读元音（`README.md`）。
- `instrument/`：她自己的乐器声，程序现合成，不念字（I-288，`README.md`）。第 2 批起是默认朗读声音：`VoiceOutput` 的乐器分支逐句合成、交给 `StreamingVoicePlayer.acceptSamples`；通话的短音、喂食的语气词也用它。 怎么演由设置 `voice.instrumentStyle` 定（I-299，2026-12-19）：逐字（默认）、旋律、旋律加和声、原来的；`VoiceOutput` 开一次朗读时冻结进 `instrumentSpecOf(config, style)`，细节见 `instrument/README.md`。
- `output-sink.ts`、`media-wake.ts`：她的声音从哪个设备出来（`docs/claude/2026-12-21-voice-follows-headphones.md`）。没有选过就跟系统默认；**设备没醒绝不切过去**（切到睡着的设备会卡住整页，然后页面死掉），先用一段听不见的声音叫醒。选哪个由 `shared/voice/call-devices.ts` 的 `outputFor` 定；设备出错由 `output-recovery.ts` 救（一次一个，默认和选中的一样），救不回来时正在念的那条自己搬到新的声音上接着念（`lease.interrupted`）；重建之前先叫醒要去的那个设备，声音直接建在那上面。声音的时钟在 `playback-clock.ts`，念到哪的记号和音量格式在 `playback-marks.ts`。`SharedAudioOutput.where` 说现在从哪里出来。只听不放的声音图用 `src/senses/listening-context.ts`，不占输出设备。建任何图之前先等声音服务醒（`sound-ready.ts`，在后台叫醒；直接建会卡住整页 10 秒）；麦克风有帧读取器时不建图（`docs/claude/2026-12-22-sound-device-wait.md`）。
- `voice-call/`：语音通话。
  - `voice-call/on-the-way.ts`（记录）：她的回复刚出声时你接着说的一两个字，安静地收着，说完再判断是你的、拿不准还是她的回声；不让她变轻，不做识别。还不知道她在麦克风里多响时，长一点的也留着，让字来判断；主进程说「那是她」以后才学她有多响。她停声后的余音归 `src/senses/her-in-clip.ts` 认，不算用户先开口。
  - `voice-call/barge-in.ts` 的 `BargeInGates`：插话的两道门。`strict` 每句开头学一次她的回声，只有它能让她停；`wide` 按这通电话已知的回声算，只有它响时安静地收，收到的只给求助卡。每条回复是不是新的由朗读那边说（`MediaInput.nextIsReply`），不按时间猜。
  - 声音从麦克风进来的路（记录）：`src/senses/one-rate.ts` 先换成这次收音的同一个采样率（后面的代码不用管麦克风换没换）；`src/senses/mic-intake.ts` 排队等 `vad.ts` 回答，每块声音带着「进来时在听的是谁、哪一通」；`src/senses/voice-bindings.ts` 定一句话归谁：看它的第一个声音。新加的收声音的地方，接在这条路后面，不要自己去问「现在是谁」。
  - `voice-call/call-yield.ts`（I-250，默认关，记录）：通话里你一开口她停在原地（`SharedPause` 的 `listen`），只是"嗯"就顿一下接着说；它没有办法结束朗读，而且到点一定放手。关着或白停太多次时照旧由 `call-duck.ts` 压低。停下、接着说、被叫停也告诉另一个窗口（声音频道 `listenHold`，`src/wiring/voice-wiring.ts` 的 `showHold`）：从控制窗口打的电话，桌面上的她也歪头听。
  - `voice-call/filler-scheduler.ts`：她的「嗯」。你又开口时没响的撤掉、刚响的收住（2026-12-27，同上记录第 3 处）；不要为了躲开它把「嗯」统一推迟，快的那一声才像电话。
  - `voice-call/early-think.ts`（I-257，默认关）：通话里数你安静了多久，把这句话到目前的录音交给主进程先想；正常那句什么时候切、切成什么样不受它影响。
- `VoiceDraftInput.ts`：放进输入框的语音草稿。换角色退回来的话接在框里已有的字后面（`giveBack`），通话里原样发送时说进通话（`sayGivenBack`）；发送框的入口是 `src/wiring/voice-chat-wiring.ts` 的 `sendBox`，新的发送按钮要走它。
- `talk-yield.ts`（2026-12-27，记录）：不打电话时她在念、你按住 T：她停在原处，字到了再定是停下还是接着念。停和续走 `SharedPause`，三种声音一样；新的会让她开口的路不用管它，新的会按住 T 的地方要经它。她停下后声音还要多久才从设备里放完，也从这里读（`delayMs`），`src/senses/hold-to-talk.ts` 靠它分清余响和用户的话。
- `push-to-talk.ts`：按住 T。窗口会卡，声音和按键都可能晚到：算不算数看声音自己的时间（`src/senses/mic-reader.ts` 的 `soundSince`），不看什么时候读到。
- `other-window-speech.ts`（2026-12-21）：另一个窗口在念她时，靠浏览器锁知道那个窗口还在不在；它没了就替它说"念完了"。
- `refused-key-line.ts`（2026-12-26）：付费声音的 Key 被拒时，在控制窗口说清楚（念的常是小窗，它平时不弹失败提示，所以经两个窗口间的频道递过去）；别的失败照旧。**现在关着**（`REFUSED_KEY_SAID`）：2026-11-03 定过读失败不弹提示，要不要为这一种破例等用户定。
- `own-line-voice.ts`（2026-12-26）：本机拼的一句（`unbilled`）在收费声音下用她的乐器声念，只管这一次起读；她自己说的话不受影响。
- `system-engine.ts`（2026-12-24）：系统语音只有一个队列、没有单条取消。交给引擎一律走它；短音不排在任何东西后面，只在队列里只可能是自己时才取消。
- `loudness/`：她的声音有多响（2026-12-14，`docs/claude/2026-12-14-call-volume.md`）：`k-weighting.ts` 量响度（BS.1770 K 计权 LUFS），`follower.ts` 边收边把一次朗读拉到目标响度（旋钮 `shared/behaviors/voice-loudness/knobs.ts`，`EmotionalVoice.play()` 和通话短音用），`limiter.ts` 出口软限幅（`output-bus.ts` 里接在放低之后）。增益的规矩：尖峰保护永远优先（任何采样都不过 reach，降增益不受限速），上升按每 0.1 秒最多 slewDb 在整块声音上渐变（`tests/loudness-follower-slew.test.ts`）。一块声音先整块量过再拉齐（块内的轻重保留），新一次朗读从前几次的目标起步，这两点是有意的。采样里的 NaN、Infinity 输出 0、不进峰值、不进响度、不进滤波器，其余照常拉齐（`tests/loudness-nonfinite.test.ts`）。音量滑杆在拉齐之后乘；`output-bus.ts` 会核对真实节点的音量并拉回。真 Chromium 的检查脚本在 `scripts/dev/audio-probe/`。
- （`src/foundation/bound-voice-note.ts`，两页共用）Drama 3 声音编号框下的一行说明（卡上没填、模型绑定的声音在读她时），编号来自 `shared/voice/bound-voice-in-use.ts`，和朗读用同一个解析（Codex T-1806/T-1807，`docs/claude/2026-12-20-deepseek-c604-fixes.md` 末节）。行下面的「解除这个模型绑定的声音」和「撤回」（2026-12-22）：`bound-voice-unbind.ts`，改哪一条绑定在 `shared/voice/unbind-bound-voice.ts`（只清提供声音的那一条，并在那条绑定上记下清掉的编号 `fishVoiceRemoved`；只有撤回会去掉这条记录，主机靠它分清撤回和新选的声音，撤回不把编号写进角色卡。重写整条绑定的地方要带着它走；借用别的模型那条绑定的模型存一次设置，也会得到一份带同样记录的空绑定，撤回把这些一起放回去），按钮经 `src/foundation/bound-voice-actions.ts` 登记、`src/wiring/bound-voice-wiring.ts` 接线。

- **补读（2026-12-21，`docs/claude/2026-12-21-reading-settled.md`）**：宿主发现一条写完的回复没有读、也没人决定不读时，发 `desk:reply-read-late`，由 `late-reading.ts` 的 `LateReading` 在这个窗口读一次；这里已经响过、被你打断、正有新一轮、没显示或朗读关着时不读，并把原因和回复编号告诉宿主（`reading-dropped.ts`）。
- **等声音设备（2026-12-22，`docs/claude/2026-12-22-sound-device-wait.md`）**：窗口读完设置就叫醒设备。回复、招呼、她自己的话同一条规矩：设备醒了从头念最新的一条；字出来 `LATE_VOICE_LIMIT_MS`（30 秒）还没醒就不念，`device-watch.ts` 说一次 `onAsleep`，由 `ReadingStops.asleep(编号)` 以 `device-asleep` 收尾，不补读。整条念的话用 `DeviceSlow.whole` 看着。
- `output-hold/`（2026-12-22，同一份记录）：慢设备不关。每个设备开起来要多久由软件自己量（`output-pace.ts`，按真实设备编号存在 `softhearts.outputPace.v1`，**不看设备叫什么**），超过 `SLOW_OUTPUT_MS` 记慢，连着几次都快就忘掉（只慢过一次的忘得更快）。没开麦克风时浏览器不给页面看设备名字和编号，`known-outputs.ts` 就只记「系统默认」这次运行里的快慢。慢的那个，朗读开着、她在桌面上、你在电脑前时，叫醒信号一直放着不关；什么时候放手只看 `hold.ts` 的 `mayHold`（锁屏、睡眠、你走开几分钟、朗读关了、电池、无线设备）。快的照旧规则。**电话开着时，有线的输出不管量到快慢都不关**（2026-12-23，`docs/claude/2026-12-23-call-silent-on-speaker.md`：安静三分半钟就会被关掉，喇叭睡着的电脑上她下一句要等十几秒）。通话里每 15 秒最多问一次设备名字，直到知道是不是蓝牙；留住用的底音不让她第一句多等（`output-wake/wake.ts` 的 `lead`）。接线在 `src/wiring/output-hold-wiring.ts`，只有桌宠那个窗口占。名单只认最后一次插拔之后问的（先问的后到不算）；设备报了一次变动、而看得见名字的名单一模一样，开着的那次照样记（通话里同理只认最新的，2026-12-24，审查 c629）。
- **别在等声音线程时去问设备名单（2026-12-23，`docs/claude/2026-12-23-call-silent-review.md`）**：浏览器只有一条声音线程，慢设备正在开时，名单要等它开完才回来。问不到不等于「你改主意了」，也不等于「设备没了」；要问的在叫醒之前问好（`output-sink.ts` 的 `lookBehind`）。这类先后顺序用 `tests/sound-orders.test.ts` 量：假机器按真机量到的脾气来（`tests/helpers/sound-machine.ts`），随机打乱，`SOUND_SEEDS=2000 SOUND_FIRST=1` 可以多跑。
- **喇叭开好时，开之前的事可能已经过期（2026-12-23，`docs/claude/2026-12-23-review-c626-output.md`）**：想要叫醒的理由写在 `output-wake/wake.ts` 的 `needed`，开好那一刻才问，新来源要在那里说得出理由（那份记录里有全表）；换设备途中她脚下那只还在不在，看声音图的时钟（`output-move.ts`），不问名单。`sinkChanged()` 是有设备插拔，只是重新挑选用 `sinkChanged(false)`。
- **改这里或麦克风（`src/senses/`），要在真喇叭上过一遍**：全套测试通过后会自动跑（`scripts/dev/real-machine/README.md`）；假设备的测试看不出喇叭被关掉。
- **带回声消除的麦克风要等喇叭（2026-12-24，`docs/claude/2026-12-24-mic-before-speaker.md`「复查」）**：应用开过喇叭、喇叭又睡着时，麦克风 0.24 秒就「打开」了，第一帧声音要等喇叭开好（约 13 秒），和谁先叫无关。量麦克风时看第一帧，别看打开成功；空白的新进程量不出来。这段时间现在用一路不带回声消除的垫着（`src/senses/mic-cover.ts`，`docs/claude/2026-12-24-mic-stand-in.md`：垫着的必须先开、用设备的另一个名字开，她出声时不收）。打开后 15 秒没来过一帧，浏览器会自己结束这一路；`src/senses/mic-again.ts` 会重新要（`docs/claude/2026-12-24-slow-speaker-mic.md`）。
- **她出声的起止只有一个地方记（2026-12-24，`src/senses/her-sound.ts`）**：放她的声音的只说开始和结束，听房间的只来问（`MediaInput.herSoundUntil`），每次结束都留 0.2 秒尾巴。别再另记一份、别直接改（`docs/claude/2026-12-24-review-c632-mic.md`）。
- `stand-in/`（2026-12-22 做的，2026-12-24 接上，`docs/claude/2026-12-24-speaker-permission.md`）：清单第一个输出还在慢慢打开时，她这一句先从**同一张清单**的下一个出来；第一个 0.6 秒内就醒的话直接用它；醒了之后的下一句才回去，一句话中间不换；清单以外的设备绝不用（每句开始前再看一眼清单）；第一个是耳机时，只有另一副耳机能替，喇叭、显示器不行，没有就照旧等（说给耳机听的话不外放）。`place.ts` 是 `audio-output.ts` 唯一要打交道的一层：什么时候开（必须在叫醒慢的那个**之前**）、哪一句走它、什么时候收。它是一个媒体元素加页面自己混的声音，不是第二个声音图。窗口从它出声时 `standsIn` 为真：麦克风的回声消除管不到那个输出，通话里这一句不听插话（停止键、按钮照样停）。她出声的起止照旧走 `onSpeaking`，时间按这个元素真的放到哪儿算。
- **两条量出来的事实，改这里之前先知道**：浏览器只有一条声音线程，慢设备在开、在关的时候，别的输出、麦克风、设备名单都得等它；任何 `new AudioContext`（不管建在哪个设备上）都会同步问一次系统默认设备，默认设备冷着时整页停住，所以永远先用听不见的元素把它叫醒。
- **停（2026-12-21）**：窗口里她的声音怎么结束都走 `reading-stops.ts` 的 `ReadingStops`：`stop(原因)` 必须带原因并告诉宿主；宿主自己停的走 `hostEnded(编号)`，只在这里停，不回话（回话会盖掉真正的原因）。
