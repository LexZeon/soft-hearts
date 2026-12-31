# 软层（src/stage/deform/，I-238 + I-256，默认全关）

在姿势、手势、表情之后的一层：**只改画出来的形状**（顶点着色器里）。不写骨头、不写表情形状权重、不发事件、不存东西、不改模型字节。MMD 和 VRM（MToon 描边一起）都装。方案：docs/claude/2026-11-30-i256-i238-soft-layer-plan.md；记录：docs/claude/2026-12-01-deform-base.md。

| 文件 | 做什么 |
| --- | --- |
| `material-hook.ts` | 一个材质的编译钩子和缓存键只有一个主人：排好次序的几段（捏头发的拉动 `../hair-pull-shader.ts`、果冻、软层）。都不在时放回原样；只有果冻时和以前逐字节一样 |
| `attribute-room.ts` | 显卡给一次绘制的顶点属性只有十几格，超了整块不画。每一层装上去之前在这里问一声，按显卡自己报的格数算，装不下就不装。**新加一层、或给一层多加顶点属性时，都要经过 `fitted`**，再跑 `scripts/dev/whole-model-check.ts` |
| `draw-whole.ts` | 兜底：显卡还是不收时，退掉我们加的层，同一帧照模型原样重画，记一行 `[draw]`。每个画她的渲染器都经 `wholeRenderer` |
| `layer-uniforms.ts` | three 自带的材质每次编译都新做一份数，回到用过的着色器时可能没有我们的。每层在自己的 `key` 里用 `giveUniforms` 把数补上（新加一层也要） |
| `deform-shader.ts` | 软层那一段。次序固定：蒙皮 → 记下 `shDeformBase` → 果冻（原文）→ 自己动的工具（合起来守一个小上限）→ 手按着的工具 → 总上限 → 投影。红晕、眼泪读 `shDeformBase`，跟着皮肤走 |
| `tool.ts` | 工具的样子、每帧给它的只读输入 |
| `soft-layer.ts` | `SoftLayer`：登记工具、生命周期（attach → update → hide / dispose）、淡入淡出、硬切清零、装上和拿掉；头读不出来的那几帧（矩阵不是有限数或被压扁）整层收起，读得出了从零开始 |
| `space.ts` | 静止时的模型空间 → 世界（跟着头骨）；VRM 各网格自己的空间由两组位置拟合出来 |
| `owned.ts` | 每个顶点归物理管多少（不管物理开没开） |
| `drawn.ts` | 一个网格的哪几个材质画到了某些点（描边是第二个材质）；软层和果冻都用 |
| `find.ts`、`models.ts` | 这个角色画的是哪个模型（VRM 由 StandardBody 登记）、找它的部位；`PartHints` 是给以后「请 Claude 帮我找」留的入口；用户点一下指部位走 `../part-picks.ts`（I-268：骨头名字带前缀或认不出时给它一个标准名，不改模型） |
| `parts/` | 自动找部位（另有 README） |
| `grab/` | 工具「抓」：`grab-spring.ts`（弹簧，纯计算）、`field.ts`（周围的网格跟多少：到边缘值、坡度、曲率都是 0；按在眼下时中心移到最近的软处，纯计算）、`no-fold.ts`（皮肤不折过来，纯计算）、`pinch-tool.ts`（捏脸；`poke`：点一下脸颊，软一下再弹回，约头宽的几个百分点，2026-12-22） |
| `puff/` | 工具「鼓」：`puff-drive.ts`（谁带动它：鼓腮动作、撅嘴、嚼、说话让开，撅嘴那份说话时留 `poutStay`，纯计算；2026-12-01 起撅嘴的鼓在每个模型上都由软层带，Gene 自己的 cheekPuff 只管嘴）、`puff-field.ts`（每个脸颊顶点往外鼓的方向和份额，五次平滑到 0，纯计算；2026-12-01 起鼓得更偏向脸的外侧、顶更平，最高处至少到嘴角，正面看脸颊轮廓变 4～5 像素）、`puff-action.ts`（哪个动作它跟、什么时候算「近似能做」，纯计算）、`puff-tool.ts`（工具本身，左右各一个数，精确弹簧；模型自己有 cheekPuff 形状时，鼓腮动作由它自己演，不叠） |
| `spot/` | 工具「抓」的另一半，拉身体和衣服：`skin-pick.ts`（指针下画的是哪个三角形，之后它被骨头带到哪）、`place.ts`（哪些点能动、这一块怎么往外变小到 0）、`spot-tool.ts`（跟手、凹一下、弹回） |

