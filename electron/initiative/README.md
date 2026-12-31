# 她主动做的事（initiative）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

她自己开口、自己找你的那些事。包括：内心循环（后台定期判断她要不要说话或做个小动作）、冲动（她"想找你"的劲儿）、看一眼和听一下（需要时看一眼摄像头或屏幕，给一句话）、她自己看一眼、猜拳、喂食后的那句话、带我去（打开控制窗口的一页）、她的文件夹和留给你的东西、牵手、拉钩、击掌、递东西、我们的小东西、特别的日子（日子的判断在记忆部分，她的台词在这里），以及 R20 代办提议（默认关），和 I-188 她认出的时刻（深夜还在用电脑、一起看时屏幕上出了事、约好的提醒到点、从全屏程序出来、今天第一次见、离开座位回来、她困得快睡着：本机认出，再作为信息告诉她；I-203：她回复里的亲抱被拉开或够不到时马上那一轮，`close-cut`，不算她的自主行为、没有冷却、每次打断最多一轮）。

用户感觉到的是：她有时候自己开口。她开口前要先过同一个关口（见第 4 节）：你在打字、在聊天、她在说话或睡着时，她不开口。

## 2. 文件在哪

- 三个文件夹：`electron/initiative/`、`shared/initiative/`、`src/initiative/`。
- 公开页（别的部分只能从这里 import）：
  - `electron/initiative/index.ts`（导出 `createInnerLoopHost`、`ProactiveSpeechGate`、`HerFolderHost`、`RpsHost`、`TakeMeThere`、`R20ProactiveOffers` 等）
  - `shared/initiative/index.ts`（导出词表和类型，如 `RPS_HANDS`、`HER_FOLDER_ACTIONS`、`INNER_LOOP_ACTIONS`、`TAKE_ME_THERE`）
  - `src/initiative/index.ts`（导出 `RpsOverlay`、`GiveOverlay`、`HandsOverlay`、`HerFolderPanel`、`InnerLoopSection` 等）
- 接线：`electron/wiring/initiative-wiring.ts`，入口 `wireInitiative(given)`。它返回 `early()`（启动时开始她自己看的计时）、`register(ipc)`（处理函数）和 `provides`（三个函数）。按功能拆成四个文件（2026-11-17，`docs/claude/2026-11-17-split-initiative-memory-wiring.md`），改一个功能只读一个：
  - `initiative-wiring.ts`：`InitiativeNeeds`、主动发言的那一道关、数据地图登记、认领链 `CUE_CHAIN`、取消和确认她的主动句、全部处理函数（`register`）；
  - `initiative-look-wiring.ts`：I-040 看一眼听一下（`senseRouter`）、I-085 她想看才看（`selfLook`）；
  - `initiative-together-wiring.ts`：猜拳、喂食那句话、带我去、她的文件夹和留给你的、特别的日子、递东西、牵手（2026-11-25：全屏里她正凑近、亲抱时不开始新的伸手；她写的亲抱走过来时她伸出的手先收回。2026-12-05 I-279 起这两条和猜拳、递东西、走路时能不能伸手都由 `shared/behaviors/body-hold/` 的一张表管，`closeOn` / `armsOn` / `dropHand` 已删；伸手、猜拳、递东西开始前问 `bodyHold()`（`electron/wiring/body-hold-wiring.ts`），`docs/claude/2026-11-25-close-moments-1626.md`；带我去的去处在 `shared/initiative/take-me-there*.ts`；新页面、新开关要登记，测试 `tests/take-me-there-coverage.test.ts` 会拦；I-173：手册里每一项要么通道能改、要么你的 Claude（`open_control_page {"item"}`）和她两边都带得到，`shared/initiative/take-me-there-items.ts` 给出那一页和要闪的元素，`tests/i173-reachable-options.test.ts` 会拦；见 handbook/how-we-work.md）；
  - `initiative-inner-loop-wiring.ts`：内心循环、松绑她的冲动、R20 提议（关着）；
  - `initiative-moments-wiring.ts`（I-188）：她认出的时刻读什么、往哪报；时钟里 `moments?.tick()` 排在开场选择的 tick 前面；聊天这一轮把你的话交给 `momentsChatTurn`（提醒；I-189 起也带本机姿势给的资料：点头回答的说明、画面里好像还有一个人、你问时的久坐数字）。I-189 的瘫坐、盯屏、久坐经主机的 `pose` 接口进来（`electron/wiring/senses-pose-uses-wiring.ts` 的 `poseUses.moment`），排在别的时刻后面，过同一道总闸。逻辑在 `electron/initiative/moments/`（主机、两个小存储）和 `shared/behaviors/moments/`（认出、作息、时间解析、给她的那句事实、旋钮）。
- 别的部分读的状态是模块级活绑定（`proactiveSpeechGate`、`moodCueOwner`、`innerLoopHost`、`impulse`、`rps`、`herFolder`、`keepsake`、`ownTime`、`give`、`hands` 等）。功能文件里造的由 `initiative-wiring.ts` 原样转出，main.ts 和别的部分只从这一个文件拿，名字不变。
- 不在这里的：`companionCanExpress` 和心情发布本身在心情的接线 `electron/wiring/mood-wiring.ts`（第 4f 步搬走；主动经 needs 读前者，只接手后者的认领）。留在 `electron/main.ts` 的：聊天一轮的处理、ready 链 / 时钟 / 退出三个顺序表。体验记录和应用会话归记忆，不归主动。

## 3. 从哪进、谁调用它

