# 乐器声（I-288）：她自己的说话声，程序现合成

她说话时不念字，而是一串乐器声，一个音节一个短音（像《动物森友会》《传说之下》《饥荒》里角色"说话"）。全部由代码合成，不带任何声音文件，不联网、不花钱、不用密钥。

第 1 批：合成模块、播放入口、开发者测试命令。第 2 批：成为一种声音（`instrument`）和默认朗读，每个角色一个乐器和音高，从系统语音迁移一次（能一键换回），通话和喂食也用它；第 3 批（现在）：角色页「她的声音」里选乐器、调音高、试听，加一次性的首次说明。方案和用户原话：`docs/claude/2026-12-11-i288-instrument-voice-plan.md`；记录：`docs/claude/2026-12-11-i288-batch1-synth-playback.md`、`docs/claude/2026-12-11-i288-batch2-provider-migration.md`、`docs/claude/2026-12-11-i288-batch3-voice-ui.md`。

## 一句话怎么变成声音

`synthesizeInstrumentVoice(text, { instrument, pitchSemitones?, tone? })` 返回 `{ pcm: Float32Array, sampleRate: 44100, notes, durationSec, nextSec }`。

- **一句在哪里结束**：声音数据正好到下一句该开始的地方（`durationSec`），也就是这句收尾标点自己的停顿，后面不再垫空白。回复是逐句合成、首尾相接放的，所以句间停顿和整段一次合成的一样（约 0.3～0.45 秒）。没有标点收尾的一句，也留一个句号的停顿。同一句切成几片时，片和片之间接在 `nextSec`，不停顿。

- **四种乐器**：`square` 方波（8bit）、`hum` 哼哼（带元音色彩）、`ocarina` 陶笛、`cello` 大提琴（I-296，`cello.ts`：弓弦加琴身共鸣，起音慢、揉弦在起头之后才来、一点弓噪声；一根弓可以连着几个音节，不是严格一字一音，但每个音节仍有自己的一个“说出的音”给嘴跟；从三版试听里选了 A：暖的中音，一根弓 1 到 3 个音节；One 的两张预装卡用它，已装好的 One 没改过乐器的跟着换一次，见 `shared/voice/preset-instrument-follow.ts`）。三种老乐器一个采样都不能变（`tests/fixtures/instrument-legacy-golden.json` 守着）。
- **文字到音**（`tokenize.ts`）：汉字、假名、谚文一字一音；字母文字的词大约每 2.8 个字母一个音；"ー" 拖长前一个音；只看标点（逗号短停、句号长停、问号、感叹号、省略号；破折号同逗号）。数字里面的小数点、时分冒号、千位逗号不算停顿。不识别任何词，所以和语言无关。
- **音到旋律**（`compose.ts`）：五声音阶上的小步子，步子由这个音自己的文字做种子，所以同一句话、同一个声音、同一份心情，每次出来的声音一模一样；一个短语整体慢慢下落；句号落下、问号一定高过前一个音、省略号拖长下滑、感叹号整句抬高。
- **心情**（`mood.ts`）：输入是系统语音已经在用的那份 `SpeechTone`（`shared/voice/speech-mood-tone.ts`，语速和语调各在 [-1, 1]，每条回复冻结一次）。连续地映射到音高偏移、语速、音域、跳跃、句尾下落、停顿、音量、断连。读心情，不写。
- **合成**（`timbres.ts`、`dsp.ts`）：每个音符的起头有起音、结尾有淡出、被下一个音截住前有一小段收尾，所以没有硬截断和咔哒声；最后去掉直流。
- **响度**（`loudness.ts`）：三种乐器合成后按听感加权的响度对齐到同一个值（旋钮 `loudnessDb`，比云端朗读低约 4 分贝），然后才乘上心情自己的音量；声音最大值不超过旋钮 `peakCeiling`。旋钮在 `shared/behaviors/instrument-voice/knobs.ts`。

## 播放

`StreamingVoicePlayer.acceptSamples(id, samples, sampleRate, tag)`（`src/voice/EmotionalVoice.ts`）：直接收现成的 Float32 声音数据和采样率，走和云端声音同一条队列、租约、暂停、停止、按响度开合嘴、元音读取。云端的 base64 24 kHz 那条路先解码再走同一个入口，行为没变。按响度开合嘴的窗口按采样率算成 40 毫秒（24 kHz 时仍是 960 个样本）；元音读取（`voice-vowels.ts`）拿到声音自己的采样率。

`test-play.ts` 的 `InstrumentTestVoice` 把一句话用乐器声播出来、嘴跟着动（按"试听"的方式：嘴和脸跟着，舞台自己的小表情和另一个窗口的嘴不读它）。开发者测试命令「测试：乐器声」用它（`electron/safety/test-commands/entries-instrument.ts`，`src/wiring/instrument-test-wiring.ts`），默认方波，「测试：乐器声陶笛」「测试：乐器声哼哼」换乐器。

