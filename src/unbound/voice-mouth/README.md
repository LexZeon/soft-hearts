# voice-mouth：说话时嘴张多大（I-283）

她说话时嘴跟着声音的大小开合，停顿处合上（I-283，看萤时说"嘴巴动的也不行"，答"做"）。记录 docs/claude/2026-12-06-i283-voice-mouth.md。

小窗和全屏共用一张嘴（`../mouth.ts` 的 `UnboundMouth`）。这里只决定**这一刻嘴张多大**（0 到原来节拍的最大值 0.68）；之后每个模型自己的校准、下限、上限、元音、嘟嘴说话都在 `../mouth.ts` 和 `shared/behaviors/part-mix/`，没变。

| 文件 | 做什么 |
|---|---|
| `index.ts` | `VoiceMouthDrive`：两种来源。**声音**：云端语音（Fish、百炼）发来的响度（speech-face 提示的 `levels`，每 40 毫秒一个）按真实时间存在 `LevelTrack`（`shared/voice/level-track.ts`）里，每帧读稍后 50 毫秒的响度，和这一刻前后最响的那一下比，停顿处合上。换了一条回复（提示编号 `#` 前面那截变了）就清掉上一条的响度；"开始"提示说现在听到哪一段，那段没有响度（系统语音、退回别的声音）就打节拍（C-477）。**节拍**：没有响度时（系统语音、电话里的短声），快慢和每一下的高度在范围里漂，种子固定。`levelOpening` 是响度到张嘴的纯函数 |
| `vowels.ts` | **I-286 第 3 步**：`VowelTrack`（元音帧按真实时间存放）和 `VowelShaper`：每帧读 `vowelLeadS` 之后的那一帧，给出五个元音的配比（`shares`，和为 1）、跟多远（`trust`，0～1，听得不清就退回偏あ）、嘴合上多少（`closed`，0～1 连续）。"顺"在这里做：短于 `holdMinS` 的元音并进旁边的形里（最短保持），配比按 `shapeRate` 过渡（两个形之间渐变，不硬切） |
| `vowel-mix.ts` | `mixVoiceVowels`：声音的元音配比叠到表情（I-175）上：声音定形状，表情把形状往自己那边偏一点（`expressionPull`），开口幅度照表情打折；模型缺的形退回あ；最小开口照旧（`withFloor`） |
| `knobs.ts` | 旋钮（`handbook/knobs.md` 的表从这里生成） |

## I-286 第 3 步：声音读出的元音

云端语音（Fish、百炼）和电话里付费声音的"嗯、啊"，在播出前由元音读取器（`shared/voice/vowel-reader/`，经 `shared/voice/vowel-feed/`，`src/voice/voice-vowels.ts`）读一遍，读出的帧作为 speech-face 提示 `vowels` 发来（每 20 毫秒 7 个数：a i u e o closed confidence）。`VoiceMouthDrive` 把它们和响度并行用：

- **嘴形**：`vowelShares` / `vowelTrust` 由 `../mouth.ts` 用 `mixVoiceVowels` 叠到表情上。`trust` 为 0（没读到、听不清、系统语音）时就是原来的样子：偏あ，响度开合。
- **开合**：`closedTrust` 那么多听读取器的 `closed`（连续量），其余听响度。
- **系统语音（I-286 第 4 步，`src/voice/system-shadow/`）**：本机安静地用同一个声音再念一遍（影子），读出的帧也作为 `vowels` 发来；第 5 步（12-08）起影子也带响度，作为标了 `mouthOnly` 的 `levels` 发来：嘴把它当声音的响度用（来源 `voice`，和云端语音一样一个字一个字开合，停顿处合上），舞台表情层不读它。影子没带响度时（第 4 步的回答）嘴是节拍，有影子帧的地方开合 `beatClosedTrust`（1）那么多听读取器的 `closed`；没有影子的地方照旧打节拍。云端试听、电话里付费的短声同样带只给嘴的响度。
- **一句话开头**：读取器要多听 160 毫秒才出第一帧，PCM 来得不够早时开头那一小段没有帧，嘴用响度顶着，帧到了再平滑接上（`coverRate`）。
- 换回复、停读、`reset` 都清掉元音帧；读取器按声音记着说话人（换声音就忘）。
- **暂停（12-08，喂零食 B06）**：提示 `hold`（`aheadMs` 毫秒后声音停住）让嘴丢掉那一刻以后的响度和元音帧（`LevelTrack.dropFrom`、`VowelTrack.dropFrom`），不清这一轮和"现在听到的段"：不是结束。继续时发送方（`src/voice/face-timeline/`）按新时间重发。发送方只发 20 秒以内要播的，很长的朗读也不会撑满这里的轨道。

- **乐器声（I-288）**：元音帧来自乐谱，不是读出来的，用法一样。`stop` 带编号时只停那一个声音（编号 `#` 前面那截要对上），并让嘴合上 `stopShutS` 秒，不再按节拍空张一下；不带编号的照旧全部清掉。朗读以外的短声（`isShortSoundKey`）响着时，没有"正在说话"的标记嘴也动，幅度乘 `shortSoundScale`，别处来的 `hold` 不管它。

测试 `tests/i286-vowel-mouth.test.ts`、`tests/i286-vowel-feed.test.ts`、`tests/i286-voice-output-vowels.test.ts`；变异检查 `scripts/dev/mutations/unbound.json` 和 `voice.json` 的 `I286-*`；评测 `scripts/voice/lipsync-eval/pipeline-eval.mjs`。

接线：小窗 `../window-mode/window-stage-face.ts` 的 `speechFaceCue` 把提示也交给嘴；全屏 `../main.ts` 的 `api.onSpeechFace`。嘴的时钟由 `../mouth.ts` 给（`performance.now()`，测试里可换），不能用每帧间隔加起来：每帧间隔被截短，电脑一卡嘴就永久落后声音。

测试 `tests/i283-voice-mouth.test.ts`、`tests/i283-voice-mouth-edges.test.ts`（回复接回复、没响度的段、响度轨道的边界）；变异检查 `scripts/dev/mutations/unbound.json` 的 `I283-*`。