- **自己记着时刻的部分要跟着拨钟挪（2026-12-25）**：暗号、半个暗号、递东西、猜拳、带我去、她的文件夹、刚喂过什么、牵手拉钩、她自己的时间，都读她的钟（`mood.clock`），被拨时由 `initiative-together-wiring.ts` 的 `togetherClockMoved` 通知各自的 `clockMoved`。这几处新记一个拿来和现在比的时间，要加进它的 `clockMoved`；日历上的日期不挪。记录 `docs/claude/2026-12-25-night-clock.md`。
- main.ts 在感知的 `cameraLookJournal` 之后调用 `wireInitiative(...)`，随后调用 `early()`（启动她自己看的计时）。
- 带我去（`take-me-there.ts`）：选项 `characterName()` 每一轮读当前角色的名字（去掉语言标记），「让<她的名字>看屏幕」和「让你/让她」一样算请求；名字不写在源码里，传进 `matchTakeMeThere(text, name)`。
- `initiative.register(partIpc('initiative'))` 放在录制器里，原来 `herFolder.register` 的位置。注册的有：带我去、她的文件夹、牵手、我们的小东西、内心循环开关、R20 三个、猜拳三个、喂食、看一眼那句、确认看一眼的那句。
- `provides` 交回三个函数：`initR20ProactiveOffers`（ready 链里 startMemory 的一步）、`claimMoodCue`（每次心情发布时问一次）、`cancelProactiveVision`（聊天一轮时取消外面还没说的主动句）。
- 1 秒时钟读 `innerLoopHost`、`impulse`、`rps`、`moodCueOwner`；退出时停掉十个东西（`selfLook` 例外，见第 6 节）。

## 4. 它守着的规矩

