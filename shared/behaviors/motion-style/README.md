# 她的动法（I-302 第一轮）

一句话：**模型决定她"能做多大"，角色自己的数决定她"爱做多大、多快、多常"。** 记录：docs/claude/2026-12-15-i302-motion-style.md，方案在 `handbook/ideas.md` 的 I-302。

| 文件 | 做什么 |
|---|---|
| `knobs.ts` | 对照表（每项倾向在 100 时幅度 size、快慢 speed、多少 often、靠近 approach 各改多少）、范围 0.8～1.2、两个开关：`enabled`（新补的三层，默认关）、`join`（已接的层跟着拖过的差走，默认关：12-19 读到你开发配置里有两个角色存过的倾向和卡上推出的不同，开着会马上改她们今天的动作）。测试和对照页用 `setMotionStyleOn` / `setMotionJoinOn` 临时打开。 |
| `style.ts` | 唯一入口 `motionStyleOf({ derived, stored? })` → `{ values, derived, delta, join, own }`。`join` 从"拖过的值减去卡上推出的值"来；`own` 从倾向本身来，经 `styleOwn(style)` 读（开关关时是中性的）。纯函数。 |
| `card.ts` | 角色卡自己给的数：动作幅度、俏皮劲（`intensity`）和心情底色（`baseline`）。默认卡给 1。和倾向相乘后夹在 `knobs.shown` 里，成为 `style.shown`，只有开关开着时的新层读它（`own` 不变：站姿、入睡、全屏照旧）。 |
| `beats.ts` | 说话拍子疏密用的 `BeatsOften`：倾向（主机给的）和角色卡（心情视图里的）分两路到，合起来给 often；别的角色的卡不用。接线 `src/wiring/motion-style-wiring.ts`。 |
| `join.ts` | 已接的层读卡上数的那一步：`joinedMoodView(view, join)` 把心情视图里的表情强度、姿态强度、聊天手势的力度（上限照旧 0.7）、待机小动作的幅度和快慢（范围照旧）乘上 `join`；中性时原样交回同一个对象。只给窗口用。 |
| `index.ts` | 这个文件夹自己的页。别的部分（小窗、Unbound 的窗口引擎）经 `shared/stage` 拿；聊天手势的上限从 `shared/actions` 的页拿。不引 `shared/mood`：它的页会引回 `shared/stage`，启动时成环（12-15 试过，主机侧测试初始化失败）；所以六项倾向的名字在 `knobs.ts` 里自己留一份（测试检查和 I-037 的一样），卡上推出的倾向由调用的一方算好交进来（`motionStyleOf({ derived })`、`styleForMood(view, dispositions, deriveDispositions)`）。 |

谁读它：

- **已接的层（`MOTION_STYLE_KNOBS.join` 后面，默认关；打开后只跟拖过的那段差走）**：连续表情和程序化小动作（经心情视图的 `intensity.expression`、`posture`）、头部节奏（`headTemper` 的第四个参数：often、quick）、聊天手势（心情视图里 `gesture.strength`）、待机小动作（心情视图里 `idleGesture` 的幅度和快慢）。接线在 `src/unbound/window-mode/window-stage-inputs.ts` 的 `setMood`、`window-liveliness.ts`。
- **新补的三层（`MOTION_STYLE_KNOBS.enabled` 后面，默认关）**：表演层弹簧的频率和幅度、说话起句时头往前送的量（`shared/behaviors/performance/mood.ts` 的 `withCharacter`）；眨眼的平均间隔和长短（`shared/behaviors/blink-rhythm/blink-rhythm.ts` 的 `blinkTempoWithBase`）；边说边演的拍子疏密（`SpeechBeatSchedule.setDensity`：只拉开或收紧间隔，不丢她写的拍子）。
- **待机动作**（12-25，同一个开关）：`src/unbound/motion/idle-character.ts` 把随包待机模型的头、颈、上身、胯、手臂的偏移乘大小、时钟乘快慢（手臂最多 1.15）；大小和快慢由 `window-performance.ts` 的 `idleStyleNow` 给：角色 × 此刻（心情相对平常）。记录：docs/claude/2026-12-25-more-i302.md。
- 倾向从哪来：`src/wiring/motion-style-wiring.ts` 读主机的 `getReactionDispositions` 和 `desk:reactions`（I-037 已经开给桌宠窗口的读），交给舞台 `setMotionStyle`，并把拍子疏密交给 `speechBeats()`。

守的规矩：

- 只读，不写回心情和倾向。
- 倾向 50 = 系数 1；没拖过的角色（或 `join` 关着时任何角色），已接的层拿到的是同一个对象，逐帧一样（`tests/motion-style-frames.test.ts`，60 和 30 帧，Gene、Mumi、One 和一个几乎没有表情的模型）。
- `own` 和 `join` 几项叠在一起在 0.8～1.2 之间；`shown` 在 `knobs.shown` 里（大小、多少 0.65～1.35，快慢 0.8～1.25）；只乘在每个模型自己的量上，不读任何一个模型的数；模型做不到的动作照样不做（测试里没动的表情量一直不动）。
- 全屏 Unbound 还没接（它拿倾向要经 Unbound 主机那几处文件，这一轮别人在改）。

测试：`tests/motion-style.test.ts`（纯）、`tests/motion-style-frames.test.ts`（真帧循环）。变异：`scripts/dev/mutations/stage.json` 里 `I302-*`。数字和对照页：`scripts/dev/motion-style/measure.ts`、`capture.mjs`（输出 `.local/motion-style/`）。
