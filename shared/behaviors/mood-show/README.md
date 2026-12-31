# 心情看得出来

难过、开心、不满、想念、困、无聊、害羞，各有各的样子：头怎么放、肩高还是低、身子往哪边、眼睛看哪、脸上是什么，隔一阵做一个小动作（抬眼看你、颠两下、惊醒、叹气、偷看一眼）。纯函数，不碰 three.js；台上由 `src/unbound/window-mode/window-mood-show.ts` 演，小窗和全屏共用。**默认关**（`MOOD_SHOW_KNOBS.enabled`）：等用户看过前后对照图点头。

| 文件 | 内容 |
|---|---|
| `knobs.ts` | 所有的数：从哪里开始看得出、每种心情的样子和一段段的节奏、让开几成、到位多快、最多低多少转多少 |
| `strengths.ts` | 从她的数到七种强度（0～1，合起来不过 1），和随角色的大小 |
| `show.ts` | 某一刻要什么：每种心情自己的钟，长短每次不一样；待久了收一点 |

**读**：D O E N C A B M，都和她自己的基线比（`shared/mood/reading.ts` 的 `herMoodNow`）；委屈（H）在时整层让给 `../hurt-look/`。不看心情的名字，几种可以同时有。基线时全是 0，和没有它时逐帧一样。
**不写回**：只是她的样子，没有新的事发生在她身上；写回会变成"看着难过，所以更难过"。

**谁优先**：手碰她、演别的表情、说话、走路、你在打字，依次让开（`yields`）；睡着、关掉表情、委屈在时没有。它是"待着的样子"（`frame.lifeHead`），不算有人按着头，待机的小动作和眨眼照旧。

**说话和系统设置**：她说话时让开的部分，等话停了 1.4 秒才回来（`afterWordsS`），句子之间不来回动。系统要求「减少动态效果」时姿态照旧，隔一阵的小动作只剩三成（`lessMotion`，`src/foundation/less-motion.ts` 去问系统，小窗和全屏都算）。

**任何模型**：缺嘴角就撅嘴，缺眉就压眼皮（`../taste-face/` 的 `fitTaste`）；没有眼骨由头说她在看哪；没有肩骨就没有耸肩（`src/unbound/shoulders.ts`，按肩骨自己的长度算角度，手臂原样跟着走）。

看效果：`node scripts/dev/mood-see/still.mjs <文件夹>`（无界面浏览器，一张约 5 秒，调数用）；真的小窗里拍：`scripts/dev/mood-see/booth.ts --show`。开发时在她的窗口里（带诊断开关启动）：`__moodShowTrial.set(true)`。改了数以后：`motion.ts` 量动作，`rough.ts` 在真应用里乱来一遍，`off-same.ts` 比关着时有没有变，`blind.mjs` 加 `score.mjs` 找没看过的人盲看和算分（都在 `scripts/dev/mood-see/`）。
