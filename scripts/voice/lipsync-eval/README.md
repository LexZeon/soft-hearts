# 对口型评测集（I-286 第 1 步）

用 Windows 自带的免费朗读做"标准答案"，给任何对口型方法逐帧打分。方案见 `docs/claude/2026-12-08-i286-lipsync-plan.md`。只量不改：不碰 `src/`、`electron/`、`shared/`。

## 怎么用

```powershell
# 1. 生成声音和口型时间线（离线、免费，约 1 分钟；写到 .local/lipsync-eval/，不进仓库）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/voice/lipsync-eval/generate.ps1
# 2. 打分（要用 tsx 跑，因为"现在的嘴"那一项直接引用 src/ 里的 TypeScript）
node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/score.mjs [--matrix] [--threshold 0.15] [--no-ease] [--predictor 你的.mjs] [--json out.json]
```

- `sentences.json`：中文 20 句、英文 20 句（原创，日常陪伴口吻），覆盖あいうえお、闭嘴音 m/b/p、停顿（逗号、省略号）和几句快的（绕口令、重复）。
- `generate.ps1`：每个声音（慧慧 zh-CN，Zira 和 David en-US）念每一句，写 24 kHz 16 位单声道 wav 和同名 json（`visemes`：开始毫秒、口型号、时长、下一个口型号；`phonemes`）。
- `score-core.mjs`：纯函数（口型表、真值帧、一致率、混淆矩阵、时间偏差、对齐检查），测试在 `tests/lipsync-eval-score.test.ts`。
- `baselines.mjs`：基线，引用真实的 `rmsLevels` 和 `VoiceMouthDrive`。
- `score.mjs`：命令行和 `scoreSet`、`loadSet` 等可导入的函数。

## 接入新方法（第 2 步用）

写一个模块，默认导出 `(samples, sampleRate, { stepMs, frames }) => 每帧一个结果`。`samples` 是 -1..1 的 Float32Array；每帧的结果可以是类名（`OPEN` `SPREAD` `ROUND` `CLOSED`），也可以是 `{ OPEN, SPREAD, ROUND, CLOSED }` 的权重对象（取最大）。然后 `score.mjs --predictor 你的.mjs`。每帧 20 毫秒，帧 f 对应 `(f+0.5)*20` 毫秒这一刻。

## 口型怎么对

SAPI 有 22 个标准口型（viseme），要压成模型能做出的 4 类。"跳过"的帧不进任何得分，因为这些音的嘴形跟着前后的元音走，或者本身就说不清。

| 号 | 音 | 类 | 理由 |
|---|---|---|---|
| 0 | 静音 | CLOSED | 停顿、句首句尾 |
| 1 | ae ax ah | OPEN | 嘴张开 |
| 2 | aa | OPEN | あ |
| 3 | ao | ROUND | 圆唇的 o |
| 4 | ey eh uh | SPREAD | え 一类，半开咧 |
| 5 | er | 跳过 | 卷舌，嘴形不定 |
| 6 | y iy ih ix | SPREAD | い，咧 |
| 7 | w uw | ROUND | う，嘟圆 |
| 8 | ow | ROUND | お，圆 |
| 9 aw、10 oy、11 ay | 双元音 | 跳过 | 一个音里嘴从一个形滑到另一个形，不是单一的类 |
| 12 | h | 跳过 | 嘴形取决于后面的元音 |
| 13 | r | 跳过 | 英语有点圆唇，中文是卷舌，不统一 |
| 14 | l | 跳过 | 舌尖音，嘴形跟元音 |
| 15 | s z | 跳过 | 牙齿几乎合着，嘴形跟元音 |
| 16 | sh ch jh zh | 跳过 | 有点嘟，但程度因人而异 |
| 17 | th dh | 跳过 | 舌尖音 |
| 18 | f v | CLOSED | 上牙咬下唇，开口很小。模型没有这个形，拿"最小的口"算闭；这是个取舍，可以改成跳过 |
| 19 | d t n | 跳过 | 舌尖音，嘴形跟元音 |
| 20 | k g ng | 跳过 | 舌根音，嘴形跟元音 |
| 21 | p b m | CLOSED | 双唇闭合，最确定的闭嘴音 |