- **她先开口前先看看坐在那儿的是谁（2026-12-25，用户点头）**：只用已经开着的认人（`voiceSpeakerFor`，拿不准、关着、出错都算用户；不为它开摄像头）。别人坐着时：她自己的话不开口、先留着等用户（碰她、一起听的停顿点这类直接退回）；认出的时刻和台上的闹钟等着；用户定的提醒照响一次、不带内容，仍是待说状态，用户回来再连内容说一次；这次调用的提示词里只有角色卡、时间和那一刻。测试 `tests/audit-c634-alarms.test.ts`，变异 `visitor-*`（initiative）。
- **内心循环自己想说的（含被摸、递东西、提醒休息）提示词里带最近的聊天和"只写说出口的话"（I-178，2026-11-22）**：只在她这次可以开口时带；读取在 `inner-loop/context.ts` 的 `recentChat`，块来自大脑部分的 `proactiveChatReader`；猜拳和代办提议只加那一句。测试：`tests/i178-proactive-context.test.ts`。
- **内心循环的几个文件（2026-12-25 拆分，行为不变）**：引擎 `inner-loop/inner-loop.ts`（接不接、问一次、拿回答怎么办）；它向外面要什么 `inner-loop/ports.ts`；两次调用隔多久 `inner-loop/pace.ts`；时限和小零件 `inner-loop/engine-helpers.ts`。给模型写的话在 `shared/initiative/inner-loop.ts`，读回答在 `inner-loop-answer.ts`，安静时段在 `inner-loop-quiet.ts`，开发者诊断在 `inner-loop-diagnostic.ts`。
- **「允许记录」关着时开的一局猜拳，永远不记**（2026-12-25，`docs/claude/2026-12-25-privacy-promises.md`）：开局时开着、一直没断过，才记。中途关了，后面几拳也不再用记下的习惯；关着时写日记不读猜拳记录。
- **她提着心的时候不起头（I-313，`serious.ts`）**：你有危险、和刚没事惦记还重的那一阵，邀你玩、递东西、纪念、代办、屏幕、正在放的、她自己想找你（`impulse/wiring.ts`）、她认出的时刻（`moments/host.ts` 的 `isOwnKind`）、你的计划和最近的事当话头、凑到镜头前（`staysBack`），一条都不开始。她还能对你说话，你定的提醒、你点过的、她自己定的回来看看照旧。加新的主动话头时，问一句 `seriousNow`。测试 `tests/worry-starts-nothing.test.ts`，变异 `WS-*`。
- **她认出的时刻只给信息，不替她设计反应**（I-188）：每个时刻先过一道总闸 `momentGate`（开关、打字、通话或开会、睡着、没露面、不在），再要一次说话机会（说话间隔和每小时次数照旧；约好的提醒只看硬状态），开场选择交给内心循环（focus `moment`，掷互动余额，提醒除外），同一道主动开口的关。一条提醒只说一次（说出口才记成已提醒，重启也不复活）；屏幕上的事只在一起看开着时读。测试：`tests/i188-moments.test.ts`、`tests/i188-reminder-parse.test.ts`、`tests/i188-screen-events.test.ts`；变异 `i188-*`。读提醒的话（`shared/behaviors/moments/reminder-*.ts`，纯函数）：引号只由 `reminder-quotes.ts` 一个扫描器认，每句取消过同一个判断（`reminder-parse.ts` 的 `setAside`）；一条消息可以既取消又新建（`{ kind: 'cancel', also, about }`），`chatTurn` 先按 `about` 撤、再记新的。测试 `tests/reminder-*.test.ts`，变异 `reminder-*`；来龙去脉 `docs/claude/2026-12-19-reminder-cancel-target.md`。**记错、漏记、记两遍（2026-12-26，`docs/claude/2026-12-26-reminders.md`，测试 `tests/reminders-1226.test.ts`，变异 `REM1226-*`）**：时长和「提前多久」在 `shared/behaviors/moments/reminder-span.ts`，读不全就记 unclear；几条在等、没点名，只取消她刚答应的那条；像是要取消又读不出的，给一句没取消的事实；回复没成、原样重发的换掉上一条（`moments/sent-again.ts`）。认出时刻的那一半搬到 `moments/moment-recognise.ts`。「叫我 / 喊我」是请到点叫、还是在说怎么称呼，只在 `call-me.ts` 一处判（打字、语音、取消她闹钟三条路都用它）：不是请求的整句先抹掉，判不准就不当；考题 `tests/fixtures/call-me-exam.ts`，变异 `CALL-*`。**话里说了钟点或日子时按时间找（2026-12-25）**：`shared/behaviors/moments/said-when.ts` 读时间（用户提醒和她的闹钟同一个判断），`moments/timed-target.ts`、`alarm-by-time.ts` 挑；对得上正好一条才取消，几条、零条、名字和时间对不上都一条不取消并说明事实。没说时间的照旧。考题 `tests/fixtures/cancel-time-exam.ts`，记录 `docs/claude/2026-12-25-cancel-by-time.md`。**没说是谁的「把八点的闹钟取消」**：她自己的闹钟没有一条对得上、用户的提醒里正好一条对得上时间，就取消那一条并告诉她哪条（`moments/alarm-word-cancel.ts`；记录 `docs/claude/2026-12-25-small-alarm.md`，测试 `tests/alarm-word-cancel.test.ts`，变异 `ALARMWORD-*`）。
- **页面上的一次性提醒**（2026-12-30，`moments/reminder-page.ts`）：和重复的列在同一段（「你让她提醒的事」），停掉走聊天里取消的同一条路，时间过了不假装恢复。
- **重复的提醒与让小模型来听（I-317，2026-12-28，`docs/claude/2026-12-28-reminder-by-ear.md`）**：开着早期功能 `reminder-by-ear` 时，用户提到提醒的那句话（只算自己打的、说的字）连同记着的提醒清单交给一次 haiku 调用（`moments/by-ear/`），它交回记、跳过今天、整条停、改或缺什么，应用核对后照做，只能动它看得到编号的那几条；整句读得完的单次（「十分钟后提醒我喝水」）仍本机直接记。她回复下面有一行小字带「撤销」。规矩存 `reminder-repeats.json`（`moments/reminder-repeats.ts`），`reminders.json` 里只放下一次；同一天不说两遍、关机几天只补最近一次。关着时和没有这个功能一样（认词读法只认单次和取消）。测试 `tests/reminder-ear*.test.ts`、`tests/reminder-repeat*.test.ts`。模型回的结果应用层再拦一道（：话里没这个意思的停改不做，一个回答做不全就整个不做只反问）。「允许记录」关着时小模型不听；老读法没动任何提醒、而话和提醒有关时，她这一轮得到一条事实（`by-ear/deaf.ts`：没取消、还会响什么、怎么说能取消）。换一位角色再要同一条每天或每周的，认作早就记着；「明天那次」「周五那次」只停那一天（规矩的 `skips`，列表里可恢复）；反问开着时说的新提醒照常记；两位各记一份、清单和页面里是一行，停、跳过、改时间一起动；跳过或挪走的那天看得见、能说回来（`moments/reminder-days.ts`）（`docs/claude/2026-12-29-reminders-three.md`）。
- **同一时刻、同样的话只说一次（2026-12-29，`docs/claude/2026-12-29-reminders-twins.md`）**：两个角色各记了一条时一分钟以内、字一样的提醒，台上那位说一次，另一条一起算说过（`ReminderStore.alike`）；旁边有别人、只响不说时也只响一次。
- **提醒只能记和撤，不能改时间（2026-12-26）**：叫她改时，那一轮只告诉她「没有改动」和还记着哪些。
- **Claude 用不了时，用户定的提醒照响（2026-12-25，`inner-loop/reminder-anyway.ts`、`shared/behaviors/moments/plain-reminder.ts`，`docs/claude/2026-12-25-night-limit.md`）**：这会儿问不得（断着，且那种原因的等待还没过）就不问 Claude，直接说本机拼的一句事实（到点了 / 晚了多久，加用户自己的原话）；问了没答上来或 18 秒没回，当场换成这一句（太长的下一次试时说）。别人坐着只说"有个提醒到点了"，仍算没说。只管用户的提醒，她自己的话照旧等 Claude 回来。措辞待用户定。测试 `tests/reminder-while-claude-is-out.test.ts`，变异 `limit-reminder-*`。
- **提醒文件写不进去时不丢（2026-12-29，`electron/foundation/saved-file.ts`，`docs/claude/2026-12-29-reminders-kept.md`）**：两份提醒文件写失败后隔一会儿再写，退出时补一次，删角色前先写掉；没写成之前她那一轮知道"还不能算记下"。
- **用户定的提醒，时钟怎么动、开关怎么关都到点说一次（2026-12-26，`docs/claude/2026-12-26-reminder-clock.md`）**：时钟调快后从哪儿起算晚，存在提醒自己身上（`lateFrom`），重启不丢；时钟拨回到点之前，还没上屏的那句收回、到点再说，已经上屏的算说过（`MomentHost.stands` 一处判）。「让她自己决定做什么」关着时只放用户定的提醒，用本机现成的句子，不问 Claude、不记给心情小判断；她自己的话、闹钟、问候照旧一样都不出。「暂停自动表现」照旧连提醒一起停。测试 `tests/reminder-clock-changes.test.ts`、`tests/reminder-switch-off.test.ts`，变异 `reminder-clock-*`、`reminder-off-*`、`reminder-late-start-kept`。
- **说出口前再问一次那件事还在不在（2026-12-25，c647）**：`moments/still-there.ts`。提醒取消、闹钟关掉、一起看停了，正在想的那句不要了，已经递给窗口还没确认的收回（`MomentHost.stands`）。被用户打字、发消息打断不算她"说过一次没说成"（`done` 的 `cut`；台上的 `dropped`、`busy` 同样）。等过一阵的时刻按现在算几点，或说明是几分钟前注意到的；客人在时不提用户多久没和她说话。她的闹钟在等的事件在 `moments/alarm-events.ts`。测试 `tests/c647-moments.test.ts`，变异 `c647-*`。
- **睡过又起不算熬夜，出全屏一次不漏，看片时提醒照响（2026-12-26，`docs/claude/2026-12-26-moments.md`）**：`bedtime.ts` 的 `wokeAgain` 管「记作息」和「深夜还在用」两处：3 小时没人之后、02:00 以后（或正好从平时睡的点开始不在）又碰电脑，是睡过了；`sleptLate` 管「昨晚晚睡」那半句，还没睡的不说。`fullscreen-back` 事件由主机在每次出全屏时发给她的闹钟，不看冷却和手上有没有事；30 分钟从真的告诉她那一刻算。`filmPlaying` 只给用户自己定的提醒用：前台是视频、画面在变，光凭没碰键鼠不算不在。
- **没问成不等于她不说（2026-12-26）**：「今天第一次见」那一次调用没跑成（没网、超时、窗口没收下），过几分钟再问（`moments/first-again.ts`，等的时候不占时刻的位子，说话间隔照旧），连第一次最多 3 次、90 分钟后放下；她自己决定不说、用户先开了口或先碰了她，就算过了。等的时候她自己说过一句（别的招呼、别的时刻），这次也放下。手上留着话时不再生成「回来了」时刻。你让记的提醒归你：到点时由那时在桌面上的那位告诉你，事实里写明你当时是对谁说的，取消也认（她们自己的闹钟照旧各归各的；每个角色名下的上限照旧，删掉那个角色时记在它名下的一起进回收站）。测试 `tests/moments-lost-1226.test.ts`，变异 `moments-first-tries`，记录 `docs/claude/2026-12-26-read-2-moments.md`。
- **「她的一天」搭内心循环那一次调用的车，不加调用（I-287 第 1 步，2026-12-10，总开关 `HER_DAY_KNOBS.live.writing` 默认关）**：内心循环不认识「她的一天」，只认一个"来源"（`inner-loop/her-day.ts` 的 `InnerLoopDaySource`，由 `initiative-inner-loop-wiring.ts` 从记忆部分接进来，本部分不引用记忆）。规矩：
  - 发出调用前问来源要一段文字（`begin`，最多等 `live.beginWaitMs`，等不到这次就不带）；没有来源、或来源没给东西时，提示词和回答的解析与原来逐字节相同。
  - 带了的时候，回答里的 `day` / `away` 先拿出来，剩下的照原样解析；**原有决定有效**才把这两个字段交给来源（`settle`）。决定作废，她写的一天也不存。
  - 调用被打断而取消（用户说话、换角色、应用退出、来源答得太慢没赶上）时告诉来源（`cancelled`）：这不算"问过一次没写成"。失败、超时、作废不告诉，照算。
  - 来源那边抛错、卡住，都不改变内心循环做什么。
  - 测试：`tests/her-day-inner-loop-engine.test.ts`、`tests/her-day-inner-loop-chain.test.ts`；变异 `H-day-loop-*`、`H-day-begin-*`、`H-day-prompt-off`（`scripts/dev/mutations/memory.json`）。
