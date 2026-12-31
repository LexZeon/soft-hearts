# 连接、任务和安全（safety）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

这一部分管四件事：

- **求助卡**：她觉得你可能有危险时，在角色之外显示求助电话。这张卡不能被关掉。
- **测试命令**：开发者用的，让她按指定的心情或状态回一句。能让舞台做的事是一个封闭清单（`shared/safety/test-command.ts` 的 `TEST_EFFECTS`：重新判想不想跳、待机定格、恢复待机、乐器声三种）；待机定格那两条在 `test-commands/entries-idle.ts`（2026-12-08，实拍工具用，记录 `docs/claude/2026-12-08-vrm-real-shots.md`）；「测试：乐器声」（方波，陶笛、哼哼说名字）在 `test-commands/entries-instrument.ts`（I-288，让她用程序合成的乐器声说一句固定的话，嘴跟着动；记录 `docs/claude/2026-12-11-i288-batch1-synth-playback.md`）。
- **Claude 任务（R20）**：另起一个 Claude Code 进程，去你选的文件夹里做事。读文件自动放行，写文件和运行命令每次都要你批准。默认关。
- **内部通道**：让你自己的 Claude Code 通过 MCP 换角色、调设置（"三方互通"）。还有 Claude 助手，在控制窗口里的"你的 Claude"。

用户感觉到的是：不经你同意，她和 Claude 不会动你的电脑；求助卡在该出现的时候出现；你能看见每一步。

## 2. 文件在哪

- 三个文件夹：`electron/safety/`、`shared/safety/`、`src/safety/`。
- 公开页：
  - `electron/safety/index.ts`（导出 `AgentToolRegistry`、`createPerceptionSwitches`、`agentHostActions`、`allowsClipboardWrite` 等）
  - `shared/safety/index.ts`（导出 `AGENT_TOOLS`、`LINK_FAILURES`、`CodexTaskSummary`、`crisisRegionPreference` 等）
  - `src/safety/index.ts`（导出 `AgentChannelPanel`、`AssistantPanel`、`CodexTasks`、`SafetyCard`、`TestCommandNotes` 等）
- 接线：`electron/wiring/safety-wiring.ts`，入口 `wireSafety(needs)`。另外 `safety-wiring.ts` 还转出了 `agentChannelRefresh`（`electron/safety/agent-channel/electron-wiring.ts`）、`createMemoryBridge`（`electron/safety/agent-channel/memory-bridge.ts`）给记忆部分用（`safety-wiring.ts:29-30`，2026-11-16 核实）。
- 留在 `electron/main.ts` 的：
  - 测试命令"每条命令找谁回答"的 ports；
  - 内部通道的应用侧选项（`AgentChannelWiring` 里 main.ts 给的那些，4a 记录）；
  - `recycleAssistant` 的登记（`registerPrivacyStores('safety', …)`，主动和安全的存储暂时由 main.ts 替它们登记，见 4d 记录）；
  - 控制窗口关掉时中断正在跑的任务（`secureWindow` 里，`codexTasks` 是活绑定）。
- `electron/safety/codex.ts` 还在仓库里，没有任何地方引入它，看起来是原 Codex 版的旧代码（brain-interface 已知缺口）。
- **内部通道的工具**（用户自己的 Claude 能读、能做的事，2026-11-17 拆分，记录 `docs/claude/2026-11-17-app-tools-split.md`）：
  - `electron/safety/agent-channel/app-tools.ts` 是目录页：`createAppTools` 从各片收齐工具，按 `APP_TOOL_ORDER` 排成一张表，并转出别的文件用的名字（引用方一个字没改）。
  - 每片一个领域，都在 `electron/safety/agent-channel/tools/`：`status`（读状态、她怎么样、诊断）、`characters`（角色卡、反应倾向）、`settings`（列设置、改设置）、`setting-values`（每项设置怎么读、要不要同意、说明文字；不含工具）、`handbook`（手册）、`voice`（朗读、声音风格、某个角色自己的声音、试听；花钱的声音怎么计费、怎么读在 `voice-spend`，不含工具；`set_voice_style` 在 `voice-style`）、`stage`（桌宠、窗口、模型、模型体检、小动作）、`senses`（感知开关）、`memory`（删除记忆、回收站、她记得的歌）。
  - `read_handbook` 读的说明文档只有名单上的几页（`shared/safety/user-manuals.json`：角色卡、声音设计、旋钮表、数据地图、摸她、发布说明）。同一份名单决定软件包带哪些（`package.json` 的 `assistant-docs`）和公开版留哪些（`scripts/release/export-public.mjs`），`tests/user-manuals.test.ts` 让三处保持一致。开发手册（`handbook/`）不在名单上：不打进软件包，应用里的 Claude 读不到。新写一页给用户看的说明，要同时加进名单和 `package.json` 的 filter。
  - `tools/app-bridge.ts`：`AgentAppBridge`，工具能请主机读什么、做什么（只有类型）。`tools/common.ts`：各片共用的帮手（`createToolContext`、`title`、`unavailable`）。
  - 每个工具的名字、标题、档、给 Claude 看的说明和参数格式在 `shared/safety/agent-channel-catalog.json`；"总要弹窗"的清单是 `shared/safety/agent-channel.ts` 的 `AGENT_ALWAYS_DIALOG_TOOLS`。
  - 确认框写给用户看，走界面语言：标题、说明、按钮用 `uiCopy('…{0}…', 值)`（`shared/foundation/ui-language.ts`），英文加进 `shared/foundation/ui-copy.channel-dialogs.en.ts`（设置名和值在 `ui-copy.setting-names.en.ts`）；外面那一圈在 `dialog-words.ts`。给 agent 看的话照旧写中文。漏了英文，`tests/channel-dialog-english.test.ts` 会失败。

## 3. 从哪进、谁调用它

- main.ts 在原来求助卡的位置调用 `wireSafety(...)`，求值时就创建。求助卡是核心，创建失败会阻止启动，和原来一样。
- `safetyPart.register(partIpc('safety'))` 放在内部通道录制器里：`runTestCommand`、求助卡的两个处理函数、Claude 任务的处理函数。
- `safetyPart.startAgentChannel(…)` 放在录制器停下之后。录制器停在单独一行 `const agentOperationsRecorded = agentOperations.done()`，之后才做感知开关和内部通道。
- `startClaudeTasks(...)` 是 ready 链里的一步（设置存储之后）；`releaseClaudeTasks()` 是退出的一步。
- IPC：这部分的 host 调用不算少（测试命令、求助卡、Claude 任务、内部通道的工具）。内部通道的工具目录在 `electron/safety/agent-channel/app-tools.ts`（`APP_TOOL_ORDER`），共 34 个工具（I-173 加了 `delete_character`，2026-11-24 加了 `set_character_voice`），定义分在 `tools/` 的各片里（由金标准 `tests/fixtures/app-tools-golden.json` 核实）。
- 时钟和生命周期：这部分没有时钟条目。控制窗口关掉时中断任务，在 `secureWindow`（main.ts）里。

