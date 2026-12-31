# vowel-feed：把元音读取器放在云端语音的每块声音前面（I-286 第 3 步）

云端语音（Fish、百炼）的声音一块一块到，播放器在播出前排好时间。`VowelFeed` 在每块声音排时间的同时用 `VowelReader`（`../vowel-reader/`）读一遍，说出每一帧元音**在什么时候响**（墙钟毫秒，和那块的排程对得上），交给她的嘴（`src/unbound/voice-mouth/vowels.ts`）。纯函数，没有音频、没有定时器：时钟和"这块多久后响"由调用方给。声音不离开这里，只出数字。

```ts
const feed = new VowelFeed({ now: () => performance.now() });
feed.use('fish|drama-3', 24000);                 // 哪个声音；换了声音（别的角色、Fish 换百炼）读取器忘掉说话人，同一个声音记着
const runs = feed.push('reply#0', pcm, aheadMs); // 这块 aheadMs 毫秒后响；返回这次读完的帧（一段一段，每段连续）
const rest = feed.end();                         // 这一句合成完了：读取器扣着的最后约 160 毫秒
feed.discard();                                  // 被打断：没交出的丢掉，说话人保留
feed.retime(cutMs, shiftMs);                     // 喂零食暂停后继续：cutMs 以后的声音晚 shiftMs 响，还没交出的帧跟着移（12-08）
```

- 段（`key`，回复编号#句号）换了，上一段先 `end()`。
- 每段 `VowelRun` = `{ key, aheadMs, stepMs: 20, frames }`，`frames` 是平的，每帧 7 个数（a i u e o closed confidence，`FRAME_STRIDE`），也就是 speech-face 提示 `vowels` 的内容（`shared/voice/speech-face-cue.ts`，`VOWEL_STRIDE`）。
- 一帧的声音已经过去超过 `staleMs`（默认 200 毫秒）的不交出：嘴用不上。
- 帧比声音晚出 `delayMs`（约 160 毫秒）：声音比它早排出 160 毫秒以上时，帧在声音响之前到嘴；一句话开头最常晚，那一小段嘴用响度顶着。

用在：`src/voice/voice-vowels.ts`（`VoiceOutput` 和电话里 `FillerPlayer` 的入口）。测试 `tests/i286-vowel-feed.test.ts`、`tests/i286-voice-output-vowels.test.ts`；变异检查 `scripts/dev/mutations/voice.json` 的 `I286-feed-*`。
