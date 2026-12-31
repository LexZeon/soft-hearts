# face-timeline：她的口型数据跟着声音的时间走（I-286 后续）

云端语音（Fish、百炼）每块声音排好播放后，`VoiceOutput` 发出"口型数据"（speech-face 提示 `levels` 响度、`vowels` 元音帧，`shared/voice/speech-face-cue.ts`），每条带 `aheadMs`："从现在起多少毫秒后播放"。这个文件夹是发送方：

| 文件 | 做什么 |
|---|---|
| `timeline.ts` | `CueTimeline`：按发送方的时钟（毫秒）记住当前朗读每块的口型数据，只记数字，不留声音。只放出 `horizonMs` 以内要播的；暂停（`hold`）时把切点以后的留下，继续（`resume`）时整体后移、按时重发；`clear` 时全丢。纯的，时钟由调用方给 |
| `index.ts` | `SpeechFaceSender`：`VoiceOutput` 用的入口。每块声音：响度 + 元音读取器（`../voice-vowels.ts`）读出的帧，经时间线发出；定时器随播放推进放出后面的；`start`、`stop` 直接发 |
| `ready-vowels.ts` | 声音自己带着元音来时（乐器声的乐谱，I-288）：把现成的帧按真实起播时刻变成 `vowels` 提示，不经读取器 |
| `knobs.ts` | 旋钮（`horizonMs` 20 秒；`handbook/knobs.md` 的表从这里生成） |

## 为什么在发送方管

- **长朗读**：声音到得比播得快（约 2.5 倍），播放器到一块排一块，越排越靠前。以前一到就全发：墙上约 40 秒后提示超过 60 秒被校验整条拒绝，各个接收方的环满了挤掉马上要播的，单段超过约 100 秒后半程嘴就不跟声音了。现在接收方最多只拿到 20 秒以内的，容量不用跟着段长变。
- **喂零食暂停（B06）**：播放器把剩下的声音整体后移了暂停的时长，以前已发出去的响度和元音没跟着移。现在暂停时发一条 `hold`：接收方丢掉切点以后的（**不是**结束：这一轮、它的"开始"和表情重音都留着），继续时这里按新时间重发；已经播过的不重发。读取器在暂停期间时钟停住（`VoiceVowels.freeze`），继续时它还扣着的帧也跟着后移（`VowelFeed.retime`）。

## 接收方怎么处理 `hold`

- 舞台说话表情层 `src/voice/speech-face/layer.ts`：响度轨道丢掉切点以后的（`LevelTrack.dropFrom`），按旧时间排好、还没开始的有声重音丢掉（记作 `dropped`/`hold`）。
- 小窗和全屏的嘴 `src/unbound/voice-mouth/`：响度和元音帧都丢掉切点以后的；这一轮和"现在听到的段"不变。
- 主进程：`electron/unbound/mood-bridge.ts` 用同一条校验（`aheadMs` 在 -1000～60000 之间）；多人同台时 `electron/unbound/company/stage.ts` 像 `stop` 一样送到每个窗口。只有数字，没有声音。

## 没走这里的

- 系统语音（窗口里没有 PCM；它的元音来自主进程的影子，`../system-shadow/`）、电话里的付费短音（`../voice-call/filler-player.ts` 的 `FillerPlayer`，不到 1 秒）。
- 试听（I-286 第 4 步起）：发元音帧、响度（第 5 步起，标 `mouthOnly`：只给嘴，舞台表情层不读）和暂停时的 `hold`，不发开始：试听时她的嘴在动，元音让嘴形对上，响度让嘴一个字一个字开合；表情层不该为试听排重音。时间线照样带着 `mouthOnly` 标记，暂停切开的后半段也带着。

测试 `tests/i286-face-timeline.test.ts`（200 秒、2.5 倍速到达的朗读在第 150 秒；段中途暂停 3 秒；打断）；变异检查 `scripts/dev/mutations/voice.json` 的 `FT*`、`unbound.json` 的 `FT-*`、`stage.json` 的 `FT-layer-hold-keeps-accents`。记录 `docs/claude/2026-12-08-i286-lipsync-plan.md`「长朗读和暂停后的对时」。