| `box/` | 工具「盒」：头盒和上身盒（头和身体的肉感）。`box-field.ts`（每个点属于哪个盒多少：整张脸一体、头边缘、上身、胸前；髋部以下严格 0，纯计算）、`box-drive.ts`（慢半拍的弹簧、呼吸、心情、笑、强调、被摸、落地，纯计算）、`box-tool.ts`（工具本身：读头骨和胸骨怎么转，送 6 个向量给着色器）、`pinned.ts`（没有蒙皮、直接挂在骨头上的头饰跟着走：只在画它的那一刻挪，画完放回）、`trial-turn.ts`（「试一下」时交给身体去转的头，缓动） |
| `press/` | 工具「贴」（默认关，只在全屏亲亲）：亲亲时她再靠近一点，脸碰到屏幕这一面的部分被一块看不见的玻璃轻轻压平。`press-shape.ts`（玻璃怎么压：把越过玻璃的那段平滑地夹到 [0, 深度]，斜率在 0～1 之间所以不会翻面；沿玻璃往外摊一点；`allowedDepth` 算她最多能再靠近多少，让只压一部分或不压的点（眼睛）不比原来的最前面更靠前，纯计算）、`press-field.ts`（哪些点能压：脸的皮肤，避开眼睛眼皮、耳边、下巴以下和物理管的头发；量玻璃用的采样点，纯计算）、`press-tool.ts`（工具本身：玻璃垂直于镜头方向，每帧量她的脸最前在哪、还能靠近多少，`closer()` 交给导演；「试一下」时给一个上身前倾的角度 `trialLean()`，由身体去加）。导演那一半在 `src/unbound/director/close-press.ts`：亲亲的停点再近 `pressM`（不近于镜头安全线，关掉时逐位和以前一样），按到达的进度给软层看多少；抱抱不压（脸侧 75 度时先碰到的是眼角）。接线 `figure.setSoftPress` / `softPressReachM`（`src/unbound/main.ts`）。看图 `node scripts/dev/deform-press-look.mjs`，在 `.local/deform-press/`；变异 `DK-`。记录：docs/claude/2026-12-04-deform-press.md。**第二版（12-05）**：往两边摊开从 0.3 倍加到 0.5 倍（`PRESS_SPREAD`，三个自带模型上没有三角形翻面，约 1.0 才开始翻）；**玻璃起雾**（`press-fog.ts`，纯计算）：亲亲真的贴上（压工具有压深）时，她嘴和鼻子前面的屏幕上起一小片白雾，约 1 秒起满，她离开后 2～3 秒散掉；深浅跟着「再靠近多少」，每次的起、散时间和浓淡各取一个小范围里的随机；雾是画在屏幕这一层的东西，不是变形：`press-tool.ts` 的 `fog()` 只给位置（接触中心再往下一点，世界坐标）和硬切计数，全屏由 `src/unbound/press-fog-view.ts` 画成窗口上的一个 `pointer-events: none` 的小元素（不挡鼠标、不进点击穿透的判断，点雾的位置还是点她、雾外面照旧穿透），小窗「试一下」同一个视图（`window-stage.ts` 三行）。没有自己的开关也没有滑杆：跟「贴到屏幕」和软软的总开关；关了、硬切、换模型、藏起来、退出全屏立刻清掉，被打断约 0.45 秒散掉，抱抱不压所以没有。变异 `DK-12`～`DK-19`。记录：docs/claude/2026-12-05-deform-press-v2.md |
| `eyes/` | 工具「眼」：眼睛更活（高光比眼球慢半拍、难过时高光轻轻发抖、惊讶时瞳孔和虹膜收一点再慢慢放开）。`eyes-field.ts`（哪些点是高光、哪些是虹膜，哪只眼；「眼球带着的」算上眼骨下面的骨；纯计算，只靠规则不靠模型名）、`eyes-drive.ts`（弹簧、颤、收，纯计算）、`eyes-lids.ts`（读眨眼形状的权重，只读）、`eyes-tool.ts`（工具本身：读眼骨怎么转、脸的难过和惊讶，送向量给着色器）。没有眼骨或认不出高光的模型：设置里那一行灰着，原因 `no-eyes`，模型原样；「试一下」：她向一边看，再被吓一下，不发事件 |
| `sway/` | 工具「晃」：没有物理骨骼带着的松散头发，跟在头后面晃一下再回来。`sway-field.ts`（每个点的份额：松散度 × 离固定端的距离，发根值和坡度都是 0；物理带着的点严格 0、从它沿表面 0.15 头宽内渐起；髋部及以下严格 0；脸前的头发只留 1/4，不推进皮肤；纯计算）、`sway-drive.ts`（位置和角度各一个精确弹簧的落后量，加一点 0.15～0.40 Hz 的自己慢慢飘（旋钮，可到 0），tanh 守上限，停下精确归零，纯计算）、`sway-tool.ts`（读头关节的位置和转动，硬切和瞬移清零，「试一下」两次小转头）。着色器：`份额 × (线性落后 + 角度落后 × (点 − 头关节))`。全模型只有物理头发时设置里灰着，原因词 `no-loose-hair`。记录：docs/claude/2026-12-04-deform-sway.md |

