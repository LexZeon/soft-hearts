# 舞台（stage）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

她在屏幕上的样子：桌宠窗口（透明、置顶、只有她身上能点、周围让鼠标穿过去）、回复气泡窗口、她的身体（MMD 模型、姿势、手势、表情、物理、生活动作、跳舞）、单 emoji 小窗、她的眉眼和身体的个性化、模型体检（I-024：这个模型能做哪些表情）、表情预览（惊喜、害羞）。

用户感觉到的是：她一直在、动作顺，不瞬移；点她身上有反应，点旁边的空地不挡你干活；拖她、藏她、找回她都听话。

## 2. 文件在哪

- 三个文件夹：`electron/stage/`、`shared/stage/`、`src/stage/`。
- 公开页：`electron/stage/index.ts`、`shared/stage/index.ts`、`src/stage/index.ts`。
- 画她的那一块是 Unbound 的窗口引擎（`src/unbound/window-mode/`，说明见那里的 README）；I-176 第 3 步（2026-11-23）删了老舞台 `src/stage/MmdStage.ts` 和 `src/stage/mmd/`。`src/stage/` 里留下的是引擎借用的零件（程序生命、睡姿、物理、捏脸、音乐、取景……）。
- 主机这边的接线（第 4g 步搬来，2026-11-17 按功能拆成四个文件，记录 `docs/claude/2026-11-17-split-stage-wiring.md`）：改哪个功能就读哪个文件。
  - `electron/wiring/stage-wiring.ts`：入口 `wireStage`、`StageNeeds`、`register(ipc)`（按原来的顺序调下面三个文件）；桌宠窗口造时就有的状态（鼠标接收、呈现、拖动、各窗口的可见性记录）；单 emoji 窗口、提示和设置；表情预览（E1）；生活动作；回复气泡的处理函数 `updatePetReply`。别的文件导出的东西它都转出，所以 main.ts 和别的部分照旧从它导入。
  - `electron/wiring/stage-window-wiring.ts`：桌宠窗口。她看不看得见（`onScreen`、`herOnScreen`、`replySurface`、`nativeVisibility`）、每次同步的大小位置置顶点穿（`syncPetWindow`）、拖动和拖动结束、显示隐藏找回、不压任务栏，和它的处理函数（`registerStageWindowHandlers`）。
  - `electron/wiring/stage-body-wiring.ts`：她的身体。身体模型代数、Gene 凭据、发布的心情带的身体姿态（`withBodyPose`）、个性化的眉眼和身体编写、它们的存储和处理函数（`registerStageAuthoringHandlers`）。
  - `electron/wiring/stage-model-wiring.ts`：关于模型知道的东西。模型档案缓存、模型体检（I-024）和「试一下」、物理设置，和它们的处理函数（`registerStageModelHandlers`、`registerStagePhysicsHandlers`）。
  - `electron/wiring/stage-avoid-wiring.ts`（X-549，2026-11-19，`startStageWindows` 调它）：不挡控制窗口。回复气泡读控制窗口的矩形（大脑的 `electron/brain/reply-avoid.ts` 排位置）；她的身体真挡住控制窗口底部那一条（输入、发送、停止）时缓动让开、窗口走了走回来（`electron/stage/companion-step-aside.ts`）。记录 `docs/claude/2026-11-19-control-window-avoid.md`。
  - 小设置文件（物理调参、软层、物理开关、单个表情）用不了时先复制成 `原名.unreadable-时间` 再写，复制不了就拒绝保存（`electron/foundation/unreadable-sidecar.ts`，2026-12-24）。物理开关那个文件只认三项（头发、胸部、精细度）；里面有软层、调参、「碰了才软」的话，不读，也原样留着不删（c641-6、7）。模型文件原地换掉后再登记会得到新地址，按地址重新载入（`electron/foundation/assets.ts`）。
  - `electron/wiring/physics-lab-wiring.ts`（R01，2026-11-17）：物理调参台。按模型保存的物理调参（`electron/stage/physics-tuning-store.ts`，侧车 `physics-tuning.json`，按模型内容哈希，不进角色卡），给桌宠和 Unbound 的物理设置带上它（`physicsWithTuning`、`physicsForWindows`），开发者用的调参台窗口（`electron/stage/physics-lab-window.ts`，自己的预加载 `physics-lab-preload-api.ts`，两道门在 `physics-lab-guard.ts`）。页面在 `src/stage/physics-lab/`（见那里的 README），记录 `docs/claude/2026-11-17-physics-lab.md`。