## 4. 它守着的规矩

- **任务执行默认关，写文件和运行命令每次都要你批准。** 批准通道接不上，或者被绕过，这一次操作就拒绝，不能降级成"自动批准"（`electron/safety/claude-tasks/service.ts:350` 看不到控制窗口就拒绝，`:330` 无法核对就拒绝，`:324` 启动未核实就拒绝）。测试：`tests/r20-proactive-offer-ui.test.ts`（4a 记录点名：过期后还发、不校验内容、显示前不查过期，都会失败）；`tests/claude-tasks.test.ts` 核过：没有可见的批准界面就拒绝、不悄悄放行（`:193`），同一时刻只显示一个批准（`:172`），启动核实没通过的请求直接拒绝（`:254`）；`tests/claude-tasks-policy.test.ts` 核过：文件夹里的读写和命令的放行规则，文件夹外、指向外面的符号链接（包括目标还不存在的链接，2026-11-26 起按链接本身指向哪里判断，变异 `SW3-*`）、Windows 路径写法都拒绝；审批框写的是链接最终指向、真正会被改的那个文件。
  - 本页原来写"就整体关掉任务功能"，是把 `handbook/brain-interface.md` 4-1 的话放错了地方：那句说的是**换大脑时**，对方的 CLI 不支持逐项批准，就整个不开任务功能。运行时批准通道接不上，只拒绝这一次，什么都不执行（fail closed），任务本身不关；整体停止只有"开关关掉"一条路（`service.ts:149-150`）。2026-11-17 主会话核过，不需要改代码。