## 渲染样音和检查

`node node_modules/tsx/dist/cli.mjs scripts/dev/instrument-samples.ts [文件夹]`：每种乐器一句中文一句英文，外加陶笛在心情两端各一句（大提琴加陶笛对照用 `scripts/dev/cello-audition.ts`），每个都有 WAV 和频谱图，并打印时长、音数、响度、峰值、直流。

## 第 2 批：接进朗读（`reply-voice.ts`、`migration-row.ts`）

- **朗读**：`VoiceOutput` 把 `instrument` 当成播放器类声音（和云端一样开回复、逐句放行、气泡跟着、点一下停、新回复打断）。每一句由 `saySentence`（`say-sentence.ts`）分小片合成、交给 `acceptSamples`，然后走和主机 "done" 一样的收尾（`segmentDone`）。请求编号带前缀 `instrument:`，主机的取消和释放跳过它。单独一段文字（试听、单句）先按句切（`instrumentSegments`），第一句尽快出声。回复的心情在第一句冻结（`appendReply` 的 tone）。
- **动作描写不奏**（2026-12-25）：括号、单星号里的动作描写和别的声音一样跳过，用的是同一处 `shared/voice/speakable-text.ts`。`saySentence` 在合成前去掉（回复、试听、付费声音音量为 0 时的替身都经过它）；屏幕上的字不变，嘴型跟着实际奏出来的乐谱。整段只有动作描写时不出声。短音和语气词是固定文字，不经这里。
- **诊断和日志**：provider `instrument`，voice 是乐器名，`hostFirstAudioMs` 是这一句合成用了多少毫秒；不记文字。
- **乐器和音高**：卡上的 `voice.instrument`、`voice.instrumentPitch`（`shared/foundation/character-voice.ts`），解析函数放进 `voicePlan`；`instrumentSpecOf(config)` 读出来，没有就方波、0。
- **换回那一行**：`InstrumentMigrationRow`（控制窗口「声音」下面），读 settings 里的迁移记录，按 `instrumentRevertPlan` 只换回迁移后没改过的角色，经平常的保存（`saveCharacterVoice`、设置保存）写。
- **通话和喂食**：`src/voice/voice-call/call-controls.ts` 的短音、`src/initiative/feed-cue-player.ts` 的语气词，在窗口里现合成。

## 第 3 批：角色页的界面

- **页面**：`src/cards/CharacterVoiceInstrument.ts`（乐器下拉、音高滑条加读得出的值和「回到自动」、两个试听按钮），挂在 `CharacterVoiceControls` 里；规则（显示什么、回到自动去掉字段而不是存 0、试听拿什么）在 `shared/voice/instrument-form.ts`。只改表单，保存仍是「保存她的声音」。
- **试听**：`src/wiring/instrument-trial-wiring.ts` 用 `InstrumentTestVoice.play(乐器, 句子, 心情, 音高)`（第 4 个参数是这一批加的），在窗口里合成、走窗口自己的播放器，不写卡、不写设置。
- **首次说明**：`shared/voice/instrument-intro.ts`（规则）和 `src/wiring/instrument-intro-wiring.ts`（控制窗口里说一次，标记 `tts.instrumentIntroduced`）。

## 给第 3 批留的接口（已用上）

- 选乐器、调音高：改卡上的 `instrument`、`instrumentPitch`（`voiceFromForm` 已经带着它们走；`VOICE_PROVIDER_FORM.instrument.pitch` 是 false，因为乐器音高按半音，不用系统声音那根滑条）。内部通道 `set_character_voice` 已经能设。
- 试听：`tryVoice(text, provider)`（`src/wiring/voice-wiring.ts`），乐器声在窗口里出。
- 音高推算的旋钮：`INSTRUMENT_VOICE_KNOBS.pitch`。

## 给第 2 批留的接口（第 1 批写的，已用上）

- 合成：`synthesizeInstrumentVoice` 的 `instrument`、`pitchSemitones`（每个角色自己的音高）、`tone`（每条回复冻结的那份）。
- 播放：`StreamingVoicePlayer.acceptSamples` 加 `accept({ type: 'done' })` 收尾。`VoiceOutput` 里的"乐器"分支要自己调用它；`InstrumentTestVoice.play` 是一个最小的参考用法。
- 音符的起止时间和伪元音在 `InstrumentSpeech.notes`（口型已经用上，见下）。

## 嘴型跟着乐谱（`score-mouth.ts`）