- **半个暗号（早开登记 `half-gesture`，默认关，2026-12-23）**：她回复里写一个看不见的记号，就把手伸出来等你合上；离开半小时以上回来，先举同一只手、不说话（`hands/half.ts` 决定，`HandsHost.offerHalf` 伸手，`electron/wiring/half-gesture-handle-wiring.ts` 是别处问它的唯一入口）。她用手迎的那一次，开场那句和「回到座位」先问 `halfGesture.met()` 不另说。没接到的从不记。你们的动作存在手势账本的 `ours` 里，跟着「允许记录」和「我们的小东西」走。
- **击掌由她在回复里自己写（I-309，2026-12-25）**：以前程序拿词表认「你说做完了」就替她抬手，词表拿掉了。你的原话照常给她，她写 `⟪high-five⟫`，回复说完 1.2 秒后抬手（`HandsHost.turnLine` 给她那一行，`HandsHost.replyDone` 收记号，字在 `shared/behaviors/hands/high-five.ts`）。她写的不受次数、间隔、几率和「用户在忙」影响；身体被别的事占着就等它，最多 10 秒，过了记一行、下一轮告诉她一次；击上了也告诉她一次，没碰从不提。猜拳后的击掌照旧由程序按心情定。
- **没人接的话只算在问了回应的那句上（I-306 第 4 包，2026-12-22）**：她先开口、5 分钟没人接，会小失落一下（D−1 C+1）。不要回应的话（提醒、闹铃、看屏幕的一句、文件夹里的回话、碰她后的应声、亲抱被打断那一句）不扣，但照样记成一句没接的话（下一句隔三倍久，用户定的 I-039），清单在 `shared/behaviors/impulse/answered.ts`；不打字的回应（牵手、击掌、拉钩、接过递的东西、挥手）和打字一样算接了。等你回答（I-304）到点她选了不说，记同一种小失落（共用冷却）。测试 `tests/i306-own-lines-fair.test.ts`，变异 `i306-*`。
- **主动说话都过同一个关口**（`ProactiveSpeechGate`）。她睡着时，还没说出口的那句会被丢掉，不补发（T-209）。测试：`tests/initiative-gates.test.ts`。
- **递东西没有写死的次数**（2026-12-22，原来一天 3 次、间隔 75 分钟）：她有多想再递（`giveWillingness`：今天递得越多越淡、过一阵回来、心情和亲近能挪动）超过上次递完时抽的那道线才递。抽一次而不是每次开口掷一次，聊得多不会刷出一堆。只收她自己起的念头（`peek`），你喂她、你做的事不受它限制。旋钮 `shared/behaviors/give/knobs.ts` 的 `willing`；测试 `tests/give-willing.test.ts`，变异 `I086-soft-limit-*`。
- **一个心情时机只归一个部分认领**：先问手（她的小动作可能变成伸手），手拿了就不再问；再问开口（六个认领者）。谁拿了，记给时钟。测试：`tests/initiative-gates.test.ts`；金标准 `order.cueChain` 钉住这两步。
- **猜拳：答应那一轮告诉她事实，第一手提前定好；她的台词都要朗读；气泡不挡按钮（待复验）**：①答应那一轮的私有上下文（`rpsChatContext`，中英两版）只写事实：这句话说完游戏马上开始，身边会出现三个按钮、用户点按钮出拳、三局两胜；并且"你第一次要出的是X，用户还没出拳时就已经定下了"。第一手在答应那一轮、用户出拳之前抽好（`RpsHost.sealFirst`，同一个 `chooseRpsHand`），交给开局（`RpsMatchOptions.first`），第一局封存的正是它，所以她说的一定是真的；之后几局照旧。主进程的第二条路（haiku 事后判断是在叫她玩）她回复时没有这条上下文，没覆盖。②她在游戏里说的每一句都读出来：小窗照旧走平常的气泡和朗读；全屏 Unbound 里页面没有朗读，以前只画一个本页的气泡、什么都不读（这就是 16:28 结尾那句没读的原因）。现在主进程把每一句当成「她自己的一句话」放进她的气泡（有读出来的凭据），再让桌宠窗口按"读的就是显示的"读（`electron/unbound/game-line.ts` `GameLineRelay`，接线 `unbound-games-wiring.ts createGameLines`；桌宠窗口走 `held-lines.ts` 的 `game` 分支，只读、不进她的历史）。③没读出来的每一句写一行体验记录（`rps` 的 `line-unread`，原因是封闭的词：聊天或打字占着窗口、朗读关着、朗读出了错、她的气泡没露出来；从不记台词）。④她的聊天气泡不会盖住按钮和比分（`src/initiative/rps-layout.ts`，按钮在她抬起的手旁边，气泡压上来时按钮挪到最近的空地，不抖动）。小窗里没找到没朗读的代码原因（只在聊天占着窗口、你在打字、朗读关着、朗读出错时才不读），以后看体验记录的 `line-unread`。测试 `tests/rps-1628.test.ts`，变异 `R1628-*`。
- **次数、冷却、互动余额**（I-010）：开口、冲动、猜拳都先问余额；没说出口的时机，退回次数和余额。测试：`tests/initiative-gates.test.ts`。
- **取消要分清**：用户发消息时，外面还没说的主动句要取消；只是打字时，纪念邀请不取消。她的内心句只能由宠物窗口确认。测试：`tests/initiative-gates.test.ts`、`tests/user-profile-chat-wiring.test.ts`。
- **她的文件夹**：写文件只经她的文件夹的主机；文件夹关着就不写；状态文件留在配置里。测试：`tests/initiative-gates.test.ts`、`tests/her-folder.test.ts`。
- **她的文件夹和猜拳：做过的、没做成的事作为事实交给她**（2026-12-26，`docs/claude/2026-12-26-read2-folder.md`）：超过 `HER_FOLDER_READ_CHARS`（12000 字）的文件她这一轮只看得到开头，并且被告知；她的文件块永远不能整篇换掉这样长的文件，也不改不是 UTF-8 的文件（`her-folder/store.ts`）。没写成的下一轮告诉她一次（`her-folder/missed.ts`，只在内存），回复下面出小条。猜拳打完的结果、比分、有没有打断，下一条消息告诉她一次（`rps/last-match.ts`，只在内存，清掉记录就没了）。测试：`tests/her-folder-truth.test.ts`、`tests/rps-last-match.test.ts`。
- **她开口要一个自己的文件夹（I-247 第 1 步，开关默认关）**：控制页「她的文件夹」里的「她可以开口向你要一个自己的文件夹」开着时，有效相处满 1 天、用户闲着（她认出的时刻那道总闸，加上不是深夜（23:00–06:00）、用户不低落、不在全屏、她自己没在闹委屈（I-263，I-307：「再提一次」那一行也一样）），本机把一句事实交给她（时刻 `own-folder`，一天最多一次，直到她真问出口一次）；只有她说出口的那句说到文件夹，才在小窗她旁边出卡；只认那个窗口对那张卡的点击（回答是封闭的几个词，从不带路径）。点「好」由应用新建：位置只来自系统的桌面路径（取不到用「文档」）或系统选择框，名字只来自角色卡的显示名；只用不带 recursive 的 mkdir，同名已在就加序号，绝不接管、覆盖、删除。建好后这个角色用自己的文件夹（同一个 `HerFolderStore`，规矩和今天完全一样），没有的角色照旧用共用的；共用的不能选成某个角色自己的；A 进不了 B 的；「收回」只断开，文件夹和文件留着。点完的结果交给她一次（时刻 `own-folder-reply`，没说出口就放进下一轮聊天的那一行）。点「不用」后她不再自己提；用户聊到想让她写点、留点什么时照 I-056 再给一次那一行，她提了卡片再出现。状态在 `<profile>/her-own-folders.json`，不进角色卡导出。逻辑在 `her-folder/own.ts`、`shared/initiative/her-own-folder.ts`，接线 `electron/wiring/her-own-folder-wiring.ts`，卡片 `src/initiative/her-own-folder-card.ts`。测试 `tests/i247-own-folder.test.ts`，变异 `i247-*`；记录 `docs/claude/2026-11-27-i247-step1-she-asks-for-folder.md`。
- **她自己的时间（I-247 第 2 步，额度默认关）**：主机 `own-time/host.ts`（接线 `own-time/wiring.ts`，"什么时候做"是能换的 `own-time/when.ts`），账本 `<profile>/her-own-time.json`（跟着数据地图「给你留的东西」那一行，删角色勾选时一起进回收站）。每十分钟本机看一眼（不花钱），过了闸先把这一件、预留的单件上限和"待告诉她"写进磁盘，写不进就不调用；然后用「给你留点东西」的那次不带工具的调用（`her-folder/keepsake.ts` 的 `writeOwn`）写一封信，主机检查后放进她自己的文件夹（没有就用共用的）。账本只收这次调用自己交回的用量（`keepsake-model.ts` 的 `keepsakeCall`），从不听用量出口，所以聊天、通话和别的后台调用进不来。偶尔留一份从此只走这里：开口的选择不再起头写（`peek` 只剩 `tell`）；她标的处置只有「以后给你」的那句才等你回来后说一次。特别的日子照旧，不算额度但记进账本。打开和调大额度：控制页由主机弹窗问，内部通道 `set_setting her_own_time_quota` 要原话＋弹窗；调小、暂停、关掉都会让做到一半的那一件作废（不落盘）。她每轮聊天多一行事实（`shared/initiative/own-time-words.ts`），从账本来，新做好的只带一次。纯逻辑在 `shared/initiative/own-time.ts`，旋钮 `shared/behaviors/own-time/knobs.ts`。测试 `tests/i247-own-time.test.ts`，变异 `i247b-*`；记录 `docs/claude/2026-11-27-i247-step2-ledger-quota.md`。
- **电脑的钟被拨时，她手上的事照旧（2026-12-25，`docs/claude/2026-12-25-audit-c646-648-clock.md`）**：手上的时刻（`moments/pending.ts`）、等回话、留着的那次开口、没有钟点的闹钟，都还剩拨钟前那么久；约好的钟点还是那个钟点（拨回到之前就放下、到点再来；往前拨过了就现在说，不当场作废）。时刻主机这里只被通知一次，再往下传；谁通知谁见 `electron/mood/README.md`。闹钟听的那些事在 `moments/alarm-events.ts`。测试 `tests/audit-c646-648-clock.test.ts`；变异 `C646-*`。
- **她自己留心（闹钟）：开关在用户画像页，默认关；关着一字不加、不读、不响（I-195）**：她在回复里写 `⟪alarm|…⟫`（时间、日期、事、等他说到的词，可叠加；语法和限制在 `shared/behaviors/alarms/`，写坏的悄悄丢），记在 `reminders.json` 里（`moments/alarm-store.ts`，`by: 'her'`，和用户的提醒分开；每角色 5 个，等事的 3 天过期，各只响一次）；到点或事发生时作为 `her-alarm` 时刻走 `MomentHost` 同一条路（`moments/alarms.ts` 管开关、每轮提示词、取消的话、事件）。记号由边说边演的过滤器在所有路径里拿掉，从不漏进字。用户画像页（`src/memory/HerAlarmsSection.ts`）有开关和带取消按钮的清单；窗口到主机一个调用 `herAlarms`。记录：`docs/claude/2026-11-22-i195-her-alarms.md`；测试 `tests/i195-her-alarms.test.ts`；变异 `i195-*`。 **取消的话要说得明白**（2026-12-25，`shared/behaviors/alarms/cancel-words.ts`）：一个分句里直接说到她的闹钟才当场取消，含糊的留给她用记号认，不要再往词表里加说法；聊天这一轮对用户提醒做什么在 `moments/reminder-chat.ts`（台上另一位那一轮不念出没对她说过的内容）。句子表 `tests/fixtures/alarm-cancel-exam.json`，测试 `tests/audit-c646-cancel.test.ts`，变异 `c646-cancel-*`。 **谁定的归谁**（2026-12-24，`docs/claude/2026-12-24-alarm-owner.md`）：记号按回复的主人记，清单和取消只对自己的那一份；事发生时台上的人一起算；台上另一位的到点了由她自己在台上说（`moments/stage-alarms.ts`），不在台上就等，和换了角色一样。测试 `tests/alarm-owner.test.ts`；变异 `alarm-owner-*`。
- **语音里说的提醒和取消（2026-12-25，`docs/claude/2026-12-25-behind-callremind.md`）**：通话和按住说话里的话和打字走同一个 `moments/reminder-chat.ts`，不另写一套；`moments/reminder-spoken.ts` 只管说话才有的事：一句话分几段来（每段只算一次，两个半句合起来读）、同一句来两遍、那一轮没答完（做了的留着，她下一轮读到）、别人说的不记。话由 `voice-companion.ts` 在存进聊天记录时交过来（`words`），不是等她答的时候。新加会记、会取消的话，加在打字那一套里，语音自动有。测试 `tests/call-remind.test.ts`、`tests/call-remind-wired.test.ts`；变异 `CALLREMIND-*`。
- **只有你们懂的暗号：在「实验功能」里开，默认关；关着一字不加、不读、不回（I-308 原型，`docs/claude/2026-12-23-secret-signal.md`）**：她在回复里写 `⟪signal|…⟫`（敲几下、什么意思、她回哪句、哪个手势），`secret-signal/store.ts` 存进 `secret-signals.json`（每个角色最多三个）；你在小窗里敲对了（`src/mood/tap-watch.ts` 数完经原有的触摸上报口报 `{ knocks }`），`secret-signal/host.ts` 按心情和性格选怎么回（`shared/behaviors/secret-signal/choose.ts`），小窗本机演、说约好的那句，不调用模型；她一定回，冷却只管写心情。用户画像页「你们的暗号」可以看、忘掉。以后加别的入口（捏手、说一句、伸手）：`interface.ts` 的 `SignalInput` 加一个词，加它的识别，存法、页面、回应不变。
- **程序里没有「说好了安静」这条规矩了（I-309，2026-12-24 拆掉）**：你说"陪我待会儿，不用说话"，她读到的是你的原话，说不说由她。留下的只有她自己写的两样，都在 `said-words/`：`ask=`（到那时之前，应用不来问她想不想找你）和 `beside`（坐到你旁边做自己的事）。**`ownAskHeld` 只拦"没什么事、她自己想起你"那一种询问**：开场选择（`electron/brain/opening-host.ts` 的 `idleHeld`）和冲动；你说话、碰她、喂她、敲暗号、提醒、她的闹钟、时刻、你回来，都不看它，以后加的也不要接它。`beside` 只管身子（样子在 `shared/behaviors/quiet-look/`）：坐着的时候她不自己伸手、不自己凑到镜头前。记录 `docs/claude/2026-12-24-own-words-gates.md`，测试 `tests/own-words-gates.test.ts`，变异 `scripts/dev/mutations/initiative.json` 的 `OW-*`。
- **状态原话：她留着你说过的话（I-309，`said-words`，默认关）**：她写 `⟪said|keep⟫`，应用把用户刚说的原话和时间一直放在她眼前，程序不猜、不拦。看 `said-words/README.md`，接线 `electron/wiring/said-words-wiring.ts`，测试 `tests/said-words.test.ts`，变异 `scripts/dev/mutations/said-words.json`。
- **寄放她这：封好的信先放她那儿（原型，早开登记 `left-with-her`，默认关）**：用户在「她的文件夹」最下面写几行封上，她只知道有一封信、什么时候给的。**没点「让她也看」之前，原文不进她读的任何东西**：唯一的出口是 `left-with-her/host.ts` 的 `given`。交来、拿回、给看、扔掉各只告诉她一次，那一轮回复完整结束才算说过；还没告诉她就撤了的，当没发生过；访客回合、台上不止她一个时不说、也不算用掉。存在 `left-with-her.json`（`store.ts`，按角色，最多 20 封，满了不收，明文），关着不读不写；扔掉只经回收站。封上时过一遍本机危险检查（`danger.ts`），她没读过的只有明说的危险才出求助卡。页面请求走「她的文件夹」那条恢复调用（`shared/initiative/left-with-her/interface.ts`）。接线 `electron/wiring/left-with-her-wiring.ts`，别处只问 `left-with-her-handle-wiring.ts`。记录 `docs/claude/2026-12-25-night-left-with-her.md`，测试 `tests/left-with-her*.test.ts`，变异 `scripts/dev/mutations/initiative.json` 的 `left-*`。
- **想不想开口，由她自己定（I-309，早开登记 `asked-plain`，默认关）**：内心循环问她时只说是应用在问、选了会怎样，不说她想开口；只管时钟给的、可以说话的机会。话和开关在 `shared/initiative/asked-plain/`，朗读与否由接线给事实。你离开过半小时以上、回来以后还没和她说过话时，多一句几点离开、几点回来（`awayLine`；只是没碰键盘鼠标就只说没碰；不知道就不写）。记录 `docs/claude/2026-12-25-asked-whether-she-speaks.md`、`2026-12-25-the-next-morning.md`。
- **她等你回答，等久了再开口：开关在用户画像页，默认关；关着一字不加、不读、不等（I-304）**：回复之后记心情账的小模型多填一项 `wait`：她这句话说完就完了是 null，盼着你回话是秒数（30 秒到 30 分钟，超出就按边上算；那一项的说法、读法和到点的事实在 `shared/behaviors/alarms/wait.ts`，数字在同一个 `knobs.ts` 的 `wait`；接口 `waitNotePort`）。账到的时候你已经说了下一句，就不等了（`take` 对轮次编号）。她写的字里没有记号。等在 `moments/wait-answer.ts`，只在内存里、同时只有一个：
  - **你正在回她时不开口**（2026-12-22 对抗检查后）：`moments/user-answering.ts` 把打字、全屏她旁边的输入框、按住 T、正在识别合成一个问题，停下 3 秒内仍算，读不出来也算。没问的不问；正在想的那一句不要了（内心循环通过 `moment.goesOn(cueId)` 问，只管这一句的机会）；台上另一位想好的等你回完（`clear`），你的话一进对话就作废。
  - **电脑睡过了到点那一刻、或到点前 1 分钟内才醒**：当成没人在，不补，事实等你下一句带上（`JUST_WOKE_MS`）。
  - **从你听完、看完算起**：窗口把这条回复最后一个字画出来时报一声（`noteReplySpeechHeard(id, -1, 'shown')`，`src/brain/reply-presentation.ts` 的 `seen`，开关开着才报），并且她没有声音在响、在做、在排队（`stillSounding`）满 2 秒。关掉朗读或静音时只看字。
  - **作废**：你回了（任何一句，对谁说都算：聊天记忆的 `begin`）、通话开始、换角色、换新对话、关开关、10 分钟都不知道你看完没有。碰她不算回，作为事实告诉她。重启后什么都不剩。
  - **到点**：电脑前没人就不说、不问 Claude，等你下一句时把这件事告诉她一次（同一段对话、12 小时内；台上几位各记各的，不互相盖掉）；她的安静时段直接过去；别的情况作为 `wait-answer` 时刻走 `MomentHost` 同一条路和同一道总闸，闸关着最多再等 3 分钟。每次等待最多问一次 Claude，最多补一句（她自己开口的话没有心情账，不会再等）。**那一句用和你聊天的模型、整张角色卡来写**（`moments/wait-line.ts`，提示 `shared/behaviors/alarms/wait-line.ts`），不走内心循环的小模型和 30 字上限；告诉她的是对方说过的那句、这段时间里碰了她什么（戳和拉也算）、她前几次这样开口怎么开头（只在内存里，关开关就清），不写"对方没回"，她会去回应那个沉默；不说也是一个答案；别的闸、气泡、存档、朗读都还是内心循环那条路（`moment.own`）。全屏台上的另一位由她自己在台上说（`electron/brain/stage-chat/turns.ts` 的 `speak`，一次）。
  - 说话间隔和互动余额不拦它（她定的等待就是间隔）；她自己别的时刻正排着队时，它和提醒一样越过去，那个排回原位（`host.ts` 的 `dueWait`）；角色卡自己写的说话上限照旧由内心循环拦。体验记录 `moment`，kind `wait-answer`：set / cancelled / asked（告诉她了）/ spoke / quiet / skipped / expired 加封闭原因。
  - 测试 `tests/i304-wait-answer.test.ts`、`tests/i304-wait-answer-setting.test.ts`；变异 `I304-*`；真应用里试：`scripts/dev/i304-wait/real-window.mjs`。