设置和旋钮：`shared/stage/deform-settings.ts`（全应用一份：总开关、整体软硬、每样工具的开关和幅度；主机存在 `deform-settings.json`，随物理设置广播）、`shared/stage/deform-tuning.ts`（每个模型的专家旋钮，调参台存；叠在设置之上）。`resolveDeform(设置, 旋钮)` 得到这一层真正用的数。

接线：`src/unbound/figure-soft.ts`（小窗、全屏同一个）；MMD 在 `figure.frame` 的最终姿势之后算，VRM 在 `StandardBody.present` 之后算；调参台 `../physics-lab/soft-lab.ts`。捏脸的输入是 `figure.setPinch`（触碰输入原样的反馈，只读）。鼓的输入是 `figure.setPuff`（脸给的：撅嘴表情的强度、嚼、说话时嘴让不让）和 `figure.setPuffAction`（鼓腮动作、撅嘴动作的虚拟形状，来自 `src/stage/face-exclusive.ts` 的 `virtual()`），都只读；记录 docs/claude/2026-12-01-deform-puff.md。拉身体的输入是 `figure.softPress / softHand / softLetGo`：小窗由 `src/mood/` 的拉她输入经舞台（`window-pull.ts`，和拉她同一道门）叫，全屏由 `src/unbound/pull-input.ts` 叫；按下那一刻就接，手每挪一个像素都跟，只管样子，拉她的判定、上报、身体全不看它。记录：docs/claude/2026-12-01-deform-spot.md。盒的输入是 `figure.frame` 自己的呼吸和小跳高度（`soft.frame(delta, breath, hopM)`），加 `figure.setSoftFace`（脸给的：难过、惊讶、开心、笑、说话的强调、被摸，都是连续的数，只读；小窗 `window-body.ts`、全屏 `her/out-page.ts` 各一行）；盒开着时 `FigureSoft` 让果冻第 2 层的头和脖子让位（`StageJelly.yieldBox`）。记录：docs/claude/2026-12-01-deform-box.md。捏脸的力度（记录 docs/claude/2026-12-01-pinch-strength.md）：`PinchTool.strength()` 是这一捏里手从按下点拉出去的最远距离按尺子算的 0～1（`dragStrength`：0.04 头宽以内 0，到 0.5 头宽线性到 1；新的一捏清零，她自己试一下不算，不受手感档和幅度影响）；`SoftLayer.pinchStrength()` 在软层或捏脸关着时给 `null`；`figure.pinchStrength()` 经 `stage.getPinchStrength()`（小窗）和 `HerOutTouch` 的端口（全屏）交给触碰输入：按住期间每约 250 毫秒看一眼，跨过台阶（0.4、0.7）各报一次让她重挑脸，松手那一刻再跟着 `cheek` 报告带一个封闭的数；主机再核、只进已有的打分。「整体手感」一档管捏脸和拉身体：弹簧同一份，换一档各带自己的幅度（`FEELS`、`SPOT_AMOUNTS`）。 软的那一段不算「用力拉」（记录 docs/claude/2026-12-01-soft-pull-strength.md）：`SpotTool.span(grip, view)` 给这一次按下软的上限在屏幕上的像素数，经 `figure.softSpanPx()` / 舞台的 `softSpan()` 交给拉她的会话（`PullSession.setSoftSpan`），会话的力度只算超过它的那部分，「拉住很久」从越过它起数；没抓到软的是 `null`，一切和以前一样。

## 规矩