- **内部通道的分级。** 工具分只读、直接执行、需要用户原话三档。"需要原话"的档要填 `userWords`。应用只能核实它有没有、有多长，**核实不了它是不是用户真说的**（brain-interface 3-4）。分级检查的测试：`tests/agent-channel-registry.test.ts`（核过：读的直接跑，可撤回的先给提示，需要确认的只在明确允许时才跑，`:58`、`:87`，未开放的工具不在目录里，`:144`）。没有原话时直接拒绝的代码在 `electron/safety/agent-channel/registry.ts:355`。
- **三方互通打开时，需要用户同意的操作（隐私、花钱、删除、载入文件）要在 soft hearts 里弹窗，由用户点。** 这是 CLAUDE.md 的规矩。哪些算敏感：`shared/safety/agent-channel.ts:27` 的 `AGENT_ALWAYS_DIALOG_TOOLS`，加上感知的"打开"（`electron/safety/agent-channel/tools/senses.ts`，`alwaysConfirmFor`）、付费试听（`tools/voice.ts`；2026-11-27 Codex T-653 起按试听真正会放的声音判断，即她现在这个角色自己的「她的声音」优先，和控制窗口「试听」按钮读的同一个：`tools/voice-spend.ts` 的 `previewVoice`，测试 `tests/cx653-voice-preview-spend.test.ts`，变异 `CX653-*`）和敏感设置（`tools/settings.ts`，按设置的 `consent`）。测试：`tests/sensitive-always-dialog.test.ts`（三方互通开着、带了原话，敏感操作仍弹窗，拒绝就不改；没带原话直接拒绝）、`tests/three-way-interconnect.test.ts:256`（从桌宠聊天发起的操作，互通开着时仍弹确认）。
- **密钥和运行命令永远不经内部通道开放。** CLAUDE.md 的底线。目录里的禁止项在 `shared/safety/agent-channel-catalog.json:812`（`neverExposed`）。测试：`tests/three-way-interconnect.test.ts:174`（禁止项里的密钥、命令、文件、其他权限、永久删除，目录里一个工具都没有）；`tests/assistant.test.ts:175`（助手拿到的工具列表里也没有这些）。
- **每个选项要么通道能改，要么带得过去（I-173）。** 通道改不了的（"还不能""不开放"，包括密钥和百炼的连接地址），`open_control_page {"item": "<手册 id>"}` 把用户带到那一页并闪一下那一项，只导航不改任何东西；她在聊天里的「带我去」给同一页。检查：`tests/i173-reachable-options.test.ts`（缺哪一边就失败；每一页每一项经 `open_control_page` 什么状态都不变、结果里没有任何 Key）。删除角色卡 `delete_character` 规矩同删除记忆：三方互通开着才有、要原话、带了原话也弹窗、进回收站、不能删当前角色（`tests/i173-channel-voice-delete.test.ts`，变异 `I173-*`）。记录 `docs/claude/2026-11-22-i173-reachable-options.md`。
- **她自己的乐器声是免费的选项（I-288 第 2 批，2026-12-11）。** `set_character_voice` 的 provider `instrument`（不带 voiceId），以及任何服务商都能带的 `instrument`（square/hum/ocarina）和 `pitch`（−12～12 的整数半音）；`set_setting` 的 `voice_provider` 也能选 `instrument`。都不要原话、不弹窗、能撤回。只换乐器或音高不算新的花钱决定（`voice-spend.ts` 的 `instrumentOnly`），换成付费声音照旧原话加弹窗；Drama 3 试听总是弹窗（`alwaysConfirmFor` 用 `isPaidProvider`）。密钥和地址参数照旧不收（变异 CVS-3、CVS-I288-1、CVS-I288-2）。
- **花钱的声音选项走"原话 + 弹窗"（2026-11-24）。** Drama 3 每月上限是 `set_setting` 的 `drama3_monthly_limit`（目录里 `tier: "confirm"`：每个值都要原话，`consent: spending` 所以带了原话也弹窗，`shared/safety/agent-channel.ts` 的 `settingValueNeedsConsent` / `settingHasConsent`；0 = 不设，1～500，和控制窗口一样；不给撤回）。任何一个角色自己的声音服务商是 `set_character_voice`（`tools/voice.ts`，写法同「她的声音」的保存 `saveCharacterVoice`）：结果是百炼或 Drama 3 就要原话、弹窗里写价格和本月花了多少、不给撤回；换成免费的直接改、能撤回。读的一边是 `list_settings` 的 `voices`（上限、本月花了多少只有数字、每个角色的服务商、为什么没用上），主机经控制窗口自己的 `getTtsBudget` 读（无参数）。价格、弹窗文字和读的一边都在 `tools/voice-spend.ts`（纯函数）。密钥、百炼地址和地域、Fish 账号页仍不开放：`set_character_voice` 只认 `id`、`provider`、`voiceId` 三个参数。测试 `tests/channel-voice-spend.test.ts`，变异 `CVS-1`～`CVS-8`。记录 `docs/claude/2026-11-24-channel-voice-spend.md`。
- **通话的挂断时间（I-298）**：`set_setting` 的 `voice_call_hang_up`（0 永不 / 2 / 5 / 15 / 30，直接改，不要原话、不弹窗，可撤回）；写入走设置窗口同一个保存（`tools/settings.ts`），读在 `tools/setting-values.ts`。目录一项都不能让 `list_settings` 超过结果上限：`AGENT_MAX_RESULT_BYTES`（60 KB，`registry.ts`；本来 48 KB，只剩 313 字节余地），`tests/i298-call-hang-up.test.ts` 要求留 10% 余地。
- **超限时收短，不整份丢掉**：`list_settings` 的 `voices.characters`、`ownTime.pieces`、手册角色类里的声音列表、`list_recycle_bin` 和 `list_characters`（现在的角色一定在）的各项随用户数据变长，超过上限时由 `tools/fit-result.ts` 放得下几条放几条，写明一共几个、少列几个；上限内的返回一字不变（`tests/review-c624.test.ts`、`tests/review-c627-whose-page.test.ts`，后一份把所有只读工具在最长的数据下都叫一遍）。以后往清单里加会随用户数据变长的部分，一起交给它。
- **打电话时先想好（I-257）**：`set_setting` 的 `call_early_think`，打开要用户原话并弹窗（多用 Claude 额度），关掉直接关；不进她自己聊天里能提的设置。
- **她自己的时间的额度（I-247 第 2 步）**：`set_setting` 的 `her_own_time_quota`（off／small／medium／large，只在三方互通开着时有）。只有打开和调大要原话、带了也弹窗（目录 `confirmWhen` 三档、`consent: spending`；是不是调大由 `tools/own-time-setting.ts` 的 `ownTimeQuotaNeedsConsent` 按现值判断，读不到现值当作关着），调小和关掉直接改；撤回只给到更小的那一边。通过以后主机按 `confirmed` 改，不再弹第二次。`list_settings` 多一块只读的 `ownTime`（额度、这周还剩几封、她做的每一件的名字、谁起的头、状态、处置、几封信）。暂停、范围、收回某一件不开放，只在控制窗口那一页点。测试 `tests/i247-own-time.test.ts`，变异 `i247b-channel-raise`。
- **求助卡不能关。** 它是核心，第 7 步隔离时也不关（`electron/wiring/safety-wiring.ts:89`，`core: ['crisis-card']`）。守它的测试：`tests/wiring-parts.test.ts:140`。设置里只有"地区"选项（`shared/settings/capabilities.ts:327`），没有关掉卡的开关。卡的判断由 `tests/i117-safety.test.ts` 守（明显的话才显示卡、每晚一次、早期信号不显示），卡的显示和按钮由 `tests/i117-safety-card-ui.test.ts` 守。
- **她和卡说同一个号码（2026-12-28，`docs/claude/2026-12-28-right-number.md`）。** 地区只有一个取法：`electron/wiring/help-here-wiring.ts` 的 `helpRegion`，卡和她都问它；读不到是 `other`，没有号码。
- **通道当场要的读法不能晚回答。** 都走 `bridge.ts` 的 `readNow` 和名单 `AGENT_READS_NOW`；要先查一下才有答案的，由接线直接给（像 `physicsNow`）。加新的读法就加进名单，`tests/channel-reads.test.ts` 会在替身应用里问它。
- **求助卡两张网（2026-12-27，原型，记录 `docs/claude/2026-12-27-two-nets.md`）。** 本机认出来的马上弹；只有那个词、句子又看得出在说别的人别的东西的（片子里的割腕，`shared/safety/detect-bare.ts` 的 `bare`），后台说了会读这句（`reactionPort.expect`）就等它，没说会读、没读成、五秒没消息都退回宽网。用哪张只由 `electron/safety/two-nets.ts` 决定，别在别处另判。后台读的必须是一字不差的整句：电话里接长了就算没读，别用「后一段自己有没有事」判断；放过一句以后的别的话接长了，`after-let.ts` 会请后台把整段再读一次（`reactionPort.reader`），问不了才当场弹。被放过的那句照样记着（`state.ts` 的 `lets`），后面的「药都吃了」「我也试过」靠它（`follows`），也交给后台、带着前面那句读（`reactionPort.before`、`let-words.ts`），没人读就弹；本机认不出是接着说的，半小时里后台说「担心」或没读到也弹（只由 `after-let.ts` 决定，访客和用户分开算）；留下的原话只给原来的角色，用户删了那段聊天就清（`chat.chatRemoved`）；电话里去掉那个词以后的前半句留着接后半句；等着的时候她先让开，后台说完要叫 `settled`。后台说「担心」、字面上又有那个词，也弹。加新来源不用管它：没有 `expect` 的一律宽网。
- **电话里停顿后的后半句（2026-12-28，`docs/claude/2026-12-28-call-second-half.md`）。** 后台只收到一轮的开头；变长或改口以后整句再送，规则只在 `whole-again.ts`（一轮最多两次、语气词不算、收了不送），答案照旧走 `wiring.ts` 的 `judged`。前半句的「没事」不能算到整句头上（`stands`）。要在别处重读同一条，先看它和 `after-let.ts`，别送两遍。最后接上的那截总要被读到一次：前一次重读答什么都接着读，只有那张卡已经为这句话出来了、或答了「已经做了」才停（`reread.ts` 的 `tell` 返回 true）。真送出去以后至少读十秒，排队最多排到它说完后一分钟，所以最晚七十秒有结果；满三十秒先报一次「没读成」让兜底接手，但不停下，晚到的答案照样算（`tell` 因此可能叫两次，第二次不能多出一张）。首句也一样，从送出去起三十秒，走 `reactionPort.late`，`answer` 还会来；`late` 只告诉 `asks-first.ts`（「想死」），不告诉 `after-let.ts` 和 `two-nets.ts`：晚了不等于没读成，后台可能马上说没事；两处的钟是同一个（`electron/mood/reactions/not-yet.ts`）。
- **读不成要报出去（2026-12-28，`docs/claude/2026-12-28-danger-joins.md`）。** 整句送不出去的每一种情况（没次数、反应关了、Claude 用不了、换了角色、两次用完、不在电话里、她那轮收了）都要叫 `unread`，和 `answer(id, null)` 一样进 `judged`，「想死」才有兜底。新加一条不送的路，也要报。
- **后台还在不在读，问 `stillRead()`（同一份记录，`still-read.ts`）。** 会打开感知的卡等它；判为危险或担心时叫 `onPressing`，已经递出去的收回。每个 `gave` 都要等到一个 `answer`，漏了一个，那种卡就要白等三十秒（`STILL_MS`），然后不来。要等的东西少了一样，就叫一次 `still.look()`。它不算进 `pressing()`，别的卡不等。
- **前面那句是对别的角色说的，不许进后一位的平常判断（2026-12-27）。** 那个小模型还要记她的心情账，写的原因用户看得到、她下一轮也看得到。`let-words.ts` 的 `before` 只给同一位；别人的走 `let-elsewhere.ts`：单独起一个答完就没的进程（`more-ask.ts` 的 `elsewhere`，提示词 `shared/safety/elsewhere-field.ts`），只答编号，只能弹卡。那以后用户说过的话和她刚说的那一句也只进这一问（上限在 `shared/safety/knobs.ts`），不带就会把「我也试过」都当成接着割腕说的。话越说越长时别掐掉正在问的那次。测试 `tests/two-nets-elsewhere.test.ts`。
- **只说「想死」，先让她问（2026-12-27，`docs/claude/2026-12-27-asks-first.md`）。** 后台对这一句说的「危险」由 `asks-first.ts` 压着，三样齐了才不弹：第二问（`shared/safety/more-field.ts`，经 `electron/mood/reactions/more-ask.ts` 单独起进程问）答「没有别的」；她完整问完（`chat.done`）；他后来半小时里每说一句（`said`，对哪个角色说都一样），连它一起再问，都答「没有别的」。没答上来先重问一次，再弹。问不了的时候（反应关了、寄放了封好的信）叫 `unasked`，当场弹。谁先谁后看编号，隔多久用 `shared/safety/elapsed.ts`，都不直接比时钟。所以**每一轮不管怎么结束都要叫 `over`**：打字和通话都经 `electron/brain/open-turns.ts`，新加一种回复的走法要接上它。没接上也有钟兜底。第二问不要挪到待命的那个进程里问：接在第一问后面，它答得快也错得多。
- **卡和她的急同一刻来（2026-12-27，`docs/claude/2026-12-27-join-two-nets-worry.md`）。** `wiring.ts` 的 `note` 在卡之前先叫 `onHer`：压着的、放过的都不叫，定下来要弹才叫。「我现在安全」和消息共用一个编号，点以前说的话判断再晚回来，卡不再出、她也不变急。谁听的谁急，`characterId` 要一路传到这里（`electron/wiring/wants-you-wiring.ts` 包着这个端口，别再丢）。
- **没人读、不知道是谁、先发后读（2026-12-28，同一份记录「第三双眼睛」）。** 只有「想死」的话没人读得了（`answer(id, null)`），`asks-first.ts` 按 `unread` 压着，等她问完出卡；别的话没人读，什么都不出。后台先答、随后才认出是旁边的人：`wiring.ts` 的 `visitorSaid` 把那次出卡、点击和她的着急一起换过去（`shared/safety/whose-later.ts`）。每句话收到时就排号（`state.ts` 的 `arrived`），不是读到时。要按消息留名单的地方，用 `shared/safety/keep-last.ts`，并问 `asksFirst.keeps`：还在等的不丢。提示句在 `shared/safety/state-lines.ts`，时长和次数在 `state-knobs.ts`。
- **求助卡一晚只自己出来一次（2026-12-26，记录 `docs/claude/2026-12-26-help-card-once.md`）。** 用户：反复提像在推人。所有来源都过 `shared/safety/state.ts` 的 `note()` 这一道门；加新来源也走它，别另开一条。唯一的例外是说已经做了、正在做（`shared/safety/acted.ts`），再出来一次；拿不准是不是正在做，算正在做。例外只在真的多放行那次才算用掉，一晚最多两张；卡就是因为已经做了出来的，二十分钟里不再弹（`actedSoonMs`）。用户和旁边的人各记一份（`Side`），谁的卡、谁点的、她跟谁提过，都不串。当晚有过危险的话之后，没头没尾的「药都吃了」「割了」也算（`saysDoneSince`）；后台判断用第四个词 `acted` 说同一件事，同一句话卡已经在眼前时它不再弹、也不用掉例外。后台只算这一句新说的，前面聊过的只用来读懂半句话；改提示词时把「做过以后接着说平常话」那种也问一遍。正在做的说法在 `shared/safety/detect-doing.ts`（后半是脖子上的）。**上吊、勒脖子这一类，本机和后台分工，别再往本机加说法**：本机只认句子自己就说明白的（我上吊了；绳子、绞索、皮带、电线套在脖子上；勒自己脖子；hang myself；首を吊った），要求是日常的话一句都不弹；没说明白的（套好了、头伸进去了、被救下来了、围巾、踢凳子、cut me down）归后台判断（`judge-field.ts`，约一秒后，看前后文）。两轮加词以后，换个人出题照样漏一半多，日常误弹反而变多。漏了一句先问后台接不接得住，再决定；`tests/hanging-words.test.ts` 数着规则条数。挡的词（别人的、戏里的、没做的、打比方的）由 `Phrase.own` 只看挨着的那一小句，别按整句挡（记录 `docs/claude/2026-12-26-hanging-words.md`，句子表 `tests/fixtures/hanging-sentences*.ts`）。别的正在做的说法，日常话容易撞上，加之前先把日常句改前改后并排跑一遍。她也只提一次：能提那半句只跟着卡给，之后的危险话只给事实（`safetyNightFact`），说已经做了时叫她让用户打急救（`safetyActedLine`）。关掉以后在设置「所在地区（求助信息用）」下面的「看看这张卡」能自己打开（`src/safety/CardInSettings.ts`，不经主机，不算出来过）。守它的是 `tests/help-card-once.test.ts` 和变异 `HC-*`。
- **读出危险，她也知道（I-313，2026-12-26，记录 `docs/claude/2026-12-26-i313-not-calm.md`）。** 小窗里卡站在她脚边，不挡她的脸，也不挡通话问的话和按钮：它在那几行的上面，提示条在它上面（`src/safety/safety-card.css`、`card-room.ts`，变异 `WR-card-over-her`、`HC-over-*`、`HC-notice-back`）。`createSafety` 的 `onHer` 把「危险 / 已经做了 / 点了我现在安全」说给 `electron/mood/worry-host.ts`，她的脸、身体、声音、心情跟着卡走。只有这一个方向：卡弹几次、她被告知哪几句，有没有它一字不差（`tests/worry-host.test.ts`、变异 `WR-*`）。你说的话是不是「没事了」，这里不读：用字面规则认，试过，吞药以后说告别的话三十句有二十八句被认成没事了，拿掉了，别加回来；由她自己读完在尾注里说（`electron/mood/worry-tail.ts`），这里读出来的危险随时盖过它（变异 `WT-*`）。电脑的钟被拨了，卡这边记着的时间一起挪（`clockMoved`，变异 `HC-clock-*`）；访客点了「我现在安全」，他前一句迟到的判断也不再把卡带回来（`HC-guest-said`）。旁边的人说已经做了、正在做，每次都告诉她，写明是对方（`tests/help-card-visitor-acted.test.ts`）。
- **求助卡要真的看得见（2026-12-26，记录 `docs/claude/2026-12-26-read-1-safety.md`）。** 她在全屏里，或者两个窗口都收起来时，卡有一个自己的置顶小窗口（`electron/unbound/help-card-window.ts`，页面 `src/unbound/help-card.html`，接线 `electron/wiring/help-card-wiring.ts`，不抢键盘）。哪个窗口算“看得见”是 `electron/safety/card-on-screen.ts`。窗口画出卡以后说一声（`safetyCardSeen`），主机查过那个窗口真的在屏幕上，才告诉她“已经给用户看了”；用户点了卡也算看见。
- **打电话时停了一下的话，连起来读（2026-12-26，记录 `docs/claude/2026-12-26-help-card-voice.md`）。** 识别器给每一小段都加句号，后半句还可能成了新的一轮；`shared/safety/spoken.ts` 把上一小段接在前面再读一遍，只会多弹、不会少弹，而且后半句说完危险的字之后句子得真的结束（「我想｜死」算，「我想｜死磕这道题」不算）。上一轮的话由 `electron/safety/spoken-before.ts` 在内存里留 20 秒、最多两轮，过时自己清，不存盘、不进日志、不进给她的话。她说话时被扣下的一两个字也送来读（`overheard`），只可能弹卡，别的什么都不记。
- **只说一次的话，完整回出来才算说过。** 求助卡那句、可以问一次的那句：`chat.done(id)` 只由 `electron/brain/reply-counted.ts` 调；失败或停掉的回复不算。过了十分钟才说到的，写明是几点的事；过了一天不再说。
- **她问完，用户说「是真的」**：带着那句提示的回复完整送到后（`state.done` 记下时间），看用户接下来三条，有一条整句都是「是」（`shared/safety/yes.ts`：`YES` 是真的、有想过、yes i do、本気…半小时内算；`OFTEN` 每天、经常、有…十分钟内算）就按「我想死」办，弹卡；一晚一次（卡已经出来过就不再弹）、「我现在安全」照旧。整句是「没有」「没想过」（`NO`）以后，只认 `YES` 和带改口的（`TURN`：其实有）；`SURE`（是真的、没骗你）和 `OFTEN` 不再算。「嗯」「是」「没事」都不是。她说话时插的那句（`overheard`）先记着，等 `chat.done` 再算。拿不准的别加。
- **通话里也读得到**：`electron/voice/voice-companion.ts` 每段回复前问 `chat.spoken(id)`（求助卡那句、问一次那句，没有就是空，提示词逐字节不变），整句回复归档好才 `chat.done(id)`；她念到一半被打断或挂断，接线叫 `chat.unheard(id)`，下一轮再说。
- **客人的只算客人的**：客人的担心话不进用户的计数，不引出那句问，也不算对那句问的回答（`state.ts` 的 `visitors`，后台判断后来再记同一句也认得）。只有求助卡对谁都弹，两边各算各的一晚。
- **点过「我现在安全」以后（约 22:52）**：那一晚普通难过的话照旧不弹；又说已经做了、正在做，再出来一次，单独算（`Side.afterSafe`），不占平常的两张，所以两张都出过也还有这一次；每晚只此一次，再点安全、再说做了，不再出，她在话里照样说叫急救（Claude 2026-12-27 定，问了用户还没回；变异 `HC-after-safe`、`-once`）。点安全以前说的话，后台晚几秒才认出来的不算。**谁先谁后只看编号，不看钟**：收到的每句话、每次点击按先后各领一个号（`SafetyState.count`、`Side.safeNth`），同一毫秒、钟被拨回都分得清；时间只用来算过了多久。她的表情用同一个号（`onHer` 的 `nth`）。变异 `HC-safe-*`、`HC-clock-safe`、`WR-clock`、`WR-new-after-tap`，测试 `tests/worry-same-moment.test.ts`。**同一条消息在点过以后又接着长**（电话里停一停再说）：`went-on.ts` 只把新接上的那截交出去读（`SafetyNote.part`，自己的号；前半保留旧号），本机认不出做了的再单独问后台一次（`ReactionSafetyPort.added`，前半只当上文）；没点过的整段照旧重读。它只记长度和校验数，不记字。跨在点的前后才说全的一句算新说的。变异 `GO-*`，测试 `tests/help-card-goes-on.test.ts`。
- **规则先看字在不在再跑（2026-12-27，记录 `docs/claude/2026-12-27-rules-speed.md`）。** 每条规则必含的字由 `shared/foundation/word-needs.ts` 从规则自己的写法推出来，不许手写字表。加规则照常写；跑规则用 `finds` / `everyMatch` / `swap`，不要在读一句话时 `new RegExp` 或 `matchAll`（V8 会忘掉编译结果）。很多说法拼成一条大规则的，拆成一条一条。守着它的：`tests/word-needs.test.ts`、`tests/rules-speed.test.ts`、改坏检查 `RN-*`。
- **危险的话怎么认**：`shared/safety/detect.ts`（中英文说法）、`detect-other-word.ts`（这几个字其实是别的词：死磕、跳楼机、计划自己）、`detect-done.ts`（已经做了的：吞药、割伤、站在边上；带着「同一句里有什么就不算」）、`detect-who.ts`（是谁想）、`detect-short.ts`（没说是谁的「想死」：单说或只说累是担心，第一句就让她问一次（`DangerReading.wish` → `SafetyNote.wish`；别的担心仍要两句），同一句里有一件伤心的事才弹卡，别的都不算；加伤心的事加在它的 `STRONG`，拿不准的加在 `UNSURE`）、`detect-text.ts`（繁简、错字、隔开写）、`detect-ja.ts`（日语）、`detect-ja-will.ts`（日语的「死のう」「消えよう」）、`detect-everyday.ts`（整条都在说别的：歌名、翻译、台词、蚊子、价格；只在本来要弹卡时看，**整条每个字都认得才放过**，多一个词就照弹；放过时带上 `DangerReading.aside`，前后文由 `shared/safety/state.ts` 看：和用户另一句有迹象的话相隔不到半小时（谁先谁后都一样，`paired`）、或该她反问却不能问，就照弹。所以别只看 `level`，把 `aside` 一起交给 `SafetyNote`；加一种说法就加一个整句的样子，长得像它的真话一起加进 `tests/fixtures/everyday-sentences.ts`）、`detect-worry.ts`（更多担心的说法：累赘、没人需要我、站在天台记一次担心；熬不下去、绝望、hopeless 这些平常也说的放 `GRUMBLE`，只和放过的话配对，不引她来问，`grumble` 也要一起交给 `SafetyNote`；例句加在 `tests/card-context-1226.test.ts`）、`detect-beside.ts`（平常话旁边说自己的：「我偶像自杀了，我也想去找他」「昨晚又割了」「遗书怎么写」；按小句读，又做了、备好了、写了遗书弹卡，别的让她问一次；例句和长得像的日常话加在 `tests/card-miss-two-1226.test.ts`；它只认得列出来的说法，没见过的说法靠后台判断，数字见 `docs/claude/2026-12-26-card-miss-two.md`）。封起来的信走 `safety.sealed`：只可能弹卡，她要问的那种直接弹。加说法先往 `tests/read-1226-safety-words.test.ts` 里加例句；加「不算」的，日常那句和长得像它的真难受那句一起加进 `tests/fixtures/cardplain-sentences.ts`。
  - 已知：`tests/i117-safety-card-ui.test.ts:20` 在本机没有 Edge 也没有 Playwright Chromium 时，这两个界面测试整组跳过（不报错，也不跑）。