- `scoreVowels(speech)`：乐谱变成每 10 毫秒一格的元音帧，和元音读取器读出的同一种数字；休止和句末合上，重叠的音听后起的。不猜，也不认是哪种模型。
- 朗读和试听：帧作为 `acceptSamples` 的最后一个参数跟着声音走，起播时刻由播放器给（`../face-timeline/ready-vowels.ts`）。
- 通话短音、喂食和等待的语气词：`shortSoundCues(key, sound, aheadMs)` 直接给出提示。编号以 `SHORT_SOUND_KEY_PREFIX` 开头的，是朗读以外的短声，嘴不用等"正在说话"的标记。
- 停下：乐器声发带编号的 `stop`，只停自己。新加一种会出声的地方时，照着发自己的编号。

## 很长的一句（`say-sentence.ts`、`pieces.ts`）

合成在窗口自己的线程上，每个音约 1 毫秒。`instrumentVoiceSteps` 每做完一个音停一下，`saySentence` 攒到约 6 毫秒就把窗口让出来，并检查还要不要；声音和一口气做的逐个样本相同。超过 `PIECE_SOUNDS`（120）个音的一句切成几段，旋律靠 `soundsBefore` 接着走。排着超过 120 秒没播的就先不做。量到的数字：`docs/claude/2026-12-11-i288-score-mouth.md`。

## 旋律与逐字（I-299，四种演法都留，设置里选，默认逐字）

来由和用户的原话见 `handbook/ideas.md` 的 I-299：更美、更有旋律，所有乐器都是；旋律按角色卡数值分类预装权重，再由乐器演出来；另有一种不按旋律、一个字一个声音的演法。

**怎么选（听完四版）**：角色页「她的声音」乐器下面的「怎么演」（四个单选，`src/cards/CharacterVoicePlayStyle.ts`；她用别的声音时「看看她的乐器」展开）和设置「声音」一栏的「乐器声怎么演」（旁边有按钮带去前者）是同一个设置，都经 `play-setting.ts` 写，存盘失败退回真的那个值。全局一份，用乐器声的角色一起换（`voice.instrumentStyle`，`shared/foundation/instrument-voice.ts` 的 `InstrumentPlayChoice`）：逐字（默认）、旋律、旋律加和声、原来的。没存过选择的档案读作逐字，逐字时不往设置文件里写；对她说、用户自己的 Claude 经内部通道（`voice_instrument_style`）也能改。原话三句，按时间："声音都可以留，在设置里选，默认改为新旋律+和声" → "默认还是选新旋律" → "默认还是逐字"。

`synthesizeInstrumentVoice(text, { instrument, playStyle, melody })` 多了两个可选参数，**不给就是原来的演法，一个采样都不变**（"原来的"这一档就是不给）（`tests/fixtures/instrument-legacy-golden.json` 和 `tests/i299-melody.test.ts` 守着）：

- `playStyle: 'melody'`（旋律）：按乐句写旋律；
- `playStyle: 'letters'`（逐字）：不按旋律，一个字一个短声，音高几乎不动，标点处喘气，问句收尾略抬；任何乐器都能用；
- `melody: { profile: { classId, seed }, context, harmony }`：她的旋律权重（类和小动机的种子，一般是角色 id）、这句话在整条回复里的位置（第几句、共几句、前一句怎么结束的）、很轻的和声（只在试听里）。

### 代码在哪里（`melody/`）

- `engine.ts`：旋律引擎，**和乐器无关**。输入文字、权重和心情，输出音（音阶级数、长短、响度）；乐器只管演。音阶级数全是整数，所以每个音都在音阶上。乐句往上走到高点再落下来，多数一级一级，偶尔跳一下、跳完往回走一步；陈述句落回主音（一条回复里只有最后一句完全落定，前面的落在三度或五度），收尾的感叹句同样落回主音（整句抬得更高、最后一个音用满力，所以听起来不同于句号；从不落在八度上，问句也从不），问句停在最高处没落完，"……"停在二度，逗号是半终止；问句后面的一句像回答，更低更平；长短由类的 swing、重音和 holdLast 定，乐句之间喘一口气。
- `motif.ts`：她自己的小动机（3 到 5 个音，由角色 id 和类定），回复开头带出，后面的乐句有时带出它的变奏（升高、降低、倒过来、缩短、拉长）。
- `phrases.ts`：文字变成乐句（标点之间）；没标点的长句从中间换一口气。
- `scale.ts`：六种调式（五声大调、五声小调、大调、小调、多利亚、利底亚）和"级数到频率"。
- `letters.ts`：逐字演法。
- `voices.ts`、`reverb.ts`、`play.ts`：四种乐器怎么演这些音，再加一点空间感（合成的小混响，每种乐器的量不同），去直流，响度对齐，结尾收到零。响度对齐之前，合成出的声音先压在峰值上限（`peakCeiling`）以内，每种乐器、每种演法都一样（`play.ts` 的 `melodyBufferSteps`，`tests/i299-melody-peak-cadence.test.ts` 守着）。大提琴用 `cello.ts`（加了几个只给旋律版用的可选字段：起音更慢、尾音更长、揉音更晚更深、把最低的琴身共鸣压薄）。
- `types.ts`：`InstrumentPlayStyle`、`MelodyProfile`、`MelodyContext`。