"元音帧"：口型号 1、2、3、4、6、7、8 的帧。

## 指标

- **四类一致**：非跳过的帧里，预测类等于真值类的比例。
- **元音帧一致**：只看元音帧。
- **开合一致**：只看"闭 / 没闭"对不对（只按响度开合的嘴最多能对到这个）。
- **多数类**：永远说真值里最常见的那一类，当作瞎猜的水平。
- **时间**：真值里每次变成某一类的时刻，找预测里 ±200 毫秒内最近一次变成同一类的时刻，取差的中位数（负：预测先动）。

## 必须知道的坑

- **SAPI 的事件开始时间在 24 kHz 输出下快了 1.5 倍**（像是把字节数当 16 kHz 算）。事件里的 `Duration` 和 wav 本身是准的。已核对：把开始时间乘以 2/3，和声音能量的对齐度从约 50% 升到约 89%（英文 92%，慧慧 82%），所以 json 里写了 `positionScale`，`loadSet` 会换算回真实时间。
- 慧慧同一个时刻常报两个口型（声母和韵母），取最后一个。
- 真值是"合成语音的标准口型"，不是真人嘴形；它和真人的差别没有量过。
- 没有日语声音，日语没有真值（见 `docs/claude/2026-12-08-i286-lipsync-plan.md` 的「基线」一节）。

## 第 2 步的脚本（认元音，`shared/voice/vowel-reader/`）

分训练（每个声音的 1～14 句）和留出（15～20 句）；旋钮和权重只用训练句，留出句是最后的成绩。

- `formant.mjs`：把读取器当预测器（a→OPEN，i/e→SPREAD，u/o→ROUND，closed→CLOSED），带"最短保持"。
- `formant-eval.mjs`：`--split train|held|all`、`--hold 4`、`--persist`、`--refit`、`--matrix`；另报每秒换几次嘴形。
- `formant-fit.mjs`：在训练句上拟合"平均的人"的特征和线性判别，输出写进 `knobs.ts`。
- `formant-tune.mjs`：在训练句上调旋钮（坐标下降）。
- `formant-robust.mjs`：留出句上看其他采样率、很短的片段、最短保持，和今天的嘴并排。
- `formant-loo.mjs`：留一个声音：用另外两个声音拟合，读第三个（最接近"新声音"）。
- `split.mjs`：切分规则。

## 第 4 步：系统语音（影子，`src/voice/system-shadow/`）

- `word-marks.ps1`：给评测句补上每个词从第几毫秒开始（SAPI `SpeakProgress`，同一个声音、同一段文字、同样的格式，开始时间同样乘 2/3），写到 `words/<id>.json`（子文件夹：`score.mjs` 会读和 wav 并排的每个 .json）。只有 ASCII。
- `system-shadow.mjs`：系统语音到她嘴的整条路当预测器。浏览器只报"开始"和词边界（按 50 毫秒一轮询、声音后 15 毫秒晚到模拟）；影子的声音就是这一句的声音（同一个声音、同一个引擎，现场只差各自从哪儿开始，这正是要对的），帧用主进程同一个 `readShadowFrames` 读，真的 `ShadowAligner` 对时间，真的 `VoiceMouthDrive` 在节拍上显示。选项：影子到得早／晚 600／1800 毫秒、读取器每句新开还是按声音留着、没有词边界、"开始"晚报 100 毫秒。
- `pipeline-eval.mjs` 末尾多一张"system voice"表（要先跑一次 `word-marks.ps1`）。`beatClosedTrust` 只在 1～14 句上挑。