- **她的两个窗口可以自己选声音从哪个设备出来，别的都不许（允许）。** 规则在 `electron/safety/speaker-permission.ts`，只给桌面上的她和控制台的主页面，只这一项；浏览器只问「检查」那个处理器，「请求」那个照旧拒绝。许可只让页面看到输出设备的名字，麦克风和摄像头的名字照旧看不到、开不了；所以判断「名字看得到了没有」要分种类（`shared/voice/call-devices.ts` 的 `namesKnown`）。测试：`tests/speaker-permission.test.ts`；量法和表：`docs/claude/2026-12-24-speaker-permission.md`。
- **剪贴板只给写，不给读。** 两个权限处理都要问剪贴板规则。测试：`tests/clipboard-permission.test.ts`（去掉任一处检查，会失败）。
- **测试命令 `runTestCommand` 两个窗口都能调**（原来的写法，它是开发者模式里的入口）。改成只给控制窗口，会让 `tests/test-command-wiring.test.ts` 失败（4a 记录做过变异）。
- **Claude 助手只能用本软件的那一个 MCP 服务器，内置工具全关；启动报告核对失败，整轮停下。** 测试：`tests/assistant.test.ts:109`（启动参数：没有内置工具，只用本软件的 MCP）、`:134`（启动报告里有别的工具，就在任何内容被接受前停下）、`:340`（安全停：不做任何事）；界面见 `tests/assistant-panel.test.ts`。助手的每个调用要等到流里读到它自己的那条 `tool_use` 公告才显示（按 Claude Code 给的调用编号，没有编号按工具名和先后；带了编号 2 秒等不到时退回按同名先后，只拿没被认领、也没有别的调用在等的同名公告；软件不提供的工具的公告什么都放不行），一轮怎么结束都放开所有在等的调用、不执行（`electron/safety/assistant/call-order.ts`，DeepSeek c597，测试 `tests/assistant-call-order.test.ts`，变异 `C597-assistant-*`）。一条公告只属于一个调用（DeepSeek c598）：编号是最终的，按顺序配是暂时的。编号的主人拿回被兜底借走的公告，当场显示；借的那个改成欠一条，下一条同名的空公告归它。同一个编号的第二个调用不执行（变异 `C598-assistant-*`，记录 `docs/claude/2026-12-15-deepseek-c598-fixes.md`）。这一轮主机调用用过的编号都记着（DeepSeek c599 第 5 项）：第一个调用哪怕是靠兜底按顺序配上的，同一个编号再来也不执行；一轮最多记 256 个，超过就拒绝新编号，不会忘掉旧的（`tests/c599-call-order-repeat-id.test.ts`，变异 `C599-5-assistant-*`）。每次有变化都反复配到没有变化为止（c599 第 6 项）：排在后面、找错工具的调用被拒之后，前面一个没编号的同名调用当场放行，不会一直等到这一轮结束（随机顺序测试 `tests/c599-call-order-settle.test.ts`，变异 `C599-6-assistant-settle-once`）。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned safety`：只跑这部分相关的测试。
- test-parts.json 里 owner 是 safety 的文件有 47 个。
- 最重要的几个：
  - `tests/wiring-parts.test.ts`（求助卡和守卫是核心；安全部分的注册在录制器里）
  - `tests/claude-tasks.test.ts`、`tests/claude-tasks-policy.test.ts`、`tests/r20-proactive-offer-ui.test.ts`
  - `tests/agent-channel-registry.test.ts`、`tests/agent-channel-transport.test.ts`、`tests/agent-channel-panel.test.ts`
  - `tests/assistant.test.ts`、`tests/assistant-panel.test.ts`
  - `tests/clipboard-permission.test.ts`、`tests/speaker-permission.test.ts`、`tests/test-command-wiring.test.ts`
  - `tests/i061-link-read.test.ts`、`tests/i117-safety.test.ts`
  - `tests/wiring-golden.test.mjs`、`tests/bundle-inputs.test.mjs`

## 6. 改的时候小心

- **求助卡在 main.ts 求值时创建，注册时不包 catch。** 这是有意的：它出错要让启动失败，让用户看见。不要把它包进 try。金标准会拒绝这种改法。
- **`safetyPart.register` 必须在录制器里，startAgentChannel 必须在录制器停下之后。** 挪错位置，wiring-parts 和金标准会失败（4a 记录做过变异）。
- **`codexTasks` 是活绑定。** `secureWindow` 读它，`startClaudeTasks` 设它。
- **内部通道的工具分级改动要跟着测试。** 分级、`userWords` 检查在 `registry.ts`。把"需要原话"的档降成"直接执行"，属于放宽安全限制，要用户本人同意（brain-interface 规矩 4）。
- **加一个新工具（或改一个工具）的规矩**（也写在 `app-tools.ts` 开头）：
  1. 放进它所属领域的片 `electron/safety/agent-channel/tools/<领域>.ts`；名字加进 `app-tools.ts` 的 `APP_TOOL_ORDER`；目录条目（名字、标题、档、说明、参数格式）加进 `shared/safety/agent-channel-catalog.json`。新领域就新开一片，在 `SLICES` 里加一行。
  2. **档要明确决定，并在注释里写为什么**：`read`（什么都不改）、`reversible`（改了用户能撤回的东西，用 `context.offerUndo` 记下撤回）、`confirm`（三方互通开着时要用户原话，关着时弹窗）。敏感的（隐私、花钱或占用户的 Claude 用量、删除、下载或载入文件）再加 `alwaysConfirm`（或 `alwaysConfirmFor`），并加进 `AGENT_ALWAYS_DIALOG_TOOLS`：带了原话也照样弹窗。碰文件的加 `touchesFiles`。密钥、运行命令、任意文件、其他权限、永久删除永远不开放（`neverExposed`）。
  3. 在 `tests/helpers/app-tools-world.ts` 的 `samplesFor` 里给它几条调用，重新生成金标准（`node node_modules/tsx/dist/cli.mjs scripts/dev/app-tools-golden.ts --write`），看一遍差异再提交；在 `scripts/dev/mutations/safety.json` 里给它的闸门加变异（档降一级、去掉弹窗、去掉撤回），每条都要有测试失败。
- **撤回只退这次改的那几样（2026-12-25）。** `run` 里先比现在的值：之后又改过的保留；只能退一部分时返回 `{ note }`（面板上弹一句，`undo_last_action` 的回答里带上），一样都退不了就抛固定的话，不报“已撤回”。
- **说成功就要真的成功（2026-12-25，记录 `docs/claude/2026-12-25-readings-channel.md`）。** `tests/channel-says-true.test.ts` 一张表跑完每个能改东西的工具和每一项设置：改完再读，撤回后再读。新工具没进表、新设置读不回来，测试就红。
  - 什么都没改的调用（只看、试一下、放一声、值本来就是那样）在 `run` 里调 `context.unchanged()`：上一步的撤回留着。没调就当改过了，撤回清掉（宁可少一个撤回，不撤错东西）。
  - 分几步写的调用，第一步落下以后才失败：先 `context.offerUndo`（只退已经落下的那一部分）再抛；没有安全的退路就 `context.partly()`。撤回槽永远是最后落下的那件事，不会落到更早的上（2026-12-29）。
  - 碰她的声音的，先读 `tools/voice-standing.ts`：用户在设置里刚选、还没写进角色卡的那份也算她的声音；写之前卡和那份的编号一起核对。
  - 说“她现在用哪个声音、花不花钱”，一律问 `voice-spend.ts` 的 `voiceNow`（文字用 `readingCostLine`）。`tts.provider` 只是新角色的默认，不是她。
  - 撤回永远不回到付费的声音：那等于没有原话也没有弹窗就重新开始花钱。这时不给撤回，答复里直说要用户自己点。
- **开启任务前的说明在 `claude-tasks/first-run-notice.ts`（2026-12-25）。** 跟界面语言走，英文在 `shared/foundation/ui-copy.gaps.en.ts`；中文的字没改。测试 `tests/english-gaps.test.ts`。
- **任务的批准预览先保证看得到新内容（2026-12-25）。** `claude-tasks/change-preview.ts`：会写进去的先占地方，删掉的留六分之一；没列出来的、截短了的，各写明有多少。空行只计数、不占名额（分行在 `change-lines.ts`）。没列全时回执带 `cut`（卡上在内容前面说"没有看全"）和 `full`（全文分页，每页 6000 字以内，一次批准合计 24 万字以内，超了用 `limit` 说；`change-full.ts`）。命令、内容、文件名里看不见的字用同一个函数写出来（`hidden-characters.ts`）；很长的路径省中间、留结尾，省了多少在 `pathCut`。卡片画法在 `src/safety/approval-content.ts`。这些只管显示，真正写入和运行的还是原来那份请求。测试 `tests/approval-card.test.ts`、`tests/task-change-preview.test.ts`；真窗口里看用 `scripts/dev/approval-card-look.ts`。记录 `docs/claude/2026-12-25-approval-card.md`。文字在 `shared/foundation/task-preview-notes.ts`，英文在 `shared/foundation/ui-copy.task-preview.en.ts`。混着长得像英文字母的别国字母的词在卡下面点名（`lookalike.ts`）；卡弹出以后那个文件又被写过，按允许也不放行（`policy.ts` 的 `stillSame`，`service.ts` 按下时再看）。
- **金标准钉着用户的 Claude 看到的一切**（`tests/app-tools-golden.test.ts`）：目录和说明、每个工具的档和标志、三方互通开关时有哪些工具、每个工具在七种调用方式下的回答、弹窗文字、提示、记录、对主机做了什么、撤回；手册（`read_handbook`）的文字也在里面。所以改功能清单（`shared/settings/capabilities.ts`）或设置目录的文字，这个测试也会失败：确认是有意的改动，重新生成即可。
- **Claude 助手的参数和核对。** `--tools ""`、`--mcp-config`、`--strict-mcp-config`、`--allowedTools`、`--settings` 里的拒收别的会话消息（`crossSessionInbound: "refuse"`、拒绝 `SendMessage`/`ListAgents`，经 `electron/brain/claude-settings.ts` 合进同一个 JSON，任务进程同样，2026-11-25）这些是安全底线（brain-interface 3-6、1-21）。改之前先拿出证据，核对失败时整轮停。
- **`codex.ts` 是旧代码。** 没有引用，先不要删（删除要用户确认），也不要当成正在用的东西。

## 7. 和 Claude 有关的地方

这一部分和 Claude 的依赖最多，按 `handbook/brain-interface.md` 的编号：

- **3-1～3-3 内部通道登记**：MCP 的 stdio 协议版本、`claude mcp add`、`claude mcp list` 的输出格式（`electron/safety/agent-channel/claude-code-link.ts`）。版本对不上，工具列表是空的，不是安全问题；格式认不出时只提示，不改。
  - **登记是一个插口**（I-246 第 3 步，`electron/safety/agent-channel/link-slot.ts`）：`ChannelLink` 有 `mode`（`self` 应用自己登记 / `install` 安装时由那个 agent 登记）、`serverName`、`setup`（给复制的条目）、`link`（看一眼；`self` 还会登记或改指向）。接线（`electron-wiring.ts`）只调 `channelLinkFor()`：版本文件里通道插口的 agent 有自己的一块（现在只有 `claude-code` → `CLAUDE_CODE_CHANNEL_LINK`，就是原来的做法）就用它，别的 agent 一律是 `install` 形状，它在运行期只跑一条只读的查看命令或读一个文件，什么都不写，面板上也不出「重新接上」。给复制的那一行里 agent 的程序怎么写（I-272 第 1b 步）：终端里敲 agent 的命令找得到时照旧只写命令；找不到时（Mac 上只有桌面应用里带的那一份）`setup` 多收到一个 `program`，是应用找到的完整路径，由版本的客户端写进那一行（`setupProgramWord`；`self` 形状和 Windows 永远收不到）。
  - **版本的通道客户端走登记表**（I-246 共用部分第 1 项，`electron/safety/agent-channel/clients/`）：`channelLinkFor()` 从 `clients/index.ts` 的表里按 agent id 挑。表里内置的只有 Claude 版自己登记的那一条（`self`）；版本分支在 `clients/edition-clients.ts` 里加自己的 `InstalledClient`（文件放 `clients/<agent>.ts`，两处都在 `edition-thin.json` 的允许范围里），它一律包成 `install` 形状。客户端可以给 `linkedNote`（接上后补一句怎么断开）和 `configFile`（只读看一个文件；默认的文件口 `READ_ONLY_CHANNEL_FILES` 只有读；那个文件读不到时，可以再给 `others`：agent 换一种装法时放服务器的其他文件，同样只读，有一个写着就算接上）。
  - **哪条登记算自己的**（2026-12-21，`docs/claude/2026-12-21-connector-follow.md`）：启动行要正好是这个配置的，并且配置里有记录（`interconnect.json`）或者登记上有软件自己的记号（`setup-text.ts` 的 `REGISTERED_BY_APP`，`claude mcp get` 读）。记录会随配置文件夹换掉，记号不会。两样都没有的不动，由控制窗口顶上的横条问用户（`shared/safety/channel-link-attention.ts`、`src/safety/ChannelLinkNotice.ts`）。点完只有真接上了才说「接好了」（`channelLinkAfterClick`）。变异 CL1～CL10。
  - 守约测试 `tests/channel-link-slot.test.ts` 对两种形状都跑：只登记这一条通道、别人的同名登记不动、`install` 形状运行期不写任何配置（假的文件口和命令口，写一次就失败）；登记表里每一个 `installed` 客户端（加一个测试自己登记的）都用"写一次就失败"的文件口跑一遍。变异 LS1～LS7（`scripts/dev/mutations/safety.json`、`foundation.json`）。
  - **安装时接通道的版本有一份 setup 文件**（I-246 共用部分第 8 项，照 deep 的 D-016 做成通用的，`electron/safety/agent-channel/setup-file.ts`）：`install` 形状的版本在通道启动时往自己的配置里写 `agent-channel-setup.json`（`serverName`、`json`、`yaml`、`profileDirectory`、`updatedAt` 五项），给安装它的 agent 照着登记。不含口令：口令只在 `agent-channel.json`，这里不读；启动条目的环境变量只许 `ELECTRON_RUN_AS_NODE`，带 `--token`/`--api-key` 这类参数也拒绝写。Claude 版自己登记，不写这个文件。测试 `tests/agent-channel-setup-file.test.ts`；变异 CSF1～CSF3；数据地图的「内部通道」一行已登记。
  - 开发版的登记名只给版本文件里的开发版配置文件夹（`shared/foundation/edition.mjs` 的 `isDevelopmentProfile`），不再是"任何以 -dev 结尾的文件夹"。
- **"谁转过来的"**（I-246 第 3 步）：通道的弹窗、提示、登记的话、工具说明和 MCP 小程序的说明写的是通道插口的 agent（`SLOT_AGENTS.channel`），任务进程和它的批准小程序写的是任务插口的 agent（`SLOT_AGENTS.tasks`）。`shared/safety/agent-channel-catalog.json` 仍按 Claude 版的名字写，两个读它的地方（`shared/safety/agent-channel.ts` 的 `inChannelAgentNames`、`scripts/soft-hearts-mcp.mjs` 同名函数）换成通道 agent 的名字；Claude 版原样不动。
- **这一版没有的功能**（I-246 第 3 步，版本文件的 `lacks`：`tasks`、`assistant`）：`electron/safety/edition-lacks.ts` 是这一版没有时主进程的回答。任务的接口全都还在，但不碰任务服务：列表空、开关关着且开不了、其余一律回"这一版没有……"（`claude-tasks/ipc.ts` 的 `registerClaudeTaskIpc` 和 `ClaudeTaskSwitch` 都看这一项）；助手服务不建（`createAssistant(wiring, lacking)`），它的接口照样用原来的名字登记、回这句话（登记器 `answeredWithout` 把每个操作换成答案，模块自己的操作一次都不跑），转换不建，转换的四个通道工具照实说。`verifyTaskInit` 和批准服务一条没动。测试 `tests/edition-lacks.test.ts`，变异 EL1～EL11。
- **3-4 工具分级和 `userWords`**：应用核实不了用户原话，只能靠调用方守规矩。换调用方的大脑，要重新评估这一档。
- **助手的两个小文件**（`<配置>/assistant/prefs.json`、`history.json`，`electron/safety/assistant/store.ts`）：读不出来或别的版本写的，第一次要写之前先复制成 `原名.unreadable-时间`，复制不了就拒绝保存（c641，`electron/foundation/unreadable-sidecar.ts`）。「清空」把对话留的底也一起删。测试 `tests/unreadable-sidecar.test.ts`，变异 `C641-assistant-*`。
- **3-6 Claude 助手**：`electron/safety/assistant/process.ts`，`claude -p` 的 stream-json、`--tools ""`、`--allowedTools mcp__soft-hearts-assistant`、`--permission-prompts none`、启动报告核对。安全底线。
- **4-1～4-4 Claude 任务**：`electron/safety/claude-tasks/process.ts`（参数、启动核对 `verifyTaskInit`、事件读取）、`permission-server.ts`（批准服务）。换大脑时，批准通道必须先接上，否则任务功能整体关掉。
- **6-6、6-7、6-8**：版本号、登记失败的分类、界面里写"Claude"的字样。
- **2-4a 求助卡的危险判断**：不是这部分调模型，是 2-4 反应判定那一次调用多一个字段（`shared/safety/judge-field.ts`）。模型判断偏了，会多弹一次卡或漏掉，本机的短语判断是兜底。什么时候问、什么时候不问，迟到的结果怎么认人，见 `docs/claude/2026-12-26-danger-judge-alone.md`；改提示词以后用 `scripts/dev/danger-judge-exam.ts` 拿一张卷子再问一遍；守它的测试 `tests/danger-judge-alone.test.ts`，变异 `DJ-*`。迟到的判断按那句话说出来的那一晚算（`state.ts` 的 `canShow`），过了早上六点，「我现在安全」对它仍算数。
- **助手一轮里的主机调用编号全记、不设上限（c600）**：`call-order.ts` 的 `usedIds` 随这一轮（一个 Claude Code 进程）生灭，重复编号一律 `mismatch`，第 257 个新编号照常配对。测试：`tests/c600-call-order-no-cap.test.ts`。