### 旋律权重从哪里来

`shared/voice/instrument-melody-class.ts`：从角色卡里真有的数值（心情底色 D O E N C 和四个倾向权重，加上声音描述里读出的音色词，读法和系统语音挑音色是同一份）算出她属于六类里的哪一类（明亮活泼、温暖平静、害羞轻柔、清冷克制、俏皮、中性）；什么数值都没有的卡归"中性"。每类一组预装权重在 `shared/behaviors/instrument-melody/knobs.ts`（每类带"用户可能怎么说"）。心情在她这一类里面再挪：开心走亮调式、音区高一点、快一点；难过走暗调式、低一点、慢一点。预设的三个角色：Gene 俏皮、Mumi 害羞轻柔、One 清冷克制。

### 怎么接进朗读（已做，2026-12-19）

1. 设置 `voice.instrumentStyle` → `VoiceOutput` 开一次朗读时冻结进 `instrumentSpecOf(config, style)`（`reply-voice.ts`）；她的旋律类和种子来自声音方案 `voicePlan.melody`（`character-voice-resolver.ts` 用 `melodyClassOfCard(card)` 和角色 id 算）；`playOptionsOf(spec, context)` 把四个选择变成 `playStyle` / `melody`（"原来的"什么都不给）。
2. `say-sentence.ts` 每句用 `melodyContextOf(segments, index, whole)` 算出这一句的位置（第几句、共几句、前一句怎么结束，`melody/sentence-end.ts`）。**共几句只有在整段文字已知（试听、整段朗读）、回复已经收尾、或后面已经来了下一句时才知道**；一条回复边流边读时，没有后文的那一句不带总数，按"最后一句"完全落定——首字速度不能等后文，而整条回复停在没落完的音上更糟。代价：多句回复里，每句出声时还没有后文的那几句也会落定，"到最后才落定"只在后文先到时才完整。
3. `test-play.ts`（角色页试听、开发者测试命令）也按设置演，传 `look`（`instrumentSpecOf` 的结果）；用现在这位角色的类。
4. 短声（通话的"嗯"、喂食、等待的语气词）走 `instrumentSentence`，不看设置，永远是原来的演法。
5. 句间的空隙：旋律版的声音在最后一个音之后多留最多 0.16 秒给空间感的余音，所以句与句之间比旧版宽 0.05 到 0.2 秒（量过，大提琴最多：0.29 → 0.47 秒，其余 0.30～0.34 → 0.36～0.38 秒）；声音本身包含这段，所以句和句仍首尾相接。
6. 做声音不卡窗口：大提琴的一根弓以前是一整块（一个音节约 10 毫秒，连着几个音节一块做完，量到最长 26 毫秒），现在每 2048 个采样让一次（`cello.ts` 的 `renderCelloBowSteps`，采样一个没变）；旋律版在响度对齐之前多让一次。数字见 `docs/claude/2026-12-19-i299-default-melody.md`，量法 `scripts/dev/i299-default-measure.ts`。

### 心情换一种说法（2026-12-27，`saying.ts`）

逐字、旋律两种念法之上再叠一层（原来的念法、短声不动）：冻结的语气带一个 `say`（亲近、想念、失望……，`shared/voice/speech-mood-tone.ts`），旋钮 `shared/behaviors/instrument-mood/knobs.ts` 决定先叫一声还是一路冲、哪儿停一下、前后哪半有劲、几个字并不并成一声、每声落得快慢、收尾软硬。快音最多连四个就换气（再长听着像发抖；开心例外，旋钮 `free`），`INSTRUMENT_SAYING_JOIN` 一个开关退回一字一声，两个字的话保证两声。平静没有 `say`，和以前一个采样不差。守着的：问句最后一个音最高且不下滑；旋律版每个乐句最后一个音不动；最高的音不比平静时高；并成一声时文字一个不丢；整句长短、响度、出声时刻和原来差不多；整句第一个音不放软。量法 `scripts/dev/instrument-moods-measure.ts`，测试 `tests/instrument-moods.test.ts`。记录 `docs/claude/2026-12-27-instrument-moods.md`。

### 渲染试听页

`node node_modules/tsx/dist/cli.mjs scripts/dev/i299-audition.ts`：四种乐器 × 四个版本（现在 / 新·旋律 / 新·旋律+和声 / 逐字）× 三句话 × 两种心情，加三个预设角色的类对照和一条三句的回复，写到主仓库的 `.local/i299-melody/`（WAV、音高图、`index.html`、`numbers.json`）。`scripts/dev/i299-measure.ts` 量大提琴的起音和揉音、各频段能量、余音、做一句话要多久。
