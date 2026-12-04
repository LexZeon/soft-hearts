# 软层（src/stage/deform/，I-238 + I-256，默认全关）

在姿势、手势、表情之后的一层：**只改画出来的形状**（顶点着色器里）。不写骨头、不写表情形状权重、不发事件、不存东西、不改模型字节。MMD 和 VRM（MToon 描边一起）都装。方案：docs/claude/2026-11-30-i256-i238-soft-layer-plan.md；记录：docs/claude/2026-12-01-deform-base.md。

| 文件 | 做什么 |
| --- | --- |
| `material-hook.ts` | 一个材质的编译钩子和缓存键只有一个主人：排好次序的几段（果冻、软层）。都不在时放回原样；只有果冻时和以前逐字节一样 |
| `deform-shader.ts` | 软层那一段。次序固定：蒙皮 → 记下 `shDeformBase` → 果冻（原文）→ 自己动的工具（合起来守一个小上限）→ 手按着的工具 → 总上限 → 投影。红晕、眼泪读 `shDeformBase`，跟着皮肤走 |
| `tool.ts` | 工具的样子、每帧给它的只读输入 |
| `soft-layer.ts` | `SoftLayer`：登记工具、生命周期（attach → update → hide / dispose）、淡入淡出、硬切清零、装上和拿掉 |
| `space.ts` | 静止时的模型空间 → 世界（跟着头骨）；VRM 各网格自己的空间由两组位置拟合出来 |
| `owned.ts` | 每个顶点归物理管多少（不管物理开没开） |
| `find.ts`、`models.ts` | 这个角色画的是哪个模型（VRM 由 StandardBody 登记）、找它的部位；`PartHints` 是给以后「请 Claude 帮我找 / 用户点一下」留的入口 |
| `parts/` | 自动找部位（另有 README） |
| `grab/` | 工具「抓」：`grab-spring.ts`（弹簧，纯计算）、`field.ts`（周围的网格跟多少：到边缘值、坡度、曲率都是 0；按在眼下时中心移到最近的软处，纯计算）、`no-fold.ts`（皮肤不折过来，纯计算）、`pinch-tool.ts`（捏脸） |
| `puff/` | 工具「鼓」：`puff-drive.ts`（谁带动它：鼓腮动作、撅嘴、嚼、说话让开，撅嘴那份说话时留 `poutStay`，纯计算；2026-12-01 起撅嘴的鼓在每个模型上都由软层带，Gene 自己的 cheekPuff 只管嘴）、`puff-field.ts`（每个脸颊顶点往外鼓的方向和份额，五次平滑到 0，纯计算；2026-12-01 起鼓得更偏向脸的外侧、顶更平，最高处至少到嘴角，正面看脸颊轮廓变 4～5 像素）、`puff-action.ts`（哪个动作它跟、什么时候算「近似能做」，纯计算）、`puff-tool.ts`（工具本身，左右各一个数，精确弹簧；模型自己有 cheekPuff 形状时，鼓腮动作由它自己演，不叠） |
| `spot/` | 工具「抓」的另一半，拉身体和衣服：`skin-pick.ts`（指针下画的是哪个三角形，之后它被骨头带到哪）、`place.ts`（哪些点能动、这一块怎么往外变小到 0）、`spot-tool.ts`（跟手、凹一下、弹回） |

| `box/` | 工具「盒」：头盒和上身盒（头和身体的肉感）。`box-field.ts`（每个点属于哪个盒多少：整张脸一体、头边缘、上身、胸前；髋部以下严格 0，纯计算）、`box-drive.ts`（慢半拍的弹簧、呼吸、心情、笑、强调、被摸、落地，纯计算）、`box-tool.ts`（工具本身：读头骨和胸骨怎么转，送 6 个向量给着色器）、`pinned.ts`（没有蒙皮、直接挂在骨头上的头饰跟着走：只在画它的那一刻挪，画完放回）、`trial-turn.ts`（「试一下」时交给身体去转的头，缓动） |

设置和旋钮：`shared/stage/deform-settings.ts`（全应用一份：总开关、整体软硬、每样工具的开关和幅度；主机存在 `deform-settings.json`，随物理设置广播）、`shared/stage/deform-tuning.ts`（每个模型的专家旋钮，调参台存；叠在设置之上）。`resolveDeform(设置, 旋钮)` 得到这一层真正用的数。

