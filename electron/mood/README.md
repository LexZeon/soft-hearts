# 心情和反应（mood）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

她现在的心情，以及心情怎么变成她看得见的样子：表情、红晕、眼泪、困倦和睡着、被摸时的反应、每条消息后的小反应，还有"她也会需要你"。

心情按用户的设计分四层（设计依据在 `docs/mood/`，尤其 `expression-mapping.md`）：

1. **激素**：多巴胺 D、催产素 O、内啡肽 E、去甲肾上腺素 N、皮质醇 C（`shared/foundation/mood.ts`），加上腺苷 A（睡眠压力，`shared/mood/fatigue.ts`）。
2. **心情数值**：无聊 B、想念 M。激素表达不了的感受才加这一层，是有意设计的，**不要并进激素**。
3. **每次现算的**：倾向（想玩、想亲近、舒服、谨慎）、主标签、最近发生的事、变化快慢。"害羞""害怕"这类有名字的情绪，要看事件、关系和几种倾向，不是一个通道。
4. **性格**：就是角色卡里的基线、敏感度、衰减、倾向。读心情都是相对基线读。

用户感觉到的是：她的样子跟着发生的事慢慢变，不是按按钮切表情；摸她、喂她、晾着她，她都有反应，而且会记一会儿。

## 2. 文件在哪

- 三个文件夹：`electron/mood/`、`shared/mood/`、`src/mood/`。
- 公开页：
  - `electron/mood/index.ts`（导出 `MoodHost`、`MoodReplyProtocol`、`FatigueActivityBridge`、`HerNeedsHost`、`BlushCalibrationStore`、`PoseReactionHost`、`createTouchBrain`、`setTouchSink`、`startRealerExpiryWatcher` 等）
  - `shared/mood/index.ts`（导出反应表、倾向、心情调整员的词表和类型）
  - `src/mood/index.ts`（导出 `MoodCompanion`、`MoodJudgePanel`、`ReactionsPanel`、`BlushCalibrationControls`、`ProceduralTears`、`CryingTimeline`、`PetInteractionCursor` 等）
- 接线：`electron/wiring/mood-wiring.ts`（第 4f 步搬来）。入口：
  - `wireMood(given)`：main.ts 求值时调用一次，造心情调整员（I-027）、新的反应方式（I-037）、触摸的脑子（I-136）、困倦的活动桥；返回 `early()`（设好触摸往哪去）、`register(ipc)`（处理函数）和 `provides`（两个函数）；
  - ready 链里的几步：`startBlush`（红晕校准的存储）、`startRealerExpiry`（"更真实的情绪"到期，I-112 B）、`attachMood`（给心情宿主接上调整员和反应）；
  - 同步的两步：`syncMood`、`syncFatigue`；
  - 心情发布：`wireMoodPublish(steps)` 和 `publishMood(view)`，见第 3 节。
- 别的部分读的状态是接线文件的模块级活绑定：`moodJudge`、`reactions`、`touchBrain`、`fatigueActivity`、`blushCalibrations`、`moodModel`，还有函数 `companionCanExpress()`。
- **心情宿主本身不在这里造**：`MoodHost` 和"她也会需要你"在 `CompanionService`（`electron/brain/companion.ts`）里造，算大脑的核心。眼泪由舞台按发布出来的心情画（`src/mood/procedural-tears.ts`）。
- 留在 `electron/main.ts` 的：
  - 心情发布里属于舞台、主动、记忆、感知的那几步（它们读 main.ts 自己的函数）；
  - ready 链里给心情宿主接上其他部分来源的 setter；
  - 困倦的"准备好了"标志 `fatigueActivityReady`（ready 链在 registerIPC 之后打开，退出时关上）；
  - 1 秒时钟。

## 3. 从哪进、谁调用它

- **心情发布**：`CompanionService` 每出一个新的心情，就调用 `publishMood(view)`。它按 main.ts 给的顺序表，一步步跑各部分的反应（心情调整员看一眼、主动认领时机、舞台、记忆……）。顺序就是原来那个回调的顺序；某一步抛错，后面的不跑，和原来一样。
- main.ts 在安全的求助卡、主动的感知路由之后，感知拿走调整员和反应之前，调用 `wireMood(...)`，随后调用 `early()`。
- `mood.register(partIpc('mood'))` 在录制器里。注册的有：读心情、开发者模式、自动表现开关、音乐层级（只收桌宠窗口的）、心情参数的保存和恢复、红晕校准读写、直接互动（摸、捏脸、喂零食，只收可交互的桌宠窗口）、心情调整员开关、反应开关和六个反应倾向。
- 1 秒时钟和内心循环读 `companionCanExpress()`：她在屏幕上、没在被拖、你没在打字、她没在说话、没有聊天在跑、没在猜拳，才自动做表情或动作。

