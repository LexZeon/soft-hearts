# 标准身体：让 Unbound 的引擎不挑模型（I-152 原样载入 第 2 步）

记录：docs/claude/2026-11-19-vrm-motion-step2.md。方案：docs/claude/2026-11-19-native-models-plan.md「新的动作系统」。

## 一句话

Unbound 的引擎（`figure.ts` 和它下面的一切：动作层、腿 IK、步态、弹簧、视线、嘴、待机）照旧驱动一副"MMD 样子"的骨架。对 MMD 模型，这副骨架就是模型自己的；对 VRM，我们现造一副**标准骨架**（Gene 的骨骼名、Gene 的层级，关节放在 VRM 自己的关节位置），引擎驱动它，每帧最后再按对应表把姿势和表情写到 VRM 自己的骨头和表情上。模型文件一个字节都不改。

## 文件

| 文件 | 做什么 |
|---|---|
| `standard-skeleton.ts` | 从"已载入的模型"（`LoadedModel` 的 `bone(slot)`、`finger(slot)`）造标准骨架：每根骨头的名字、父骨、静止位置、它驱动模型的哪根骨头；腿 IK 和眼睛付与照 Gene；表情位用 Gene 的名字（あ、まばたき、笑い…）。T 字的手臂整条绕肩关节转到 Gene 的角度（34°）再放进去 |
| `body-transfer.ts` | 每帧的对应表（I-164：表情位之外，脸的动作用的命名形状 cheekPuff、tongueOut… 也在标准脸上；眼骨的转角取 rangeMap 和眼皮余地里较小的）：骨头按世界里的方向写（`W = P · K · R`，模型骨头自己的静止朝向不影响结果），hips 的位置跟着标准的下半身；眼睛按 VRM 的 lookAt（转眼骨或 lookUp/Down/Left/Right 表情，都按它自己的 rangeMap）；表情按比例（权重 × 表情自己的绑定权重，不放大） |
| `twist-share.ts` | 2026-12-09 叉腰第八轮（记录）：VRM 没有手捩骨，标准骨架手捩上的转动（动作里的手捩、叉腰时手绕前臂的转动）原来全落在 VRM 的手上，手腕的皮被拧细，第四个模型叉腰时手的皮从贴身的袖口里透出来。现在 VRM 的小臂分走一半（`TWIST_SHARE.wrist`，人形重定向给没有扭转骨的小臂的默认分法），手自己在世界里的朝向不变；转动按近路读（±180° 以内）。`body-transfer.ts` 在小臂下面正好是标准手捩、而模型没有它时用。测试 `tests/vrm-forearm-twist.test.ts`，变异 `vrm-forearm-twist-*`。腕捩（上臂的扭转）还没分，照旧落在小臂上 |
| `standard-retarget.ts` | 动作库的 VMD 经动作换算到标准骨架（手臂按方向对齐、手和手指按静止框架、位移按腿长缩放；表情位对表情位、比例 1）；手碰手的动作照样做接触校正 |
| `standard-body.ts` | 上面三样合在一起：`StandardBody.of(loaded)`；`mesh` 交给 `UnboundFigure`；`transform` 给 `loadClip`；每帧 `present(physicsDelta)`；`measureShown()` 量放下手臂后的包围盒。I-152 第 3 步（2026-11-21，记录）：`springs` 是 VRM 自己的弹簧骨骼（`src/stage/vrm-spring/`），`present` 换完姿势后算它；`configurePhysics`、`hidePhysics` 收开关和"藏起来"；`StandardBody.ofMesh(mesh)` 让全屏凭她的网格找到它 |
| `standard-capsules.ts` | I-164 摸她、拉她（记录）：她的身体胶囊。标准骨架的网格没有顶点，量它什么都没有；改在 VRM 自己的所有网格上量（每个顶点归权重最大的 VRM 骨头，在那根骨头自己的空间里拟合），每帧按 VRM 自己摆好的骨头放，每个胶囊记着驱动它那根骨头的标准骨（没有就往上找最近的被驱动的祖先），所以部位名、拉她的骨架都照 MMD 模型那样用。`StandardBody` 造好时登记（`setBodyCapsuleSource`），谁量她的胶囊（`measureBodyCapsules`）都拿到这些 |
| `standard-contact.ts` | 摸头的落点：桌宠的头部接触探针，用 VRM 自己的头和眼睛，在它每个网格上量，取最高的（头发网格） |
| `eye-turn-gain.ts` | 眼骨转多少（11-20，记录）：从模型自己的眨眼量出上眼皮的边、从眼骨自己的顶点量出眼珠，看向一处时眼骨只转到"上眼皮盖住的眼珠不比 Gene 在软上限时多"；Gene 和余地一样多的模型照旧（1），眼珠填满眼眶的（VRoid 转来的）转得少。**2026-12-15 起**（记录）`figure.ts` 不再在最后一步乘它，而是交给眼头协调当"眼睛够得着的比例"（`src/stage/eye-head.ts` 的 `eyeReach`：眼睛的上限、只用眼睛看的范围按它缩小，头多接一点），眼骨按协调给的照转；开关 `EYE_REACH`（`../eyes-against.ts`，默认开）。VRM 自己的视线范围表让眼睛转得比视线少时，协调器另读每只眼按表能托住多远（`../eye-reach.ts`，2026-12-17），头接过剩下的。VRM 的在 `vrm-eye-room.ts` 量（I-164），由 `body-transfer.ts` 用 |
| `eye-slots.ts` | 哪只眼是哪只（Codex T-1265，同一份记录）：figure 按左右两个位置记眼睛（`left`、`right`，可以是空的），只有右眼的模型不再把右眼报成左眼。只有一只眼的模型量眼线（凑镜头站在哪、前倾多少）时，用它在头上的镜像当另一只（`mirroredAcrossHead`，只用于量），`BodySense.oneEye` 说出真有的那只，凑镜头送到镜头前的永远是它；没有眼骨的模型没有眼线，照旧不凑镜头。后续：镜像在世界坐标里也给出（`BodySense.eyeStandIn`），只用来量脸上的点（对准点、嘴、抱抱的耳朵），"在不在画面里"只看真读到的眼（读法在 `motion/eye-line.ts`）；`sense.eyes` 仍只有真读到的眼。DeepSeek c601（`docs/claude/2026-12-19-deepseek-c601-fixes.md`）：左右按眼睛真正长在头骨哪一侧定（`eyePlacement`，每个模型读一次），名字只在正中时作数；两只眼名字写反的也放回她的左右；独眼长在正中时替身放在另一侧 1 mm（`MIDLINE_HALF_SPAN_M`），眼线仍有方向。名字和位置一致的模型读法不变。后续（Codex T-1550）：VRM 没映射的眼睛在标准骨架里留的替身骨不算眼睛（只映射右眼的模型是独眼，凑镜头不会挑到脸上空着的地方）；眼睛"是哪只"（哪根骨按哪只眼转、内外转角表、头接管多少）始终按模型自己的声明，只有头的朝向按位置；独眼离正中不到 3 mm（`CLEAR_SIDE_M`）时名字定左右 |
| `standard-face.ts` | I-164（记录）：VRM 上那几层读的东西：脸的动作用的"脸的视图"（`standardFaceMesh`，每个标准表情的顶点就是 VRM 自己的，脸的动作据此找冲突的表情）、VRM 自己的体检卡（`standardCapabilities`）、睡着的身体找骨头（`standardSleepBones`）、嘴在哪（`standardMouth`，aa 动的地方） |
| `smile-split.ts` | 2026-12-21（记录「用户自己的模型」）：只有一个整脸「开心」预设的 VRM（`LoadedModel.wholeFace('smileEyes')`），载入时在内存里把它拆成「眼睛」和「其余」两个形态目标（加起来正好是原预设，文件和预设本身不动，一次约 20 毫秒，每帧不多花）。标准脸上：笑眼 = 两半，嘴角的笑（にやり）= 其余，最后多一个 `heldLidsBack`（把眼睛那半收回来，`intent-layer.ts` 写）。有自己眼睛形状的模型一个字节都不多。测试 `tests/held-lids-own-models.test.ts`，变异 `HL-11`～`HL-18`；2026-12-22（记录）：是不是整脸的笑看它动没动她说话时动的那张嘴，不看叫什么（「happy_eyes」「smile」也常是整张脸）；嘴角的笑正好是同一个形状才换成「其余」，只是预设里的一块时用它自己的 |
| `vrm-eye-room.ts` | I-164：VRM 的眼骨最多转多少，和 `eye-turn-gain.ts` 同一条规则，在 VRM 自己的眨眼表情和眼骨（或虹膜）上量；`body-transfer.ts` 取它和 rangeMap 里较小的那个（`roomTurn`） |
| `figure-body.ts` | 窗口模式和全屏载入她的身体的唯一入口：MMD 用页面自己的载入，VRM 经 `StandardBody`；在任何东西读她的脸之前先收眨眼（`lid-closing.ts`），交回读数（`lids`）和用的开关（`lidShape`）。第 4 个参数 `loadVrm` 只给测试用（在 node 里直接解析 VRM 字节） |
| `standard-profile.ts` | I-284（记录）：VRM 的模型档案。和 MMD 用同一套规则（`StageModelProfile` → `buildModelProfile`），这里只把"引擎真正带动 VRM 的东西"交给它：骨头是标准骨架的，只有真带动 VRM 自己骨头的（或像センター、腿 IK 那样经下面的骨头带动的）才算，扭转骨、脚尖、VRM 没有的部位改成谁也认不出的名字（`#` 开头），档案里就是"没有"；顶点是 VRM 全部网格在静止姿势下的位置；表情是标准脸的名字、VRM 自己的绑定算出的位移，照样要在对的脸部区域动才算。部位名是标准骨架的，所以不问 haiku（`nameCheck: false`）。测试 `tests/i284-vrm-model-profile.test.ts`，变异 `I284-*` |
| `lid-wash.ts` | 记录：眼线片上画着的淡暖色眼皮褶随眼皮合上淡掉（闭眼不发橙）；按颜色认，睫毛和皮肤不动 |
| `lid-closing.ts` | I-281（记录）：载入时让眨眼满正好合上。第 1 步按模型自己的眼洞边圈读出眼皮在哪合上，按比例收；第 2 步陷得多的（读数低于 0.9）改为在内存里重画闭眼形状（纯算法在 `shared/behaviors/part-mix/lid-reshape.ts`），写回形态键，模型文件不动 |
| `lid-shape-choice.ts` | I-281 第 2 步：角色页体检里「闭眼修整」开关（每个模型一份，存在主机的体检记录里）。载入时和文件一起读；你切换时，载着那个模型的窗口重新载入一次（形状是载入时做的）；读不到或读的是别的模型就按开着。`lidsViewOf` 带上脸的槽位时，只有单眼眨眼（没有共用眨眼槽）的模型会标 `winkOnly`，体检页据此把两颗闭眼试演按钮置灰（窗口的试演要共用槽；以后若能把左右眨眼配成双眼，改这里的判定） |
| `figure-bones.ts` | MMD 模型上找骨头：先按原来的精确名字（Gene、艾琳等一切原来能找到的模型结果完全一样），找不到再按别名表找同一个标准部位（改了骨骼名的 PMX 也有呼吸、视线、脚） |

