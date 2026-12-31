# 表演层（I-290 第一步）

方向（I-289、I-290）：表情是一段戏，不是一张脸；身体也一样。脸和身体共用这一层排拍子。记录：docs/claude/2026-12-14-performance-layer-step1.md。

它是三层动作结构里的"编排"（系统设计「动作系统的结构」），再加上给"人感过滤"调参数。不另起一套弹簧：身体各组仍走 `src/unbound/dynamics.ts` 的 `MOTION_GROUPS`（意图层），这一层只给目标、按心情换它们的频率和阻尼。

| 文件 | 做什么 |
|---|---|
| `knobs.ts` | 所有数字和总开关 `enabled`（默认开；关了逐字节等于加这层之前）。初值出处写在每行注释里。 |
| `envelope.ts` | 一拍在一个通道上的曲线：预备（反方向一小下）、起、冲过头一点再落回、停、收、落定；笑的尾巴。处处一阶连续。 |
| `scene.ts` | 一段戏 = 几拍；各通道按先后链错开（眼、头、胸、胯，手晚一点）；带种子的变化。 |
| `expression.ts` | 一个表情的计划：脸的曲线（笑类嘴先、眼后；其他眉眼先、嘴后）和带出的一点头和上身。 |
| `face-lag.ts` | 按帧来的脸（回复里的拍子）用延迟线排先后，笑落下时留尾巴。 |
| `body.ts` | 跟随链（胸晚半拍接过头的一部分转动）、重心在两脚之间换、句子的节奏；有别的主人时让开。 |
| `reaction-study.ts` | **回看时松笑眼（Codex T-956、T-964，默认关：`PERFORMANCE_KNOBS.reaction.enabled`）**：她自己的暖笑、轻笑、满足那一拍里，指针先偏向一侧再回来，她先松开一部分笑眼（嘴还笑着），头的歪和胸稍后才收；视线、持手、换人、第二拍接管的那一帧立刻让回。只给原弹簧的目标加小偏移，不碰眨眼、口型、视线、手。接入在 `src/unbound/window-mode/reaction-study.ts`（小窗）。12-14 晚（Codex T-982）页面隐藏后还没有新指针读数时，反应收到的横坐标是 null：只推进时间，不当作用户回到了中间。另有试验旋钮 `quietContentRoll`（Codex T-983，默认关，要先开 `enabled`）：满足拍的歪头乘 `quietContentRollScale`（0.6）；测试用 `setQuietContentRollEnabled`。 |
| `mood.ts` | 心情调动力学：激素表 → 频率、阻尼、幅度、迟早。I-302 第一轮：`withCharacter` 把角色的动法叠在心情上（底子 × 此刻：弹簧频率 × 快慢、幅度 × 大小、起句时头往前送 × 靠近），在 `MOTION_STYLE_KNOBS.enabled` 后面，默认关（`shared/behaviors/motion-style/`）。 |
| `speech.ts` | 嘴归说话：知道声音什么时候开始时，表情里张开的嘴在开口前刚好收完；说好的时刻到了还没听见，最多再让 `lateS`；两段声音之间的空隙短于 `joinS` 算一段说话，嘴一直让着。提示按每段声音（key）记，和脸的说话层用同一个检查（`shared/voice/speech-face-cue.ts`），`stop` 带 key 只结束那一段，`hold` 之后的开口时刻作废。 |

接入（只在桌宠窗口）：`src/unbound/window-mode/window-performance.ts`（身体，经 `window-liveliness.ts` 在交给身体前最后叠上）、`window-expression.ts` + `window-expression-scene.ts`（表情）、`window-beats.ts`（回复里的拍子的脸）、`window-face.ts`（嘴和说话）、`window-body.ts`（`tune`、style-filter 下限）、`src/unbound/intent-layer.ts`（`PoseTargets.tune` 换平时节奏的弹簧）。全屏 Unbound 还没接。

让位的主人（它们在时这一层在 `yieldS` 秒内淡出，不定住）：拉她、游戏、给东西、伸手、牵手、睡着、摸头和捏脸、手选的头部动作（选的姿势或手势带头部动作才算，默认站姿不算：`window-face-rig.ts` 的 `headHeld`，和头的节奏同一条）、调镜头、跳舞、倾听停下动作（她回答你的时候除外：分级倾听那时只握着手和前倾，这一层的句子节奏、开口时胸口一抬照常，只是不另起重心转移）、她自己的待机暂停、待机定格。表情带出的那点头和上身也按同一个权重让开、回来（`WindowPerformance.weight` → `WindowExpressions.setYield`，DeepSeek C-578）。

换模型（窗口里换了一个身体）时这一层从头开始（`BodyPerformance.reset` 等于新建一个）；换角色只换她自己的随机变化（`reseed`，不跳）。这一层在动（重心转移到落定、让开或回来的过程中、句子的起伏）时，舞台不降帧（`WindowLiveliness.moving`）。

测试：`tests/performance-layer.test.ts`（纯）、`tests/performance-layer-frames.test.ts`（Gene 真帧循环 60/30 fps，关着时四段情景都对 `tests/fixtures/performance-off-golden.json` 逐帧比；`scripts/dev/perf-step1/write-off-golden.ts --check` 有任何不同就以 1 退出）、`tests/performance-layer-c578.test.ts`（DeepSeek C-578 的各项）。变异：`scripts/dev/mutations/unbound.json` 里 `perf-*`、`C578-*`。
