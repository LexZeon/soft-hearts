# vowel-reader：从声音里读嘴形（I-286 第 2 步）

只看她的声音（不看文字，什么语言都行），每 20 毫秒给出 a、i、u、e、o 五个元音的权重、`closed`（嘴合上多少）和 `confidence`（有多确定）。方案和数字见 docs/claude/2026-12-08-i286-lipsync-plan.md 的「第 2 步：认元音」。

**第 3 步已接到她的嘴上**：`shared/voice/vowel-feed/` 把它放在云端语音每块 PCM 前面（`src/voice/voice-vowels.ts`），嘴在 `src/unbound/voice-mouth/vowels.ts`。这里的算法没有改。

```ts
import { VowelReader } from '../../shared/voice/vowel-reader';
const reader = new VowelReader(24000);          // 任何采样率
const frames = reader.push(float32Chunk);        // 任意长度的块；返回这次新完成的帧
const rest = reader.flush();                     // 这段声音结束：取走剩下的帧，说话人的"适应"保留
reader.reset();                                  // 换了声音：全部忘掉，包括说话人
```

- 每帧 `{ a, i, u, e, o, closed, confidence }`，五个元音加 `closed` 等于 1。
- 帧比声音晚出，固定延迟 `reader.delayMs`（现在的旋钮下 160 毫秒：60 毫秒是"和附近最响的比"，100 毫秒是平滑）；第 3 步在播放之前提前算，不受影响。
- 同一段声音切成怎样的块，出来的帧都一样（有测试）。
- `confidence` 低时，元音权重会往あ（`a`）靠，第 3 步可以退回今天的样子。

## 做法

预加重 → 抽样到约 11 kHz → 30 毫秒窗、10 毫秒步长 → LPC（自相关 + Levinson-Durbin）→ 包络上找前两个峰（F1、F2）和十二段频带的高低 → 周期性判断是不是元音 → 每个说话人的特征按"听到过的平均和离散"标准化（Lobanov 一路）→ 线性判别给五个元音打分 → 前后各 4 帧平滑。认元音前，先用第三共振峰的运行均值估这个声音的声道长短，拉伸频率轴（`scaleNorm`，小孩和低沉的声音因此都能对到"平均的人"）。`closed` 来自"这一刻比前后 60 毫秒里最响的低多少分贝"、绝对静音线，以及"比这个声音平时说话的响度低多少"（`levelClosedDb`，停顿里有稳定底噪时前一条合不上）。闭嘴辅音（p/b/m）的小模型也在（`closureSpan`、`closureW` 等），默认关着：在用户自己的四个角色声音上它会让元音中间多合几次嘴，召回却几乎没涨。

| 文件 | 做什么 |
|---|---|
| `reader.ts` | `VowelReader`：流式状态、分析步、逐帧输出、平滑 |
| `dsp.ts` | 抽样、LPC、包络、峰、周期性等纯函数 |
| `knobs.ts` | 旋钮，和拟合出来的"平均的人"、判别权重（`handbook/knobs.md` 的表从这里生成） |
| `index.ts` | 对外入口 |

## 怎么重新拟合、重新打分

评测集和脚本在 `scripts/voice/lipsync-eval/`（`README.md`）。`formant-fit.mjs` 拟合特征先验和判别权重（只用 1～14 句），`formant-tune.mjs` 在 1～14 句上调旋钮，`formant-eval.mjs` 分训练、留出（15～20 句）、全部三份打分，`formant-robust.mjs` 看其他采样率、短声音和最短保持。留出的句子不拿来调任何东西。

## 已知的边界

- 权重是用 16 个 Fish 公开声音（中英日西韩）加三个 Windows 系统语音拟合的，成绩按"没见过的声音"算（留一个声音不训练）；没有真人，没有百炼的声音。换一批声音要重新量，办法见 `scripts/voice/lipsync-eval/README.md` 的「通用校准」。
- 元音只到 60% 多（中文 66、英文 62，日西韩的材料是自己设计的音节串，分数偏高）；p/b/m 在自然语句里只能合上 7% 左右。数字和限制见 `docs/claude/2026-12-08-i286-general-calibration.md`。
- 评测里 SAPI 口型 1（ae、ax、ah）有两种口径：`legacy` 全算大张，`strict` 不计 ax；英文的弱读元音（ax）声学上是中间音。
- 说话人适应靠 `priorFrames` 个"平均的人"先入为主；很短的单个声音（嗯、啊）几乎没有历史，见记录里的短片段数字。

测试 `tests/vowel-reader.test.ts`（合成元音、静音、同一段不同分块结果相同、重置、耗时）。