## 通用校准（用 Fish 的多种声音，I-286；记录在 docs/claude/2026-12-08-i286-general-calibration.md）

目的：读取器要对任何声音、任何语言都能用，所以拟合和打分都按"声音"来，成绩看没见过的声音。校准声音只是样本（男女老少、中英日西韩），用户角色自己的声音只当考题，不进任何拟合。

- `fish-voices.json`：从 Fish 公开声音库挑的 16 个普通原创声音（编号是公开的库编号；不选真人克隆、不选已知角色）。用户角色的声音编号不在仓库里，只在 `.local/lipsync-eval-fish/work/exam-voices.json`。
- `fish-material.mjs`、`fish-plan.mjs`：要让 Fish 念什么（中英是 `sentences.json` 的同一批句子；日、西、韩是自己设计的单音节串，元音从文字直接知道）和写出请求清单；这一步不花钱。花钱的批量合成用私人文件夹里的 `fish-tts-batch.ps1`（按字节封顶，已有的跳过），音频放 `.local/lipsync-eval-fish/`。
- `dtw.mjs`、`time-warp.mjs`、`dtw-validate.mjs`：用 DTW（动态时间对齐）把 SAPI 同一句的口型时间线搬到 Fish 音频上。`dtw-validate.mjs` 先在两个 SAPI 声音之间搬一次（两边都有真值），量搬得准不准，还有"目标再被拉一道已知的变速"的更狠一档。
- `build-fish-set.mjs`：给每段 Fish 音频写同名 json（和 SAPI 集同一格式）。英文用 David 和 Zira 各搬一遍，两边口型一致的帧才算有标签；音频静音处记静音，响的地方标静音就跳过；对齐代价离群的句子丢掉。日、西、韩按能量切段，段数对不上的整句丢掉。
- `viseme-policy.mjs`：SAPI 的口型 1（ae、ah、ax）怎么算。`legacy` 是原来的（全算大张）；`strict` 是 ax 不计分，ae、ah 算大张（按张口高度：都是低元音），中文那个没有音素标注的口型 1 也不计分。两种口径的数都报。
- `general-eval.mjs`：按声音打分：元音帧、张/闭、p/b/m 和 f/v 的闭合命中、"元音帧被误判成闭"。
- `general-fit.mjs`、`closure-fit.mjs`：在多个声音上拟合（每个声音权重相同）：先验和元音判别、闭嘴辅音的小模型。
- `general-lovo.mjs`：头条检验。`--mode lovo`（留一个声音不训练）、`baseline`（现在的权重）、`held`（所有声音的 1～14 句拟合，15～20 句打分）、`exam`（全部拟合后考用户角色的声音）；`--policy legacy|strict`，`--knobs` 给读取器旋钮，`--closure p0,span` 打开闭嘴辅音模型。
- `zh-consistency.mjs`：中文标签只有一个 SAPI 来源，没法像英文那样交叉。同一句话在每个中文声音里都有，A 的标签也搬到 B 上，和直接搬不一致的帧标成不确定，写到新目录（`--from`、`--to`），再用 `general-lovo.mjs --fishDir` 打分。
- `write-knobs.mjs`：把 `--mode exam --print-fit` 打印的第一行 json 写进 `shared/voice/vowel-reader/knobs.ts`（只改拟合出来的值，注释不动）。`general-lovo.mjs` 还有 `--old`（尺度和按响度合上都关，等于旧办法）、`--mode baseline|heldold|examold`（现在的权重的对照）。注意：`--old` 只是把 scaleNorm/level/closure 关掉，**分类器和先验还是现在这套**；要看真正的旧权重，给 `--oldKnobs <json>`（例如私人文件夹里的 `.local/lipsync-eval-fish/work/old-knobs.json`），且只有在 `--mode baseline|heldold|examold` 这类不重新拟合的模式里才有效（`lovo` 每一折都会重新拟合特征和分类器）。