- 入口：
  - `wireStage(given)`：main.ts 求值时调用一次，造可见性、鼠标接收 `petPointerInput`、呈现 `petPresentation`；返回 `register(ipc)`（处理函数）。
  - ready 链里的九步：`startPhysicsSettings`、`startEmojiSettings`、`startPersonalizeStores`、`startPersonalizeAuthoring`、`startModelProfiles`、`startModelCapabilities`、`startStageWindows`、`attachPetWindow`、`startKeepInArea`。
  - 同步的五步：`syncBodyModel`、`syncBodySelection`、`syncSingleEmoji`、`syncPetWindow`、`syncWindowVisibility`；心情发布里舞台那一步 `publishEmojiContext`。
  - 别的部分直接用的函数：`herOnScreen()`（她这句话现在看得见吗）、`replySurface()`（看得见的话在哪：桌宠气泡，或 Unbound 里的朗读）、`withBodyPose(view)`（发布的心情带上身体姿态）、`nativeVisibility(win)`。
- **最小化是临时离开**（I-171，2026-11-21）：窗口离开屏幕时 窗口离开屏幕的那一步（`electron/wiring/stage-cleanup-wiring.ts`）走 `electron/stage/companion-hidden.ts` 的 `companionHiddenStep`：电脑的声音和鼠标照停，**只有藏到托盘才结束她正在说的回复**；`nativeVisibility` 多告诉页面一个 `minimized`（只在为真时有这个键）。规则在 `shared/foundation/step-away.ts`，页面用 `shown()`（`src/wiring/chat-wiring.ts`）。语音输入和摄像头最小化时仍收回。测试：`tests/i171-step-away.test.ts`。 先最小化、再收进托盘的，Windows 仍说它最小化着：收起来只走 `toTray`（`shared/foundation/step-away.ts`），记着它是收走的，于是照收进托盘算（2026-12-24，`docs/claude/2026-12-24-review-c630.md` 第 4 条）。去全屏时藏小窗也走 `toTray`；要藏她的窗口一律走它，不要直接 `hide()`。
- **“看”是真的看（I-107，默认关）**：`real-looking.ts` 告诉她的窗口有什么可看：鼠标（「看鼠标」开着才读）、本应用你在用的窗口、你话里说到的屏幕位置；别的程序的窗口只在用户自己开了「知道你别的程序的窗口在哪」时才有（只有位置，`electron/senses/window-places/`，默认关）。不存不记。接线 `electron/wiring/real-looking-wiring.ts`，记录 `docs/claude/2026-12-23-real-looking.md`。
- **多显示器（I-297，2026-12-14）**：拖她过了边界到缩放不同的屏时，系统当场把窗口改了大小，`pet-window-drag.ts` 在新屏上再写一次她原来的逻辑大小。位置连同屏幕记在 `companion-place.ts`（配置目录的 `companion-place.json`），启动时 `companionStartAt` 读，屏幕拔了回主屏。记录 `docs/claude/2026-12-14-i297-cross-display-drag.md`，测试 `tests/companion-window-drag-displays.test.ts`、`tests/companion-place.test.ts`，变异 `I297-*`。拖着时那块屏被拔掉（DeepSeek c591 第 5 条）：拖动结束时把逻辑大小写回去，放进现在那块屏的工作区（`settleMoved`）。认 Windows 改缩放的规则（DeepSeek c595，取代 c593、c594 按大小和时限猜的规则）：拖着时应用里别的路径都不动她的窗口（让着拖动，或先结束拖动），所以拖动没写过的变化都来自应用以外。Windows 按缩放改窗口时先发 `WM_DPICHANGED`，`window-dpi.ts` 挂上它（只在 Windows），`stage-wiring.ts` 交给 `PetWindowDrag.windowsRescaled`。窗口变了：Windows 这一拍说过、两边同一个倍数（`uniformlyScaled`：每条边在取整误差 2 DIP 内能用同一个倍数解释，且倍数不是 1，大小没变不算缩放；DeepSeek c596；c597 起按 Windows 报的倍数认，见下），才写回她的逻辑大小（还在放她的那块屏上、缩放没变：拖动继续；屏没了或脚下那块屏改了缩放：拖动结束）；没说过的，不管多晚、什么比例，都是别人改的，留着它的大小、放进工作区、结束拖动。没有时限。拖动自己写入时 Windows 说了（或按中心算跨了屏），当场再写一次。测试 `tests/pet-window-drag-dpi.test.ts`，记录 `docs/claude/2026-12-14-deepseek-c595-drag.md`，变异 `I297f-*`。DeepSeek c597 第 5 条：倍数不再凑，用 Windows 说的。`WM_DPICHANGED` 的 wParam 低字是新 DPI，拖动记着她窗口的 DPI（开始拖时脚下那块屏的缩放，之后每条消息更新），倍数 = 新 / 旧；每条边要在 2 DIP 内对上这个倍数（或它的倒数：真机量到拖动自己跨屏写入时是新/旧，Windows 保持物理大小时是旧/新，两个方向都明写），而且要比没变解释得更好（`rescaledBy`）。读不出新 DPI（wParam 坏了，`window-dpi.ts` 交出 null）或不知道旧 DPI 时，照旧按 `uniformlyScaled`。不是 Windows 的平台不挂消息，什么都不变。测试 `tests/pet-window-drag-c597.test.ts`，变异 `C597-drag-*`、`C597-dpi-*`，记录 `docs/claude/2026-12-15-deepseek-c597-fixes.md`。开始拖时窗口跨着两块屏（DeepSeek c598）：旧 DPI 不再取中心那块屏的缩放，由 `windowScaleAt` 定。只在一块屏上（或拿不到显示器列表）时照旧；跨屏时取几块屏共同的缩放，或 Windows 最近一次给这个窗口报的 DPI（要等于所在某块屏的缩放），都不行就算不知道、按每边规则判。测试 `tests/pet-window-drag-c598.test.ts`，变异 `C598-drag-*`，记录 `docs/claude/2026-12-15-deepseek-c598-fixes.md`。全屏里小窗跟着她换屏时也写 `companion-place.json`（第 6 条：`UnboundMode` 的 `companionPlaced` 端口，`unbound-wiring.ts` 接到 `rememberCompanionPlace`）。变异 `I297c-*`。 <!-- no-pet-ok: file names -->
- 别的部分读的状态是接线文件的模块级活绑定：`petPointerInput`、`petPresentation`、`petWindowDrag`、`singleEmojiWindow`、`singleEmojiCues`、`visualAuthoring`、`bodyAuthoring`、`visualGeneReceipt`、`modelCapabilities`、`modelPhysicsSettings`、`bodyModelGeneration`（加一用 `bumpBodyModelGeneration()`）。
- 窗口这边的接线：`src/wiring/stage-wiring.ts`、`src/wiring/pet-window-wiring.ts`（`src/main.ts` 拆分后，记录 `docs/claude/2026-11-16-src-main-split.md`）。
- **显卡重置后她自己回来**（2026-11-22，记录 `docs/claude/2026-11-22-gpu-reset.md`）：画她的舞台都经 `src/stage/context-recovery.ts` 处理 WebGL 上下文的丢失和恢复（桌宠舞台 `src/stage/mmd/context.ts`，窗口引擎在 `window-stage.ts` 里）：丢了不马上报错，8 秒还没回来才提示，回来了清掉；恢复时 `pixel-probe`、`stray-pixels` 丢掉旧上下文的缓冲（`forgetContext`）。缩小过的贴图画布必须用 `src/stage/textures.ts` 的 `resizedTextureCanvas`（放在普通内存里，显卡重置清不掉）。主机那半在 `electron/foundation/gpu-reset/`。体验记录类型 `gpu-reset` 在 `shared/stage/journal-entries.ts`。
- **看不看得见她，和怎么让她被看见**（2026-12-21，记录 `docs/claude/2026-12-21-page-comes-back.md`）：`see-her.ts` 判断看不看得见、按一下该藏还是该出来、恢复做了哪几步；`electron/wiring/stage-window-wiring.ts` 的 `bringHer()` 是唯一的"让她被看见"，新的入口都走它。画面断了自己回来在 `electron/foundation/page-life/`：页面自己说"舞台好了"（`src/stage/stage-work.ts`）才算回来，加载模型时不会被当成卡死；全屏的画面也看着。
- **上面盖着一层透明窗口时照样画她**（2026-12-23，记录 `docs/claude/2026-12-23-late-showing.md`）：Chromium 把别的 Electron 程序的透明窗口当成不透明的，会以为她被挡住就停画。`keep-drawing.ts`：「始终置顶」开着、窗口露着、没锁屏没睡眠时不让它停；关着时照旧由它判断（下一条要用）。她的新窗口要在建好时登记：`electron/wiring/stage-drawing-wiring.ts`。测试 `tests/keep-drawing.test.ts`、`tests/reply-waiting-window.test.ts`，变异 `DRAW-*`。
- **整个被别的窗口盖住不算看得见**（2026-12-22，记录 `docs/claude/2026-12-22-tray-when-covered.md`）：「始终置顶」关着时。只认她页面自己说的 `hidden`（`src/stage/page-hidden.ts` 开头说一次、每次变化再说；主机只记这一件事，在 `stage-window-wiring.ts`）；盖住一部分算看得见。叫到前面走 `bringForward`（`bring-forward.ts`）：`moveTop` 升不过用户正在用的窗口，也叫不醒当自己被盖着的页面。叫她出来时就把这件事忘掉，所以叫不出来时下一下就藏。测试 `tests/tray-covered.test.ts`、`tests/stage-gates.test.ts`，变异 `COV-*`。
- 拉她（I-136 第 5 步，2026-11-18）：会话、上限、什么时候不算拉在 `shared/behaviors/pull/`（行为文件夹归舞台，`shared/stage/index.ts` 转出），身体层和认部位在 `src/stage/pull/`（见那里的 README），舞台方法 `src/stage/mmd/pull.ts`；胶囊挪到了 `src/foundation/body-capsules.ts`（桌宠和 Unbound 共用）。"碰了才软"的开关由 `physics-lab-wiring.ts` 按版本定默认（`touchSoft`，随物理设置发给窗口）。
- 模型导入（2026-11-18）：`electron/stage/model-import/vrm/`，VRM → PMX 的纯函数转换器，见那里的 README；只接了开发命令行 `scripts/model-lab/vrm-to-pmx.mts`，没进本页 `index.ts`。2026-11-19 起方向改成原样载入（I-152）：应用直接载入 `.vrm`、不转换（舞台的适配层 `src/stage/model-adapter/`），转换器留着当对应表的来源；它读 VRM 扩展的那一份（`vrm-read.ts`）搬到了 `shared/stage/vrm/`，两边共用。
- **小窗的控件和新界面 B「上看下说」（I-259，2026-11-28）**：`src/stage/window-controls/`（说明和"怎么加一个新按钮"见那里的 README）。小窗工具栏的每个按钮登记成 `registry.ts` 里的一行；设置页「小窗新界面（开发版试用）」有四个开发开关（登记表、底栏、感知条、「更多」和全部收起），默认关，全关时小窗和原来一模一样。记录 `docs/claude/2026-11-28-i259-round1.md`，测试 `tests/i259-window-*.test.ts`，变异 `I259-*`。
- 收模型文件的地方（2026-11-19，I-152）：文件选择（`selectAsset`、`bindCharacterModelFile`）、内部通道 `load_model`、资源地址白名单、模型身份 `keyForModel` 都认 `.pmx`、`.pmd`、`.vrm`，列表只有一份：`shared/foundation/model-format.ts`。新卡取名读 VRM 自己的名字（`shared/foundation/glb-json.ts`）。
- 接口切片：`shared/stage/desktop-api.ts`（窗口能调的舞台操作）；体验记录切片：`shared/stage/journal-entries.ts`。
- 留在 `electron/main.ts` 的（第 4g 步记录写了原因）：
  - 建桌宠窗口、控制窗口和回复气泡窗口（回复窗口的模块属于大脑，舞台经结构类型 `ReplyWindowPort` 读它）；
  - `secureWindow` 的订阅 `windowEvents`：舞台的几行（桌宠挂掉时取消拖动、重置鼠标接收、身体代数加一）和别的部分的清理交错，同一事件按注册顺序跑，拆开会改金标准；
  - 心情发布的 `publishCue`（读大脑的 companion），等大脑那批再定；
  - 惊喜预览（主动的模块）、`reserveCompanionAuthoring`（大脑的聊天租约）。

