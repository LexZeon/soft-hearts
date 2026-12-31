# 没带物理的 MMD 模型，头发和衣服也会动（舞台部分 · I-318）

用户上传的 MMD 模型一块动态刚体都没有时，头发、裙摆、斗篷、尾巴、长带子由这里猜出来，用 VRM 那套弹簧（`../vrm-spring/`）摆。带物理的 MMD 和 VRM 都不经过这里。记录、数字和取舍：`docs/claude/2026-12-29-springs-for-mmd.md`。

| 文件 | 做什么 |
|---|---|
| `names.ts` | 一个骨头名（日、中、英）说它是什么：会摆的五种、硬的（发饰、耳朵、帽子……，其下也不动）、身体（自己不动，挂在上面的斗篷可以）、什么也没说 |
| `find-chains.ts` | 四样都对得上才算一串：名字（或整块材质名）、长在哪、形状、归属。纯读，不改 |
| `read-mesh.ts` | `bringsNoPhysics`（有一块动态刚体就完全不碰）；读每根骨带着哪些顶点；给身体胶囊量粗细用的分块 |
| `feel.ts` | 每一种摆得多快、多久停、折多少就拉住；换成解算器的数 |
| `mmd-springs.ts` | `MmdSprings`：对外和 `LocalModelPhysics` 同形（restore / frame / configure / setVisible / dispose），由 `UnboundFigure` 在同一个位置跑；舞台经 `guessSprings(mesh)` 要它；睡着时垂头发的一层用 `MmdSprings.hairOf(mesh)`（见最后一节） |
| `index.ts` | 给别处用的门：`guessSprings`、`guessedBones`（经 `src/stage/index.ts`、`model-physics.ts` 出去） |
| `guessed.ts` | 开关（实验功能 `mmd-springs`，出厂关）；现在哪些骨归它摆（软软的「晃」据此让开）；体检卡那句话 |

守的规矩：

- 认不准就不动。要多认一种名字，先在 `tests/mmd-springs.test.ts` 的名字表里加一行，再确认硬的、身体的那几行没被带偏。
- 别的层写在这些骨头上的，是弹簧停下来的地方，不会累加；`restore` 只拿掉弹簧自己的。
- 骨头长度、位置、缩放、原模型字节都不动；读模型时临时摆成绑定姿势，读完逐位还原。
- 调手感先看数：`scripts/dev/mmd-spring/numbers.ts`（和文件自带的物理并排）；看样子：同目录 `make.mjs`。

去睡的时候：

- `hangsItself(mesh)` 是弹簧带着的骨头（头发物理关着也算），睡姿那边垂头发的一层（`../sleep-hair.ts`）和收起背着的东西（`../sleep-carried.ts`）都绕开它们。
- 自带物理的、没开这个功能的模型，`../sleep-hair.ts` 用 `MmdSprings.hairOf(mesh)` 借这里的弹簧：只有头发，只在她躺着时，手感是 `feel.ts` 的 `ASLEEP`。它不登记 `guessedBones` 和 `hangsItself`。