## 接在哪里

- 窗口模式：`src/unbound/window-mode/window-stage-model.ts` 的 `loadModel` 遇到 `.vrm` 走 `StandardBody`（VRM 用舞台公开页的 `loadVrmForEngine` 载入，手臂不在载入时放下）；`window-body.ts` 每帧最后 `present(physicsDelta)`；物理开关经 `window-physics.ts` 交给它的 `springs`。
- 全屏 Unbound：`src/unbound/main.ts` 经 `figure-body.ts` 同样走 `StandardBody`，每帧 `present(raw)`；物理开关和档位经 `../figure-physics.ts`（`FigurePhysicsSync`：换了人物、或造头发和胸部物理用到的设置变了才重造；只有「软软的」变了就原地交给软层，头发不会因此弹一下，12-04）；她的轮廓（点穿透、点她报部位、最近点）在 `../body-hit.ts`，胶囊经 `measureBodyCapsules` 拿到 `standard-capsules.ts` 的。

## 守的规矩

- **MMD 模型一点不变**：MMD 模型不经过这里的标准骨架；`figure-bones.ts` 先按精确名字找，测试断言 Gene 上没有一次是靠别名表找到的（`tests/unbound-vrm-body.test.ts`）。
- **不瞬移**：引擎本来的弹簧、过渡都在标准骨架上照常起作用；`present()` 只是换算，不加不减。60 / 30 fps 真实帧循环的步长和"意外步长"见测试。
- **动作覆盖表**：`tests/motion-coverage.test.ts` 把动作库每个动作在 Gene、改了骨骼名的 PMX、合成 VRM 上跑一遍，没有静默跳过、没有 NaN、不比 Gene 快；做不到的（模型没有的手指）会说出来。新加动作自动进表。
- 不读写文件、不联网：模型和动作的字节由舞台的资源地址提供。