## 4. 它守着的规矩

- **心情发布每一步只跑一次，顺序固定。** 金标准的 `order.moodPublish` 钉着；调换两步或跑两次都会失败。测试：`tests/mood-gates.test.ts`、`tests/wiring-golden.test.mjs`。
- **每一个心情视图都带着她在哪段对话（第三轮 E，2026-12-21，DeepSeek c613 §2）**：`MoodHost.view()` 是唯一造视图的地方，在这里盖上对话标识（`setConversationSource`，来源由 `electron/wiring/conversation-key-wiring.ts` 给）；`get`、开发者模式、自动表现、存 / 恢复参数、触摸的回复和发布都一样，以后新加的处理器也漏不了。一个修订号只对应一个上下文（角色、令牌、对话），换了就跳号（`electron/mood/view-scope.ts`）；切换落定后最后发出去的不是她现在的对话就重发一次（`conversationChanged`）。开发者面板的几行读取在 `panel-source.ts`。测试：`tests/mood-view-conversation-key.test.ts`、`tests/conversation-key.test.ts`；变异 `c613-view-stamps-conversation`、`c613-revision-per-conversation`、`conversation-key-stale`。
- **通话里你应一声（2026-12-23，I-250，默认关）**：她说着你"嗯"了一声，走 `call-nod`（O 小升、C 小降），她隔多久接着说读 N、D、C、A 和性格（`shared/behaviors/call-listen/take-up.ts`）。
- **语音通话里的四件小事（2026-12-22，`docs/claude/2026-12-22-i257-early-think.md` 有读写表）**：接通、聊得久、打断她、她还在说就挂断，走 `MoodMoments`（`call-started`、`call-long`、`call-cut`、`call-dropped`）；用户在通话里说的话照旧是聊天事件，不重复算。
- **一次触摸属于它开始时的上下文（第四轮，2026-12-21，DeepSeek c614 §2）**：角色、令牌、对话任一变了，开着的那次摸、捏、喂就结束（`conversationChanged`，切换落定的唯一出口），窗口只听到一次；输入写明是哪段对话的（`MoodInput.conversation`），别的对话里做的一律不收（`electron/mood/input-context.ts`）。手还在她身上的，窗口用新编号接着来（`shared/mood/mood-context.ts` 的 `handStays`）。测试：`tests/touch-context.test.ts`；变异 `c614-host-ends-left-touch`、`c614-input-other-conversation`。续上的捏脸带着「从哪次按住开始」（`press`），她已经挑好的表情沿用，不重新挑：`tests/pinch-goes-on.test.ts`；变异 `c614-face-carried`、`c614-press-named`。
- **她决定要回应你碰她，这会儿没空就等一下（2026-12-21）**：最多一句、最多 `speakWaitMs`，新的换旧的；睡着、开会、不在、夜里、小窗上限不等。只在碰她的那个对话、那一会儿里算数（`context`，2026-12-22）：换了新对话、电脑睡过去，都放下不说；进全屏、最小化不算换（`shared/mood/mood-context.ts` 的 `sameConversation`）；时间到没到先看，再看有没有空。规则在 `shared/behaviors/touch-response/room.ts`，等的那句在 `electron/mood/touch/wish.ts`，这一刻的事实在 `electron/wiring/touch-room-wiring.ts`。你先说话时，这一轮一定写出「用户刚才……」（她想回应而还没回应的，`untold` 标 `owed`；心情说明里有没有同一个原因都写），写了她就不再单独说。报「你做了什么」的每一处都要写明原因（`shared/behaviors/interrupt/own-line.ts` 的 `OwnLineCause`，没有默认值），只有 `input` 算打字。测试：`tests/touch-speech-waits.test.ts`。
- **触摸往哪去，在 main.ts 求值时就设好，只设一次。** 测试：`tests/mood-gates.test.ts`。
- **桌宠里拉她的报告（I-136 5a，预加载 `petTouch`）只认显示着、没最小化的桌宠窗口**，只取拉的固定字段（部位、左右、力度、方向、按了多久、怎么结束），主机加上种类、地点和自己的时间，再过 `parseTouchEvent`：`electron/mood/touch/pet-touch.ts`。测试：`tests/pull-session.test.ts`；变异 `scripts/dev/mutations/mood.json` PULL7–PULL9。
- **直接互动只收可交互的桌宠窗口**：要看得见、没最小化、没在被拖、有模型；别的窗口送来的一律拒绝。音乐层级也只收桌宠窗口的。测试：`tests/mood-gates.test.ts`。
- **红晕校准只对正在用的模型读写**：读到一半换了模型，就报错让你重读，不会存到别的模型名下。测试：`tests/mood-gates.test.ts`。
- **模型身份（`keyForModel`，很多部分共用：体检档案、红晕校准、动作打分、物理调参、贴图……）**：普通文件前后各看一次大小和时间，读的过程中变了就拒绝。打包版里软件自己的 `app.asar` 里面的预装模型（Mumi、One）例外：asar 视图每次都报"现在"的时间，所以改用这个包在真实磁盘上的签名（启动后不能变）加上包内路径和大小（`own-app-archive.ts`）；"是不是自己的包"按 `app.getAppPath()` 定，不看路径里的字。审过的 Gene 仍走它自己的固定大小和哈希。测试 `tests/asar-model-identity.test.ts`，变异 `ASAR-*`。
- **心情参数先核开发者模式和是哪个角色，再存**：先存卡，再给心情宿主，再通知窗口。测试：`tests/mood-gates.test.ts`。
- **她藏起来时不判断**：反应和心情调整员在她看不见时不调模型；她在回复时，常驻的 haiku 不重建。测试：`tests/mood-gates.test.ts`。
- **困倦**：退出时活动关上；只有处理函数都注册完，才算"准备好"；回复用的困倦只读那句话自己的范围和角色。测试：`tests/mood-gates.test.ts`、`tests/sleep-entry-ready.test.ts`。
- **“看”是真的看（I-107，默认关）**：`real-looking.ts` 只收她窗口报来的一个词：看到新东西记 `saw-new`（D 小小一点），被你发现还看着你记「对视」（O），躲开记「害羞」（E）；都走原有的冷却。
- **心情调整员默认关；新的反应方式默认开**。
- **一次回复只记一次心情账**：这条由大脑的聊天一轮守着，这部分只接收。
- **偷看你，被你抓到了（默认关）**：`caught-looking.ts` 只收小窗报来的一个词，对上眼记成原有的「对视」（O），脸红记成原有的「害羞」（E）；开关关着、别的窗口、带了别的东西都不收。没被抓到什么都不写。
- **话到嘴边（默认关）**：`nearly-said.ts` 只收小窗报来的一个词。写了又收回去：下一轮聊天告诉她一次，心情不动；十分钟里又开口了：记 `said-after-all`（O）。开关关着、别的窗口、带了别的东西的，一概不收。
- **委屈 H（I-263 原型，默认关，只有环境变量 `SOFT_HEARTS_HURT=1` 打开）**：她回复尾注读成 offense / disappointment 时记一笔（`shared/foundation/mood-hurt.ts`），带缘由；够高时读心情的那一步把激素按在原有的「不满 / 失落」门槛里，哄它就降，用户自己难过时她先放下。读写闭环和数字见 `docs/claude/2026-12-22-i263-look-and-coax-plan.md`。关着时行为和以前一字不差，测试 `tests/mood-hurt.test.ts`。