- **深夜休息提醒**：同一晚不重复提醒，重启后也一样；记录文件在配置里，不写进开发日志。测试：`tests/initiative-gates.test.ts`。
- **夜里碰她（2026-12-22）**：夜里或犯困、你的手先碰她时，内心循环可以回应一次，页面读得轻一些（事件带 `soft`，`inner-loop/line-event.ts`；规则 `shared/behaviors/touch-response/night.ts`）。测试 `tests/night-touch.test.ts`，记录 `docs/claude/2026-12-22-night-touch.md`。
- **猜拳的手不做手脚（规矩清单第 13 条）**：她的手是她自己点名的（`RpsMatchOptions.named`），没点名就均匀随机（`chooseRpsHand`），不再有"故意让着用户"；只在有习惯可读时第一局可能照习惯出（`read`）。她拿到的只有事实（谁出了什么、谁赢）。记录 `docs/claude/2026-11-25-rules-program.md`，测试 `tests/rps-game.test.ts`、`tests/rps-voice.test.ts`。
- **猜拳的手在揭晓前不给宠物窗口。** 接线里有这句注释（`electron/wiring/initiative-together-wiring.ts:41`），猜拳的比赛留在这边。测试：`tests/rps-game.test.ts:87`（揭晓前窗口看不到她的手，揭晓时封印核对通过）；`tests/rps-host.test.ts:178`（晚到的手不会看到她的手）。
- **数据地图**：猜拳、牵手、我们的小东西、留给你的东西，由主动登记（`registerPrivacyStores('initiative', …)`，`electron/wiring/initiative-wiring.ts:136-137`）。删除都先进回收站（I-144）：`electron/foundation/data-map.ts` 里这四样的 recycle 都是 take（猜拳 `:140`、牵手 `:154`、我们的小东西 `:157`、留给你的东西 `:171`）。关「允许记录」只影响前两样，而且只是留着不读：猜拳的输赢、牵手里拉过的钩和你们常做的动作；用户另外点「把已经记下的也删掉」才删，所有角色的一起（`docs/claude/2026-12-25-off-is-not-delete.md`）；我们的小东西和留给你的东西不受影响（`:158`、`:172`）。测试：`tests/memory-privacy-gates.test.ts`、`tests/data-map.test.ts`。
- **R20 代办提议默认关**（`PROACTIVE_TASK_OFFERS = false`，注释写的是第一轮的产品决定）。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned initiative`：只跑这部分相关的测试。
- test-parts.json 里 owner 是 initiative 的文件有 44 个。
- 最重要的几个：
  - `tests/initiative-gates.test.ts`（2026-11-16 新增，14 项；记录里 54 个变异全被抓）
  - `tests/wiring-golden.test.mjs`（`cueChain`、`moodPublish` 两节，注册点数 32）
  - `tests/r20-proactive-offer-main.test.ts`（读接线源码，断言没改，求值时加了认领链的文字）
  - `tests/inner-loop.test.ts`、`tests/i086-give-wiring.test.ts`、`tests/i087-hands-wiring.test.ts`、`tests/rps-wiring.test.ts`

## 6. 改的时候小心

- **金标准**（`tests/fixtures/wiring-golden.json`，由 `scripts/dev/wiring-golden.mjs` 生成）钉着注册点、心情发布的每一步、认领链、退出和时钟。改它们，要重新生成，并在记录里说明。
- **认领链的顺序不能换**：手先，开口后。手拿了，开口就不被问。
- **顺序表里调用的函数不能放在接线文件的顶层**：`initR20ProactiveOffers`、`claimMoodCue`、`cancelProactiveVision` 都在 `wireInitiative` 里面造，经 `provides` 交回；顶层函数会被金标准就地展开，结构就变了。
- **四个谓词要一字不差**：`senseRouterFree`、`feedingFree`、`keepsakeCalm`、`specialDayCalm`，`wiring-skeleton` 的"一字不差"那项守着。
- **`selfLook`（她自己看）的计时在退出时没有停**。这是搬之前就有的，定时器是 `unref` 的，不拖住退出。要补，就在退出顺序里加一行 `selfLook.dispose()`，并改金标准的退出那一节。
- **体验记录和应用会话不要搬进这里**，它们归记忆。

## 7. 和 Claude 有关的地方

- **2-3 内心循环**（`electron/initiative/inner-loop/model.ts`，`decideWithClaude`）：单次 haiku，答 JSON。答偏了会影响她的动作，靠本机解析守住。内心循环的一句话和猜拳台词共用 2-1 的单次无工具调用（`quickLineWithClaude`）。
- **2-4 常驻的 haiku 待命进程**（`electron/initiative/inner-loop/warm-line.ts`，`WarmLine`）：Claude Code 第一条消息前不出声，所以"准备好"按 4 秒算，是按时间猜的。它记得被问过的每一句，所以**一个进程只给一位角色用**（`whose`，2026-12-27）：别人的问题不接，换了角色就换掉；不然对一位说的话会进另一位的心情原因和提示词。
- **2-7 猜拳的一句台词**（`electron/initiative/rps/wiring.ts`）：单次 haiku，严格一行 JSON。
- **2-16 她的文件夹的纪念**（`electron/initiative/her-folder/keepsake-model.ts`、`keepsake-prompt.ts`）：聊天模型，第一行是严格 JSON 头，后面是原样全文；带思考标签或头不对的一律拒绝写入。
- **2-21 她自己看一眼**（`electron/initiative/self-look/wiring.ts`）：haiku 看一张图，写一句；只在用户开着「发图片」时，画面会发给所选的大脑。I-168 起不限次数、不隔冷却：最坏约每小时 60 次调用（每分钟最多一次她自己想看），体验记录那行带"这一小时第几次"。
- **1-10 R20 代办提议**：生成走 `streamClaude`（`kind:'chat'`，`writable:false`），在接线文件的 `initR20ProactiveOffers` 里。默认关。`handbook/brain-interface.md` 1-10 仍写注入点在 `electron/main.ts`，待更新。
- **开口的选择**在 `electron/brain/opening-host.ts`，属于大脑部分，不在这个文件夹。主动只调用它。挑这一步本身不调用 Claude（该文件头注释第 10 行：挑这一步 0 次模型调用）；挑中之后说的那句，照原来的聊天路径走。