接线：`src/unbound/figure-soft.ts`（小窗、全屏同一个）；MMD 在 `figure.frame` 的最终姿势之后算，VRM 在 `StandardBody.present` 之后算；调参台 `../physics-lab/soft-lab.ts`。捏脸的输入是 `figure.setPinch`（触碰输入原样的反馈，只读）。鼓的输入是 `figure.setPuff`（脸给的：撅嘴表情的强度、嚼、说话时嘴让不让）和 `figure.setPuffAction`（鼓腮动作、撅嘴动作的虚拟形状，来自 `src/stage/face-exclusive.ts` 的 `virtual()`），都只读；记录 docs/claude/2026-12-01-deform-puff.md。拉身体的输入是 `figure.softPress / softHand / softLetGo`：小窗由 `src/mood/` 的拉她输入经舞台（`window-pull.ts`，和拉她同一道门）叫，全屏由 `src/unbound/pull-input.ts` 叫；按下那一刻就接，手每挪一个像素都跟，只管样子，拉她的判定、上报、身体全不看它。记录：docs/claude/2026-12-01-deform-spot.md。盒的输入是 `figure.frame` 自己的呼吸和小跳高度（`soft.frame(delta, breath, hopM)`），加 `figure.setSoftFace`（脸给的：难过、惊讶、开心、笑、说话的强调、被摸，都是连续的数，只读；小窗 `window-body.ts`、全屏 `her/out-page.ts` 各一行）；盒开着时 `FigureSoft` 让果冻第 2 层的头和脖子让位（`StageJelly.yieldBox`）。记录：docs/claude/2026-12-01-deform-box.md。捏脸的力度（记录 docs/claude/2026-12-01-pinch-strength.md）：`PinchTool.strength()` 是这一捏里手从按下点拉出去的最远距离按尺子算的 0～1（`dragStrength`：0.04 头宽以内 0，到 0.5 头宽线性到 1；新的一捏清零，她自己试一下不算，不受手感档和幅度影响）；`SoftLayer.pinchStrength()` 在软层或捏脸关着时给 `null`；`figure.pinchStrength()` 经 `stage.getPinchStrength()`（小窗）和 `HerOutTouch` 的端口（全屏）交给触碰输入：按住期间每约 250 毫秒看一眼，跨过台阶（0.4、0.7）各报一次让她重挑脸，松手那一刻再跟着 `cheek` 报告带一个封闭的数；主机再核、只进已有的打分。「整体手感」一档管捏脸和拉身体：弹簧同一份，换一档各带自己的幅度（`FEELS`、`SPOT_AMOUNTS`）。 软的那一段不算「用力拉」（记录 docs/claude/2026-12-01-soft-pull-strength.md）：`SpotTool.span(grip, view)` 给这一次按下软的上限在屏幕上的像素数，经 `figure.softSpanPx()` / 舞台的 `softSpan()` 交给拉她的会话（`PullSession.setSoftSpan`），会话的力度只算超过它的那部分，「拉住很久」从越过它起数；没抓到软的是 `null`，一切和以前一样。

## 规矩

- 盒开着时一直装着（她一直在呼吸）；其余：没在动时什么都不装（她和没有这层时逐像素一样）；动起来才给用得到的网格加顶点属性、给画得到的材质加一段；回稳后全拿掉。
- 只改 uniform 的值，不换对象、不改着色器文本、不改缓存键（键里只有工具的名字）。一个模型一辈子一份 uniform。
- 不瞬移：开关 0.3 秒淡入淡出；守卫硬重置、太快的一步、藏起来、换模型：清零、不给冲量；比 0.25 秒长的一步只清零不放手。
- 归物理管的点（`owned`）不给自己的动作。
- 一次碰只归一样：`hasCheeks`（捏脸在动）时果冻的脸颊不踢、不晃（`StageJelly.yieldCheeks`）；`SoftLayer.press` 接手的按下，拉她不再叫碰了才软；没接手的（归物理、脸、脚、没按到）照旧。
- 先软后动：`spot/` 每帧读那一点**现在被骨头带到哪**，手和它之间剩多少就补多少（补到上限），所以骨头走了的自动扣掉，手和面一直连着；到上限，剩下的全是骨头的事。
- 上限三档：'always'（自己动的：盒；以后的眼、晃）合起来 3% 头宽；'acted'（她有意演的一小会儿：鼓，表情和短动作）合起来 6% 头宽（3% 时鼓看不出）；'held'（手按着的：捏脸、拉身体）用自己的上限；所有工具加果冻再过一次总上限（31% 以内照画，最多 36% 头宽）。
- 手感三种（`shared/stage/deform-settings.ts`）：写实（默认）、软糯、卡通（拉身体用同一种手感的弹簧，幅度自己的）。深度：捏出来的脸皮退后一点点（`depth: 'behind'`），少从头发里穿出来；按进去的衣服算在原来的深度（`depth: 'before'`），底下的身体不穿出来。
- 髋部以下必须是 0（脚踩地不滑）：自己动的工具用 `parts` 的 torso 权重，它在髋部以下严格为 0。拉身体（手按着的）可以动腿和衣摆，脚那一块（脚踝以下、挂在小腿骨上的鞋）严格为 0（`spot/place.ts` 的 `footness`）。
- 脸皮的副本（红晕、眼泪换上的材质）每帧补装；新的画法换了材质也会自动补上。没有和脸皮在同一位置同一权重的贴层不会跟着动。

