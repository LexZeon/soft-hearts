# system-shadow：系统语音念的时候，嘴也有元音（窗口这一侧，I-286 第 4 步）

系统语音照旧由浏览器念：声音、停顿、打断、喂零食暂停、从上一个词重新念，全都不变。这里只听 `SpeechOutput` 报的事实（`../speech.ts` 的 `onTrack`：交给引擎的一段、开始、词边界、暂停、继续、结束），向主进程要这一段的影子（`window.desktop.systemVoiceShadow`，见 `electron/voice/system-shadow/`），对好时间后作为 speech-face 提示 `vowels` 一点一点发给她的嘴。

| 文件 | 做什么 |
|---|---|
| `align.ts` | `ShadowAligner`（纯的）：影子的 0 毫秒在墙上是什么时候。先用浏览器的"开始了"，之后每个词边界都是一次读数（墙上时间 − 这个词在影子里的位置），取最近 6 次里最小的：浏览器报词总是晚到（约 50 毫秒一轮询），从不早到。暂停时什么都不发，继续时整体后移暂停的时长。每次只发声音前方 1.2 秒以内的帧；时间变了就从声音稍后一点重发，新的盖掉旧的 |
| `index.ts` | `SystemShadowMouth`：每段要一次影子，到了就按上面的时间发出去，之后每 250 毫秒发下一截；结束、被打断、下一段开始时停下，迟到的影子丢掉 |
| `knobs.ts` | 旋钮：`enabled`（默认开；关掉 = 系统语音的嘴和以前一样只打节拍）、`startLagMs` 等（`handbook/knobs.md` 的表从这里生成） |

接线：`../VoiceOutput.ts` 只加了几行（创建它、把 `onTrack` 接上、发出时加上这句的键），发出的元音和这句的"开始"用同一个键；试听也发（试听时她的嘴本来就在动，只发元音和只给嘴的响度，不发别的）。电话里系统语音的短音（`../voice-call/filler-player.ts` 的 `FillerPlayer`）同样用它，键是 `filler#…`。回复开始想的时候，`src/wiring/voice-wiring.ts` 的 `prewarm` 先叫主进程把引擎起起来。

## 没有影子时

没有影子（声音不在本机、文字超过 200 字、关掉了、引擎失败或太慢、回答不合格），这里什么都不发，她的嘴和以前一模一样（测试逐条比对发给脸的提示）。影子还没到的一句开头，也照旧打节拍，到了再接上。

## 嘴怎么用它

第 5 步（12-08，真实渲染里看嘴）起，影子除了元音帧还带响度（每帧一个，影子声音 40 毫秒的均方根）。每段影子发两条提示：`vowels` 和标了 `mouthOnly` 的 `levels`（`shadowCues`），时间一样。嘴（`src/unbound/voice-mouth/`）拿到响度就和云端语音一样按响度一个字一个字开合，停顿处合上，元音定嘴形；舞台的说话表情层不读 `mouthOnly` 的响度，系统语音的表情时机和以前一样（按字数估）。

为什么：第 4 步只发元音，嘴对系统语音没有响度，开合只听读取器的闭合；实拍里一个短语中间嘴一直张着、只换形状，不像在说话。影子没响度（老版本的回答）时照旧走第 4 步的样子（旋钮 `beatClosedTrust`）。

测试 `tests/i286-system-shadow-window.test.ts`、`tests/i286-s5-lips.test.ts`；变异 `V-shadow-listener-isolated`、`V-shadow-checked-answer`、`S5-shadow-no-loudness`、`S5-shadow-levels-misaligned`。准确度 `scripts/voice/lipsync-eval/pipeline-eval.mjs` 的"system voice"表。