## 3. 从哪进、谁调用它

- main.ts 在原来造鼠标接收的位置调用 `wireStage(...)`（在 Unbound、IPC 守卫、外壳之前）。
- `stagePart.register(partIpc('stage'))` 在录制器里，注册的有：单 emoji 设置、表情预览、生活动作、模型档案、模型体检六个、回复气泡、眉眼编写十三个、身体编写、物理设置、桌宠窗口的点穿 / 拖动 / 呈现样本 / 置顶。
- `core: ['pet-window', 'reply-window', 'presentation']`：第 7 步的隔离永远不关这三样，它们出错照旧致命（方案第三节）。

## 4. 它守着的规矩

- **气泡跟着声音走（I-165，2026-11-20）**：开着朗读时，桌宠窗口（旧舞台和「桌宠用 Unbound 引擎」的窗口舞台是同一个回复气泡）发布回复的 `showAnswer` 只把声音已经念到的那一段交给回复窗口（`src/stage/reply-voice-cap.ts`：只管它点名的那条回复、已经显示了字的回复永远不再藏回去、不切开表情字），第一句出声前是"……"（等待的三个点），"等朗读""读完了"这些只改状态的更新不会把"……"清掉；收起了的、换掉了的回复不会因为迟到的放开重新出现。阅读器（"查看完整回复"）一直是全文。回复窗口的 `followingText()`：气泡此刻为这条回复立着的字（"……"是空串），画没画完都算，声音按它开口、不等绘制回执。说明见 `electron/voice/README.md` 同名一条，记录 `docs/claude/2026-11-20-bubble-follows-voice.md`。
- **只认桌宠窗口**：点穿、拖动、回复气泡、呈现样本，只收桌宠窗口自己发来的请求；第三个窗口不能改置顶。测试：`tests/stage-gates.test.ts`（24 项，第 4g 步新增，补上了 30 个原来没有测试的检查）。
- **过期的不算数**：过期的拖动结束不写设置；找回桌宠时让进行中的拖动过期；生活动作要核对心情的 token、是否允许、资源是不是登记过的，不把本地路径交给窗口。测试：`tests/stage-gates.test.ts`。
- **只给控制窗口的**：「试一下」、个性化保存、身体研究、体检开关只能由控制窗口发起；体检结果只认桌宠报的。测试：`tests/stage-gates.test.ts`、`tests/wiring-golden.test.mjs`。
- **让位不抢用户的手、不瞬移、不存盘**（X-549）：**只往左右让，绝不离地**（往上挪就是凭空浮起来，2026-12-30，`docs/claude/2026-12-30-step-aside-floats.md`）；只在她的身体真挡住控制窗口的输入那一条、用户没在拖她时让；最多 320 DIP，缓动；用户亲手放在那儿就不动，直到控制窗口挪动或重新出现；别人挪过她就以新位置为家；只调 `setBounds`，置顶不变。测试：`tests/companion-step-aside.test.ts`、`tests/control-avoid-wiring.test.ts`，变异 `T253-S1`～`S13`。
- **独立表情的小窗（2026-12-01）**：不靠藏着的窗口会画。从没显示过的窗口不能 `hide()`（Electron 45 上它从此不画），藏着时显卡进程重置过也不画；所以发了 250 毫秒没画好就先空着打开，900 毫秒还没有就重建，坏了的下一次重建；贴图最多等 400 毫秒。每个表情一行体验记录 `emoji`（显示了，或封闭的原因）。隐藏窗口画不画，不能用 Playwright 验（它会让页面照样画），用 `scripts/dev/emoji-show-check.mjs`。记录：`docs/claude/2026-12-01-emoji-not-shown.md`；测试：`tests/single-emoji-window.test.ts`、`tests/emoji-journal.test.ts`；变异 EM50～EM67。
- **表情上了屏就钉住（2026-12-01）**：还没画出来之前照旧按她的头找位置（气泡来了换地方、没空位就不发）；一旦上了屏，位置和大小不再变，她动、气泡长过来、显示区变了都不挪，直到淡出。小窗在 `single-emoji-window.ts` 的同步里只跟她的置顶，全屏在 `src/unbound/emoji.ts`。测试：`tests/single-emoji-window.test.ts`、`tests/single-emoji-both-places.test.ts`；变异 EF-1、EF-2。
- **表情预览发给每个窗口的舞台**，不只一个。测试：`tests/stage-gates.test.ts`。
- **发布的心情带身体姿态**（`withBodyPose`），窗口读心情也带。测试：`tests/stage-gates.test.ts`、金标准。
- **退出和挂掉要收拾**：关桌宠时置顶守护停；退出时单 emoji 窗口和提示清理；桌宠渲染进程挂掉时重置鼠标接收、取消拖动。金标准的 `beforeQuit`、`secureWindow` 两节钉着。
- **动作不瞬移；姿势、手势、表情是独立通道；不改 PMX/VMD 的字节**（CLAUDE.md 和 R29 一组）。帧率最低 24，`MAX_ANIMATION_DELTA` 和 R29f 的余量不改；平静时 30 帧要用户试过才开。测试：`tests/stage-pace.test.ts` 和 `src/stage` 的各个 `*-stage.test.ts`。
- **边说边演的拍子（2026-11-20）**：舞台接口多了 `speechBeat(word)`。窗口引擎的 `window-beats.ts` 演（老舞台的叠加层已随 I-176 第 3 步删除）：表情、看向、慢眨眼挂在她自己的活动上，身体的词在窗口里不走动；睡着时不演。记录 `docs/claude/2026-11-20-speech-beats-2-4.md`。
- **模型体检的 haiku 只能是单次、不可写、不带工具**，Claude 不可用时不问。测试：`tests/stage-gates.test.ts`（M1、M2）。
- **选的模型先试，她站上舞台才算数（2026-12-26，`model-trial.ts`，记录 `docs/claude/2026-12-26-read2-models.md`）**：谁都不能只看 `settings.model` 就说"已载入"，要看她的窗口报的（`modelLoadOutcome`、`modelStageView`）。测试：`tests/model-trial.test.ts`、`tests/model-picked-wired.test.ts`。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned stage`：只跑这部分相关的测试。
- 变异：第 4g 步的 70 个变异在 `scripts/dev/mutations/stage.json`（表在 `docs/claude/2026-11-16-wiring-step-4g.md`），`node scripts/dev/mutate.mjs --part stage` 重跑；拆文件后每项的 `file` 指向它现在所在的文件。
- 最重要的几个：`tests/stage-gates.test.ts`、`tests/wiring-golden.test.mjs`、`tests/renderer-golden.test.mjs`、`tests/stage-pace.test.ts`、`tests/i024-*.test.ts`、`tests/personalize-*.test.ts`、`tests/model-physics-*.test.ts`、`tests/her-life*.test.ts`。

## 6. 改的时候小心

- **接线拆成了四个文件，每个都在 40 KB 以下，不再钉大小。** 新功能放进 `electron/stage/` 的模块，接线里只留一两行，加在对应功能的文件里；别把功能文件的东西搬回 `stage-wiring.ts`。
- **功能文件的处理函数要按原来的顺序注册**：`stage-wiring.ts` 的 `register` 依次调它们，处理函数在内部通道的录制器里。功能文件的注册函数收 `host` / `scopedHost`（不收整个 `ipc`），金标准才认得出这是交出注册器、跟进那个文件；收 `ipc` 的话，`recoverPet`、`setPetVisible` 这些会被当成"不在录制器里"，金标准失败。
- **功能文件之间共用的状态只在一个文件里赋值**（ES 模块不能给导入的绑定赋值）：窗口一造就有的放 `stage-wiring.ts`，由 `wireStage` / `startStageWindows` 造；别的文件只读或调它的方法。
- **顺序表里调用的不能是接线文件的顶层函数**（金标准会就地展开）：像 `refreshSingleEmojiContext` 这种，在 `wireStage` 里造，经 `keepForSteps` 交给步骤（4f、4g 的做法）。
- **身体模型代数**（`bodyModelGeneration`）是"这个凭据还算不算数"的依据：换模型、渲染进程挂掉都要加一，加一只用 `bumpBodyModelGeneration()`。
- **`herOnScreen()` 也算 Unbound 里的朗读**：她在 Unbound 时桌宠窗口藏着，但她的话仍然看得见。改它会影响说话、主动开口、朗读的所有判断。
- **改舞台的画法先读 `src/unbound/window-mode/README.md`**：新功能加成窗口引擎的一个成员（`window-stage-*.ts`、`window-*.ts`），不往 `window-stage.ts` 里堆；舞台接口 `src/stage/stage-surface.ts` 的成员名单和签名两处一起改；`window-stage.ts` 的 `tick` 里谁先写谁后写就是动作规矩的一部分，别随手调换。动作相关的规矩见 `docs/mood/action-composition.md`。

## 7. 和 Claude 有关的地方

- **模型体检（I-024）**：每个模型最多问一次 haiku（单次、无工具，`quickLineWithClaude`），只给部件名，让它猜哪些表情能用；再由窗口在真网格上核对。答案、"都不合适"和失败都记住。`electron/stage/model-capability-host.ts`。登记在 `handbook/brain-interface.md` 2-24（2026-11-17 补登）。
- **个性化的眉眼和身体**（`electron/stage/personalize-*.ts`）：用聊天模型的单次调用写文字和选图（brain-interface 1-10）。
- 其余（她说什么、心情）不在这部分；舞台只按发布的心情和动作提示去演。

## 手调过的模型设置不再静默丢（2026-12-25）

模型体检记录：超过 64 个时只让没手调过的让位，手调过的最多 256 个。物理调参最多 256 个模型。到顶时不保存，并告诉用户怎么腾位置。`model-profile-store.ts` 存的全是算得回来的结果，仍是 32 个。记录 `docs/claude/2026-12-25-kept-voice-sticker-models.md`。