## 加一样工具

1. `shared/stage/deform-tuning.ts` 的 `DEFORM_TOOLS` 加名字，加 `DeformKnobs`、`DeformTuning` 的字段和 `DEFORM_BOUNDS`；`deform-settings.ts` 加设置字段和 `resolveDeform`；`shared/stage/deform-tool-copy.ts` 加中英文名字和一句说明（设置页面读它，缺一样类型就报错）。
2. 新文件夹 `src/stage/deform/<名字>/`，实现 `DeformTool`：
   - `tier`：'always'、'acted' 或 'held'；
   - `declare` / `body`：自己的 uniform（名字以 `shDeform<名字>` 开头）和一段 GLSL，只往 `vec3 shDeformMove`（世界里的位移）上加；顶点属性由这一层声明；
   - `attribute`：每个顶点的权重（一个属性，1～4 个分量；改了内容就 `version++`）；`reach`：可能动到哪些点；
   - `local`：能动到大半个身体的工具写 true，只给它现在动到的材质装补丁（按 `attribute` 里的值算）；`depth`：画在哪个深度；`takePress(press)`：接不接这一下按（接了别的层就不再答）；
   - `update(frame)`：读 `head`（头现在在哪，怎么转的也从它算）、`view`、`pinch`、`breath`（身体那个呼吸振荡器的值）、`pull`（按在她身上的手：哪一次、画布上哪里）、`puff`、`box`、`gain`，改 uniform 的值，返回还在不在动；`cut(drop)`：清零；`tryOut(side)`：她自己演一遍（没有手、不发事件）；要她真的转头的，`trialTurn()` 给一个角度，由身体去加（这一层不写骨头）。
   - 弹簧用精确解（`springTo`），不用固定步长积分，30/60/144 帧一样。
3. 写一个 `DeformToolKind`（`missing`：缺哪个部位，封闭词 `DEFORM_REASONS`），在 `soft-layer.ts` 的 `TOOLS` 加一行（次序就是相加的次序）。
4. `headSpin` 没人给（null，盒自己从 `head.toWorld` 算）；新的读数在 `figure-soft.ts` 的 `frameLayer` 接上。
5. 测试：不超上限、停下回零、帧率无关、硬切清零、关掉其余不变；变异写 `scripts/dev/mutations/stage.json`（`DF-`，拉身体 `DG-`，鼓 `DU-`，盒 `DB-`）。
6. 设置页「软软的」（`src/settings/soft-layer-page.ts`，记录 `docs/claude/2026-12-01-deform-page.md`）读 `SoftLayer.state().status` 和 `tryOut`（经 `soft-report.ts`），每样工具一行从 `DEFORM_TOOLS` 生成。新工具要补：`shared/stage/deform-page.ts` 的 `SOFT_TOOL_TEXT`（中文）、`soft-layer-page.ts` 的英文、`shared/safety/agent-channel-catalog.json` 里的 `soft_<名字>`、`soft_<名字>_amount`（有回弹再加 `_rebound`，看得见呼吸的再加 `_breath`）和 `agent-channel.ts` 的 id、`shared/settings/capabilities-soft.ts` 的控件登记；少一样，`tests/deform-page.test.ts` 或覆盖扫描就失败。设置字段要让 `DeformSettings.tools[名字]` 有 `enabled` 和 `amount`（页面按这个读）。

看一看：`node scripts/dev/soft-layer-look.mjs`（先构建），图和数字在 `.local/deform-shots/`；拉身体 `node scripts/dev/deform-spot-look.mjs`，在 `.local/deform-spot/`；盒 `node scripts/dev/deform-box-look.mjs`（同一帧重画一遍，关和开逐像素对齐，`scripts/lib/gl-replay.mjs`），在 `.local/deform-box/`。