- 盒开着时一直装着（她一直在呼吸）；其余：没在动时什么都不装（她和没有这层时逐像素一样）；动起来才给用得到的网格加顶点属性、给画得到的材质加一段；回稳后全拿掉。
- 只改 uniform 的值，不换对象、不改着色器文本、不改缓存键（键里只有工具的名字）。一个模型一辈子一份 uniform。
- 不瞬移：开关 0.3 秒淡入淡出；守卫硬重置、太快的一步、藏起来、换模型：清零、不给冲量；比 0.25 秒长的一步只清零不放手。「太快的一步」量的是头的关节的位置（每秒超过 40 个头宽）；头只是转得快不算瞬移（12-04 改：以前量的是头带着的模型原点，快速点头会被清掉），转得离谱（每秒 20 弧度以上）由用到转动的工具自己不给冲量（晃、盒）。
- 归物理管的点（`owned`）不给自己的动作。没带物理的 MMD 模型，猜出来在摆的骨（`../mmd-spring/`）也算物理：「晃」让开，关掉「头发物理」时还回来。
- 一次碰只归一样：`hasCheeks`（捏脸在动）时果冻的脸颊不踢、不晃（`StageJelly.yieldCheeks`）；`SoftLayer.press` 接手的按下，拉她不再叫碰了才软；没接手的（归物理、脸、脚、没按到）照旧。
- 先软后动：`spot/` 每帧读那一点**现在被骨头带到哪**，手和它之间剩多少就补多少（补到上限），所以骨头走了的自动扣掉，手和面一直连着；到上限，剩下的全是骨头的事。
- 上限三档：'always'（自己动的：盒、眼、晃）合起来 3% 头宽；'acted'（她有意演的一小会儿：鼓，表情和短动作）合起来 6% 头宽（3% 时鼓看不出）；'held'（手按着的：捏脸、拉身体）用自己的上限；所有工具加果冻再过一次总上限（31% 以内照画，最多 36% 头宽）。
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
5. 测试：不超上限、停下回零、帧率无关、硬切清零、关掉其余不变；变异写 `scripts/dev/mutations/stage.json`（`DF-`，拉身体 `DG-`，鼓 `DU-`，盒 `DB-`，贴 `DK-`，眼 `DE-`，晃 `DW-`）。
6. 设置页「软软的」（`src/settings/soft-layer-page.ts`，记录 `docs/claude/2026-12-01-deform-page.md`）读 `SoftLayer.state().status` 和 `tryOut`（经 `soft-report.ts`），每样工具一行从 `DEFORM_TOOLS` 生成。新工具要补：`shared/stage/deform-page.ts` 的 `SOFT_TOOL_TEXT`（中文）、`soft-layer-page.ts` 的英文、`shared/safety/agent-channel-catalog.json` 里的 `soft_<名字>`、`soft_<名字>_amount`（有回弹再加 `_rebound`，看得见呼吸的再加 `_breath`）和 `agent-channel.ts` 的 id、`shared/settings/capabilities-soft.ts` 的控件登记；少一样，`tests/deform-page.test.ts` 或覆盖扫描就失败。设置字段要让 `DeformSettings.tools[名字]` 有 `enabled` 和 `amount`（页面按这个读）。
7. 次序到处是「捏、鼓、拉、盒、贴、眼、晃」，新工具接在最后；测试里不写"某某是最后一个"，写"紧跟在谁后面"。几样工具分头在各自分支里做、合并时撞在同一批列表上，怎么解见 `docs/claude/2026-12-04-soft-layer-batches-3-4-merge.md`（`scripts/dev/merge-tools/`）。

看一看：`node scripts/dev/soft-layer-look.mjs`（先构建），图和数字在 `.local/deform-shots/`；拉身体 `node scripts/dev/deform-spot-look.mjs`，在 `.local/deform-spot/`；盒 `node scripts/dev/deform-box-look.mjs`（同一帧重画一遍，关和开逐像素对齐，`scripts/lib/gl-replay.mjs`），在 `.local/deform-box/`；贴 `node scripts/dev/deform-press-look.mjs`，在 `.local/deform-press/`；眼 `node scripts/dev/deform-eyes-look.mjs`，在 `.local/deform-eyes/`；晃 `node scripts/dev/deform-sway-look.mjs`，在 `.local/deform-sway/`。动起来的样子：`node scripts/dev/deform-burst-look.mjs --tool sway|eyes|press --amount max`（「试一下」头两秒里取 12 帧拼成一张，每格标着时刻和工具自己报的量），在 `.local/deform-burst/`。贴、眼、晃和连拍这四个都能加 `--exe <候选包的程序>`（看装进去的那份；装好的版本不收）、`--model-file <文件>`、`--out <目录>`（不是自带的模型，图放仓库外面）。