- **委屈时给她看的那句话**在 `hurt-words.ts`：默认是写法一 `brief`（的：你没底时先让你安心，再说她自己的）；原来的写法 `now`、另外两种和「答事情时只答事情」用 `SOFT_HEARTS_HURT_WORDS` 换（`docs/claude/2026-12-23-hurt-reassure.md`）。
- **在意 W（I-312 原型，默认关，早开登记 `wants-you`）**：她自己在尾注里选 `jealous` 或 `curious` 才记（引擎 `shared/foundation/mood-wants.ts`），哄一哄降下去时 O、E、D 上来一点，没人哄自己淡掉；危险信号在时不记也不演（`wants-host.ts` 的 `wantsYouSources`）。用户说自己难过（`UserLow.said`，每条消息进来时经安全端口听一次，`electron/wiring/wants-you-wiring.ts` 的 `hearsLow`）或她读出用户低落，所有角色的当场放下，十分钟内不再起。所有角色被摸、被捏都由 `applyEvent` 里的 `handSeen` 报一声（第一位走自己那条路也算；捏脸、捏头发、摸头分开说；客人的不算），全屏里旁边那位因此知道。 「允许记录」关着时，缘由只在内存里，不进存档，打开以后也不补：吃醋的（`wants.cause`）、委屈的（`hurt.cause`）、心情的（`reason.text`，应用自己的固定说法除外）都是（`worry-kept.ts`，2026-12-28）。新加给她看的缘由，要能接住空的。
- **她的声音记得上一轮的担心（I-306，2026-12-22）**：最近一次评分是关切或受支持时，10 分钟内冻结朗读语气照它来（`recent-care.ts`，`MoodHost.care`）；更新的别种评分会结束它。只给声音，不改数值、脸和话。整段朗读也拿得到冻结的语气。测试 `tests/i306-voice-mood.test.ts`，记录 `docs/claude/2026-12-22-mood-voice.md`。
- **哄好的那一句声音跟脸一起软（2026-12-28）**：一轮开口前冻结的朗读语气，心情变了就换给还没做出来的句子（`voice-follows-face.ts`：递出每一句前看一次，这条回复的评分一落下也看一次）。用脸上那个名字（好话那一下不念成开心）。做着、响着的那句不动，不重发请求；什么都不等。`speech-emotion.ts` 的 `VOICE_FOLLOWS_FACE=false` 整个关掉。
- **心情从她的话里透出来（默认关，`SOFT_HEARTS_MOOD_WORDS=1`）**：`mood-words.ts` 在用户这句话算进去之前读她的心情，在状态那行后面加一两句（亲近、愉快、担心、困、无聊）；心情明显时再加这张卡自己的说法，由 `mood-word-notes.ts` 每张卡向 Claude 要一次，存 `mood-word-notes.json`。平时、委屈、想念、绷着时，和说话的是访客时，一个字不加；担心只在用户说那件事的同一段对话里提（`recent-care.ts` 的 `worriedIn`），删了、换了对话就不提；真困了不同时说轻快或无聊；通话不带。只读不写。测试 `tests/moods-in-words.test.ts`，记录 `docs/claude/2026-12-23-moods-in-words.md`。
- **你有危险时她自己也急（I-313，默认开，没有开关）**：`worry-host.ts` 在内存里记着她在担心谁、多急（四段在 `shared/behaviors/worried-look/worry.ts`），挂在 `MoodView.worry` 上给舞台，也记四个心情时刻（名字和原因都只说她怎么了，`WORRY_MOMENTS`）。`worry-tail.ts`：松不松气由她自己说。只在她提着心（或刚松下来）的那几轮，尾注说明多一句事实和一个可写可不写的字段 `heart`（`eased` / `again`），平常一个字不多；读出危险的那一轮不给她写，后来知道的也盖过她写的，她写过以后才知道的让她重新担心，只有点安全才丢掉点之前说的（`WorryHost.turn` 按知道的先后比，不看钟，变异 `WT-*`）；你的话里出现那几个记号词（`speaksTheMark`）时这一轮不问也不认，改了尾注那句的说法要一起改它。每位角色各记各的，删角色时 `forget`。`worry-kept.ts`：这四个时刻关着「允许记录」时不进 `mood-state.json`，一个编号都不留，关掉那一刻已写的也拿走，再打开不补（变异 `WR-disk-*`）；体验记录里那阵子她心情的行也一样不写（`quietJournal`，变异 `WT-journal*`）；她担心到哪儿了跟着钟挪；一句话在你点「安全」之前还是之后，看求助卡给的编号，不看钟（`WorryFact.nth`，`WR-clock*`）。同台的别人安静看着，只在她担心的那位自己也在台上时（`WR-swap-alone`）：单人换角色，新来的脸上什么也不带，换回来原来那位接着。但「这会儿别玩闹」不看在前的是谁：`MoodView.worryHush`（`WorryState.hush`，只算用户的）给每一位，`worryHolds` / `worrySerious` 连它一起看；要画在脸上、写进话里的只看 `worry`（变异 `WF-*`，测试 `tests/worry-other-in-front.test.ts`）。`worry-words.ts`：担心、急时心情行的主感受写成「担心」；你说没事了以后加一句事实（不是你的错，她没有开玩笑的心思）；今晚真伤到过的，后来一句轻的、别人的一句都不盖掉它；旁边的人说的那一轮不加。时刻的原因会进提示词，只能写她怎么了，不能写用户说过什么（变异 `WR-reason`）。 一句话先判断、后认出是旁边的人说的，她的着急会换到那个人身上（`feel({ kind: 'guest' })`，2026-12-28）；当时动过的心情数值不退。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned mood`：只跑这部分相关的测试。
- 最重要的几个：
  - `tests/mood-gates.test.ts`（第 4f 步新增，14 项。搬家前 53 个变异原来有 22 个没有测试抓，补上后全被抓；搬家后 56 个也全被抓，见 `docs/claude/2026-11-16-wiring-step-4f.md`）
  - `tests/wiring-golden.test.mjs`（`moodPublish` 一节）、`tests/initiative-gates.test.ts`（时机认领）
  - `tests/mood-gate-unanswered-param.test.ts`、`tests/sleep-entry-ready.test.ts`、`tests/r34-main-integration.test.ts`
  - `docs/mood/` 里各设计对应的测试，按文件名找（`blush`、`fatigue`、`reaction`、`touch`、`her-needs`、`tears`）

## 6. 改的时候小心

- **新行为先登记再开工**（I-306）：`shared/mood/links/` 里填一条（读哪几个数、写回哪几个、为什么不），读的要带走应用接线的探针。`tests/mood-links.test.ts` 守着；没登记的行为文件夹或小窗口行为文件会让它失败。
- **说清读写闭环。** 每个和心情有关的改动，都要写清它读哪些激素和心情数值、做出什么行为、写回什么。没有写回的，要说明为什么。
- **B 和 M 不是遗留。** 新的感受先看激素能不能表达；不能，才照 B、M 的样子加心情数值，写清什么让它升、什么让它降、和哪些激素互相影响。
- **心情发布的顺序表在 main.ts 里给。** 加一步要放对位置，金标准会跟着变，要逐行解释。
- **`companionCanExpress()` 的每个条件都单独有测试。** 加条件要加测试；去掉一个条件，她可能在你打字或她说话时自己动。
- **心情宿主是核心，不能被隔离关掉**（接线计划第三节）。反应、调整员、触摸、红晕校准这些单位可以。
- **姿势、手势、表情是独立通道**，心情只发布视图，不改 PMX/VMD 字节。
- **心情的体验记录带全部数值（I-179）。** `journal-change.ts` 组装每条心情变化：D/O/E/N/C 前后值，加 B、M 前后值、A、F、困倦阶段（都是读出来的，没读到就不写），聊天引起的带回合编号（只有编号）。形状和校验在 `shared/mood/journal-state.ts`；每 5 分钟的 `mood-snapshot` 在 `electron/memory/journal/mood-snapshots.ts`。加新的心情数值要同时进这里的 `MoodAux`/`MoodNow`，否则对照时看不到它。读法：`node scripts/experience/mood-timeline.mjs`（`docs/claude/2026-11-22-i179-mood-timeline.md`）。委屈 H（I-263，开关默认关）同样带上前后值和种类 `cross`/`sad`，快照只在看得出来时带；**缘由文字不进记录**（可能有用户的事）。

## 7. 和 Claude 有关的地方

- **2-4 新的反应方式**（I-037，默认开）：每条消息后，一个常驻的 haiku 进程判断 0～2 个反应。"准备好"按启动 4 秒算。文件 `electron/mood/reactions/wiring.ts`。
- **2-4a 求助信息卡的危险判断**（I-117）：搭在 2-4 那一次调用上，多一个封闭字段。坏了只当没有，不丢反应；别的栏坏了，它也照样算。她在全屏里、睡着、收起来时反应不问，它照样问（`shared/behaviors/reactions/quiet.ts` 的 `dangerQuiet`）；新的一句来了，前一句的它问完、读完（`electron/mood/reactions/danger-watch.ts`）。待命进程一次只接一问，都从 `warm-queue.ts` 排队，别直接调 `warm.ask`；空出来先问最新的一句，排队时各自的时间不走。答案有四个词，`acted` 是「已经做了、正在做」。**每条消息都要有一个结局，只有一个**（2026-12-27）：读到了，或者 null（没读成，不管为什么）；加新的提前返回时记得 `danger.lost(id)`，安全那边靠它退回宽网。同一条消息后来变长了，由安全那边来请再读一次整段（`electron/mood/reactions/reread.ts`）：只问危险，不进反应、心情和记录，次数照算；结果不走 `answer`，直接回给请它的那边。换了角色，答案照样算（危险是用户的），脸和心情不动。记录 `docs/claude/2026-12-26-danger-judge-alone.md`。 接口的类型在 `electron/mood/reactions/host-ports.ts`；安全那边放过的话由 `ReactionSafetyPort.before` 交过来，保证【最近聊过】里有（`shared/foundation/proactive-context.ts` 的 `withRows`）。
  - 只说「想死」时另有第二问（`more-ask.ts`，提示词在 `shared/safety/more-field.ts`）：单独起一个进程，只问最近的话里还有没有别的迹象，算进每天的次数。她回这一句的第一个字出来以后才起（最多等 3 秒）。压不压由安全那边定（`electron/safety/README.md`）。换了角色、要连着前一位那句一起看的，也走这里（`elsewhere`，她刚说的那一句由 `herLine` 端口给）：绝不能放进待命的进程，它还要记后一位的心情账。
- **2-5 心情调整员**（I-027，默认关）：一批消息后，单次 haiku 小幅调整 D/O/E/N/C 五个数（每个数、每小时、每次都有上限，`shared/behaviors/mood-judge/choose.ts`），每天的调用次数也有上限。只发类别、数字和你那句话（截短）；I-205 起还有最近几句聊天（和内心循环同一块，只当资料，反应判定员和停停说说同样）。
- **7-3 尾注标记**：她回复后面的内部状态块（心情反应、手势等）由聊天模型按说明写出，`electron/mood/mood-chat.ts` 的 `MoodReplyProtocol` 读。写漏、写错，心情就不更新。
- 换大脑时，2-4、2-5 要换成能答 JSON 的小模型（2-4 没有常驻进程时退回单次调用）；7-3 要聊天模型能可靠写出这些块。逐条见 `handbook/brain-interface.md`。

## 被你碰、陪着你（I-306，2026-12-22）

- 点、拉解一点无聊（每小时有上限）（她被碰后开不开口不受它影响）；一起看、听、通话时无聊照原来的快慢涨（定好的，别改）；看完一起看、她自己的事、小窗被甩是小事件（`shared/foundation/mood-moments.ts`）；回来按离开长短给。规则在 `company.ts`（每秒跟着 tick 读一次陪伴状态，读心情时不去问感知）和 `shared/behaviors/touch-response/` 的 `boredom.ts`、`fling.ts`。测试 `tests/mood-together.test.ts`；变异 `TG*`。记录 `docs/claude/2026-12-22-mood-together.md`。

## 台上每一位都有活着的心情（I-209 第 2 步，2026-11-24）

- **她的视图也写明上下文（2026-12-21，c614 复查）**：令牌（这次上台用）、对话标识、修订号，由 `StageMoods` 盖；没有这三样她的页面一概不收。`stage-touch.ts` 用同一个 `inputOf` 判断触摸，她的上下文变了或下台就结束；接线用 `stageMoodPages`。测试 `tests/stage-other-touch-context.test.ts`；变异 `c614-stage-*`。
- `stage-moods.ts` 的 `StageMoods`（`companion.stageMoods`）：全屏台上除了当前那位以外，每一位的心情每秒按在线走（隔太久按离线走），她的事件和心情抬升也按在线算（`MoodHost.setStageSource`）。第一次上台没有心情时按她卡上的模板建一份（`MoodHost.ensure`）。
- `MoodHost.liveOf(id)` 读她的心情（不发布）；`chatContext({ characterId })` 是她那一轮的心情一行。当前那位照旧是 `get()` 和窗口那一套。
- `onView` 是第 3 步每人独立界面的口子，现在没人接。记录 `docs/claude/2026-11-24-i209-step2.md`。

## 电脑的钟被拨（c641，2026-12-25）

- 她的时间都是墙上钟的时间（要存盘、要和别处存盘的时间比）。`electron/mood/mood-clock.ts` 每次读钟都和「开机到现在」核对（算上睡眠，改钟动不了它）：两边差出 10 秒以上就是有人拨了钟，她记的每个时间跟着挪同样多，往回往前都一样。睡一夜两边都走，照常算过了一夜。
- **往 `MoodState` 加一个时间，就要加进 `shared/foundation/mood-clock.ts`**；在心情宿主里另记一个时间，就要加进 `MoodHost.clockMoved`。自己记着时间、又和她的时间比的部分，用 `mood.onClockMoved(它)` 跟着挪；手里只有一个以前记下的时间，比之前先过 `mood.asOf(at)`。
- **一处通知，每个时间只挪一次**（646/647，2026-12-25）：只有 `MoodClock` 认得出拨钟；`MoodHost.clockMoved` 挪她自己的，再告诉跟着的几位（`companion.ts`：她自己的事、小需要、余额；`mood-wiring.ts` 的 `attachMood`：开口的闸、内心循环主机、用户在不在；`impulse/wiring.ts`：想不想开口）。内心循环主机再告诉开口的选择和她的时刻，时刻再告诉等回话、闹钟和那份清单。下面的几位不自己登记，不然会挪两遍。
- **跟着挪的部分，读钟也要读 `mood.clock`**：读它的那一下先通知、后给出新时间。自己读 `Date.now()` 的，可能先看到新钟点、按「钟倒退了」自己猜着挪一次，再被通知挪第二次。
- **不挪的**：约好的钟点（提醒、她的闹钟）；认领说话次数时记下的时间（还给心情时过一次 `asOf`，已经挪过的不能再过）；聊天存档的时间（那是编号）；写给日记和开发者看的。对照测试 `tests/helpers/clock-twin.ts` 里的 `STAYS` 列着，别的时间漏挪、多挪都会红。
- 关着的时候拨的钟认不出来：存盘的时间在「以后」就当刚存；往前拨仍算她等了那么久。
- 卡的数（基线等）只在读进来时检查一次（`validateMoodParameters`：心情文件、心情面板、角色卡都过它），后面的计算和脸不再各自检查。
- 测试 `tests/mood-clock.test.ts`、`tests/audit-c646-648-clock.test.ts`；变异 `CLOCK-*`、`C646-*`、`BASELINE-FINITE`。记录 `docs/claude/2026-12-24-review-c641-mood.md`、`docs/claude/2026-12-25-audit-c646-648-clock.md`。

## 存盘：写得进去的，一定读得回来（2026-12-25）

- `mood-file.ts`（`MoodFile`）写和读 `mood-state.json`，规矩在 `shared/foundation/mood-saved.ts`：数越界取最近的，没有的字段当新的，真读不出来的只算那一位，别的照常；第一次盖掉以前把原文件抄成 `.unreadable-<时间>`，抄不成就不写。哪一位的心情因此从头开始，她的视图带 `startedOver`，控制窗口「心情与反应」里写一句（不弹窗、不进小窗）。拨钟时摸她的那一下也跟着挪（`touch/brain.ts` 的 `clockMoved`）。疲倦（`fatigue-host.ts`）同一套。
- **往 `MoodState` 加一个字段，就要在 `mood-saved.ts` 读回来**，清单的上限用 `MOOD_KEPT`，写的那头和读的那头同一个数。别在读的时候写比写的那头更严的界限。
- 整份不是心情文件（截断、别的版本）：不动它，这次只留在内存，界面上说没存。
- 测试 `tests/readings-mood-saved.test.ts`、`tests/readings-saved-stores.test.ts`；变异 `SAVED-*`。记录 `docs/claude/2026-12-25-readings-moodfile.md`。

## 起因、想念的减轻、回来（c651，2026-12-25）

- **没有事就没有起因**：`MoodSnapshot.reason` 由 `shared/foundation/mood-reason.ts` 给，没有事、或那件事带来的已经淡掉（这张卡最慢的那个数过了三个半衰期，默认两小时）就是空字符串。读它的地方空着就不带这半句，**不要再定一个表示"没事"的词去比**。
- **想念 M 和它的减轻**在 `shared/foundation/mood-longing.ts`：减轻从 100 往下扣（不从总钟点里扣），到顶以后按每小时涨的速度慢慢还回去。
- **每次回来是单独一次**：`back` 的编号不带离开多久、不带"谁看见的"；同一次回来被看见两遍，由这一家的冷却挡住。
- **台上另一位的视图**也走 `MoodViewScope.stamp`，当前这位的下一个视图一定跳到它后面。
- 睡着时照旧给开口时机、由认领那一步收成安静、次数退回（`docs/claude/2026-11-04-quiet-when-asleep.md`），不要改成不给。
- 测试 `tests/audit-c651-mood.test.ts`；变异 `C651-*`。记录 `docs/claude/2026-12-25-audit-c649-651-mood.md`。
