# 设置和控制窗口框架（settings）

给别的 agent 看的部分说明。总入口见 handbook/for-other-agents.md。

## 1. 这部分做什么

用户在设置里改的东西怎么存、怎么检查、怎么发到各处。还有陪伴命令：用户说"置顶""隐藏""呼吸大一点""跟着鼠标""读的声音小一点""别读了"，这些要真的生效，并且不会因为旧选项晚到而覆盖新的选择。控制窗口的导航和布局也在这里。

用户感觉到的是：改了设置马上生效，关掉再开还在，说了一句命令她就照做。

## 2. 文件在哪

- 三个文件夹：`electron/settings/`、`shared/settings/`、`src/settings/`。
- 公开页：
  - `electron/settings/index.ts`（导出 `SettingsStore`、`validateSettings`、`CompanionCommandHost`、`UiLanguageStore`、`applyFirstLanguageHint`、`applyAppearance`（I-264 外观：选择 → nativeTheme，`electron/wiring/theme-wiring.ts` 调它；规矩在 `docs/ui/design-system.md`）等；后者见下面"第一次安装的语言"）
  - `shared/settings/index.ts`（导出 `CAPABILITIES`、`CompanionCommandView` 等；`DEFAULT_SETTINGS` 和 `CLAUDE_MODEL_ALIASES` 从基础层 `shared/foundation/defaults.ts` 转出）
  - `src/settings/index.ts`（导出 `ControlNavigation`、`mergeSettings`、`settingsStartup` 等；后者让窗口在第一次读设置之前就开始听 `desk:settings`，启动期间漏掉的变化在接上处理时重读一次，2026-11-26，`docs/claude/2026-11-25-first-turn-empty.md`）
- 接线：`electron/wiring/settings-wiring.ts`，入口 `wireSettings(needs)`；另有 `wireSaveSettings(prepare, applied)` 和 `wireSettingsSync(steps)` 接收 main.ts 给的步骤表。
- 留在 `electron/main.ts` 的：
  - 两张步骤表：`saveSettings` 的顺序和 `sync` 的顺序，都由 main.ts 给出；
  - `companionCommands` 的引用（聊天一轮和窗口事件要用），退出时由 `releaseCompanionCommands(...)` 关掉；
  - 设置存储本身的创建（ready 链里）。

## 3. 从哪进、谁调用它

- main.ts 调用 `wireSettings(...)`，然后 `settings.register(partIpc('settings'))`。
- `saveSettings` 是有序步骤：
  - 写盘前 11 步（`savePrepare`），设置自己的有 `keepHostIntents`、`keepStaleAssetClears`、`modelChangeClearsMotion`；
  - 写盘后 3 步（`saveApplied`）。
  - `saveSettings` 的第四个参数 `cardStays`：这次只改跟模型的那一份声音，角色卡不跟着动（只有改语速、撤回声音的工具用，界面不传）。
  - 写盘前的步骤可以把自己开始的写入交给 `save-steps.ts` 的 `saveWrites`（2026-12-20，Codex T-1697、T-1703；现在只有 `saveCardPersona`：改了角色声音时同步写角色卡，`card-voice-follow.ts`）；保存要等这些写入都结束才返回。试听因此不会读到还在被改的卡。
  - 角色卡写失败不再让保存失败（2026-12-20，DeepSeek c605 第 3 条、Codex T-1720）：这张卡就欠着这个声音，随角色卡一起发给窗口（`CharacterCardState.voiceOwed`），下次任何保存或下次启动（`cards-ready-wiring.ts` 的 `payOwedAtStart`，在按模型补声音和所有迁移之前）补写。欠着时声音面板和试听按钮的名字按补写之后的卡算，试听不放，提示一次原因（`CARD_VOICE_OWED_MESSAGE`）。
  - 哪条记录证明"这是用户最后一次明确的选择"（2026-12-20，Codex T-1749、T-1752、T-1768、T-1770、T-1771、T-1773、T-1775，记录 `docs/claude/2026-12-20-deepseek-c604-fixes.md` 末节）：选择存在 `settings.json` 的 `cardVoiceChoices`（`shared/foundation/card-voice-choice.ts`），和这次选择是同一次原子写入，新选择在同一次写入里替换旧的；归宿主管（窗口改不了，恢复默认保留，`host-records.ts`）。卡记 `voiceRev`（声音每变一次加一）和 `voiceSettled`（处理过的最大选择编号）。规则在 `shared/voice/card-voice-owed.ts` 的 `choiceStanding`：已处理、已经是了（只写标记）、欠着（版本和原声音都对得上才写）、放下（卡后来被别的途径改过）。卡的写入用 `saveWrites.after`，设置写成功后才开始。只换模型不算选择。卡自己的声音编辑（`saveCharacterVoice`）在同一次卡写入里把待处理的选择标成已处理。放下的选择和旧版本 `card-voice-owed.json` 里的记录（一律不写，理由"没法确认"）只由控制窗口在看得见时显示一次（`src/cards/card-voice-set-aside.ts`），显示后经 `cardVoiceNoticeShown` 回报才算说过。
- `sync` 是 12 步，由 `wireSettingsSync` 按原顺序排，`broadcastSettings`（发 `desk:settings`）是设置自己的。
- 陪伴命令的几个处理函数（`scopedHost(..., false)`，两个窗口都能调，桌宠要能回答）：`chooseCompanionCommand`、取景相关的 `beginPetFraming`、`completePetFraming`、`reportPetFramingState`、`noteManualCameraChange`。这是原来的写法，没有改。
- IPC 总数：接线文件 `electron/wiring/settings-wiring.ts` 里有 7 处 host 调用（2026-11-16 核实：379–382 行是取景相关的 4 个，395 行的 `chooseCompanionCommand` 是陪伴命令的入口，396–397 行是读写设置）。陪伴命令的几组（置顶、显示、呼吸、跟随鼠标、朗读音量、停止朗读）都经 `chooseCompanionCommand` 这一个处理函数进入，分类在 `electron/settings/companion-command-intent.ts`，不各占一个 IPC。
- 时钟和生命周期：这部分没有时钟条目。`sync` 是设置改动后的扇出，不是时钟。

## 4. 它守着的规矩

- **密钥只在主机，用系统安全存储加密。** `publicSettings`（`electron/settings/settings.ts:55`）把密钥去掉后才发给窗口。测试：`tests/backend.test.ts:212`（发给窗口的设置里没有密钥）、`tests/i070-drama3.test.ts:339`（付费语音的密钥不在发出去的设置里）；系统安全存储不可用时，语音密钥不退回明文保存，`tests/backend.test.ts:241`。
- **`callHangUpMin`（I-298，通话多久没人说话就挂断，分钟）**：旧配置没有它读成 0（永不），不在清单里的值也读成 0（`validation.ts`）；一个不带它或带了乱值的保存保留已存的值（`save-form.ts` 的 `SWITCHES`）。清单和读法在 `shared/foundation/call-hang-up.ts`。
- **`smileEyesOnReturn`（T-956，「她回头看你时，笑眼先松一点」）**：默认关，旧配置没有它读成关，只有明确的 true 才开（`validation.ts`）；不带它或带了乱值的保存保留已存的值（`SWITCHES`）；小窗的舞台在 `applySettings` 里用它开关表演层的 `reaction.enabled`（运行时，不用重启）
- **`easyStand`（I-292，「她站着时松一点」）**：默认开，旧配置没有它读成开，只有明确的 false 才关（`validation.ts`）；不带它或带了乱值的保存保留已存的值（`SWITCHES`）；小窗的舞台在 `applySettings` 里用它开关站姿那层（`setStanceOn`，运行时，不用重启；关掉时她缓缓回到以前的站法）
- **`waitForAnswer`（I-304，「她会等你回答」）**：默认关，旧配置没有它读成关，只有明确的 true 才开（`validation.ts`）；不带它或带了乱值的保存保留已存的值（`SWITCHES`）；开关在用户画像页（`src/memory/WaitForAnswerSection.ts`），主进程每次用到时现读（`electron/wiring/initiative-moments-wiring.ts`）
- **`callEarlyThink`（I-257，「打电话时先想好」）**：默认关，旧配置没有它读成关，只有明确的 true 才开（`validation.ts`）；不带它的保存保留已存的值。通话开着时改了，下一次检查就生效（`electron/wiring/call-early-wiring.ts`、通话状态的 `early`）。
- **保存设置时，坏值不当成"清除"或"回到出厂"**（L-04，`save-form.ts` 的 `validateSettingsSave`，保存处理器和 `SettingsStore.save` 都用它，在任何保存步骤之前）：只有窗口送来的 `""`（「清除已存 Key」）才清掉密钥；密钥字段不是字符串、顶层的镜头/连接/桌宠/朗读声音/任务设置/语音输入/朗读不是对象、顶层开关缺或类型不对，都当成"没送"，保留存着的值；数组和非对象的表单照旧拒绝。完整表单的结果和 `validateSettings` 完全一样。`SettingsStore.load` 和语音运行时共用的 `validateVoiceInput`、`validateTtsConfig` 不走这条（那里缺 Key 必须是 `""`）。段内缺字段或越界仍按 `validateSettings` 夹到边界或默认。测试 `tests/l04-save-settings.test.ts`，变异 `L04-*`。
- **保存只改送来的人自己改过的栏**（c638-7，2026-12-24，`docs/claude/2026-12-24-audit-c637-638-settings.md`）：`saveSettings` 的第三个参数 `seen` 是那张表单照着改的那一份；主进程只把两份的差别放到最新的设置上（`shared/settings/merge-changes.ts`，窗口合并草稿也用它）。加新的一栏不用在这里登记。不带 `seen` 的（脚本）整张算数。测试：`tests/settings-save-changes-only.test.ts`。合表单在排队轮到时做（见下一条），回信给发出那一刻的设置。
- **写设置只有一种写法：`store.update(current => 新的)`**（c641-5，2026-12-24，`docs/claude/2026-12-24-review-c641-settings.md`）：改动在排队轮到时对着最新那份算，不会把排在前面还没落盘的改动盖掉。以前的 `persist(整份)`、`settled()`、给 `current` 赋值都没有了，写了编译不过；只改这一次运行、不写盘的用 `store.hold(current => …)`。要旧值（记录、修订号）就在改动里记下 `current`，不要在外面先读。改动里不读 `store.current`，也不用在外面从它取出来的值（大小、缩放这类要在改动里从给到的设置算）：测试会红。测试 `tests/settings-one-way-to-write.test.ts`，变异 `C641-5-*`；测试里的假设置库用 `tests/helpers/settings-ports.ts`。
- **这次解不开的语音密钥原样留着**（c638-5，`locked-keys.ts`）：系统加密存储用不了时，密文每次保存都写回；填了新的、服务换了地址、恢复默认设置才没。测试：`tests/voice-keys-locked.test.ts`。
- **重新选台上的同一个模型不清动作**（c638-6，`stage-model.ts` 的 `withStageModel`）；**界面语言的文件用不了时先留底再写**（`electron/foundation/unreadable-sidecar.ts`，以后加的小设置文件都用它）。测试：`tests/model-file-replaced.test.ts`、`tests/unreadable-sidecar.test.ts`。
- **聊天里的一句小操作**（2026-12-23 从聊天一轮里挪出来）：认不认、怎么回在 `command-turn.ts`，接线 `electron/wiring/brain-command-turn-wiring.ts`。票只给你本人被接受的这一句（`source: 'current-human'`）；任务被换掉或对话变了就不说回执。回执怎么读出来见声音部分的 README。测试 `tests/brain-gates.test.ts`、`tests/command-receipt-voice.test.ts`。
- **陪伴命令只给它对应的目标**：先核对调用的窗口是不是对的，再排队提交，过期的选择要作废（修订号）。测试：`tests/companion-command-host.test.ts`、`tests/companion-command-adapter.test.ts`、`tests/companion-visibility-intent.test.ts`、`tests/companion-follow-mouse-intent.test.ts`、`tests/companion-readout-volume-intent.test.ts`、`tests/companion-stop-readout-intent.test.ts`。
- **置顶要走修订号。** 旧的写入不能覆盖新的设置。测试：`tests/pet-always-on-top-host.test.ts`（去掉 `keepHostIntents` 步骤，会失败）。
- **置顶命令的目标要检查：调用的窗口必须可见。** 测试：`tests/r41-visibility-host-path.test.ts`。注意：这一条有一个原有的覆盖缺口，去掉它没有测试失败，见第 6 节。
- **saveSettings 和 sync 的顺序是金标准钉着的。** 测试：`tests/wiring-golden.test.mjs`（`order.saveSettings` 43 行，`order.sync` 77 行）。
- **默认值。** 点穿透默认开（决定：`shared/foundation/defaults.ts:18`，`clickThrough: true`）；用户自己关掉后，下次启动保持关。测试：`tests/click-through-default.test.ts:13`（新配置默认开；存过的选择关或开都保留）。
- **点穿透只听用户自己的设置（I-223，2026-11-26）。** 显示/隐藏桌宠（托盘项、Ctrl+Alt+P、关桌宠窗口）只改"显不显示"，照按下时要的写（不是轮到时再翻一次），不碰点穿透（`click-through.ts` 的 `shownOrHidden`；Ctrl+Alt+P 现在就是单纯显示/隐藏）。会改它的只有用户自己的选择：设置页、托盘「恢复鼠标交互」（`rescueFromTray`，显示并关掉）、恢复桌宠（把桌宠整体设回默认，点穿透跟着回默认）、恢复默认设置、内部通道/聊天卡片。每一次改变都在体验记录里写一行 `setting`（`via`：settings / tray / recover / reset / agent / chat），没变不写。测试：`tests/click-through-keeps-setting.test.ts`，变异 CT1–CT7。

## 5. 测试在哪

- `node scripts/dev/ops.mjs owned settings`：只跑这部分相关的测试。
- test-parts.json 里 owner 是 settings 的文件有 39 个。
- 最重要的几个：
  - `tests/r41-visibility-host-path.test.ts`（35 个函数，sync 和它的步骤）
  - `tests/pet-always-on-top-host.test.ts`
  - `tests/companion-framing.test.ts`、`tests/companion-breath.test.ts`
  - `tests/control-navigation.test.ts`、`tests/control-navigation-roots.test.ts`
  - `tests/wiring-golden.test.mjs`、`tests/wiring-parts.test.ts`

## 6. 改的时候小心

- **两张步骤表和它们的顺序。** 调换 `saveTtsKey` 和 `saveStopsSpeech`、或 `syncPetWindow` 和 `syncFatigue`，金标准会失败（记录里做过）。改顺序要先说明为什么。
- **读 main.ts 的测试是用帮助文件（`tests/helpers/wiring-source.ts`）来读的。** 改指向的时候断言不能放松。
- **已知的覆盖缺口**：`r41-visibility-host-path` 里，"置顶目标的调用窗口可见检查"去掉以后没有测试失败（4a 记录写的原有缺口，不是改指向造成的）。改这一行时要自己补测试。
- **`companionCommands` 的引用还在 main.ts**：要搬的话，先处理退出的 `releaseCompanionCommands` 和聊天一轮读它的地方。
- **`saveSettings` 的步骤是 main.ts 给的**：别的部分搬走时，要带走自己那一步，顺序表留在 main.ts。

## 7. 和 Claude 有关的地方

- **2-2 模型档位**（I-222，2026-11-26 起）：设置页「聊天模型」是四个选项：Opus（默认，存的值是空）、Sonnet、Haiku、跟随 Claude Code 的默认（存 `follow-default`）。空值启动时带 `--model opus`，只有 `follow-default` 不带 `--model`；含义只在 `shared/brain/claude-model.ts` 的 `chatModelArgument` 一处。以前存的 `opus` 显示成 Opus（默认）；别的 Claude 名字（fable、完整模型号）作为额外一项原样保留。账号用不了 Opus 时，应用自动把它存成 `follow-default` 并在聊天页说一次（`electron/brain/chat-model-fallback.ts`、`electron/wiring/chat-model-fallback-wiring.ts`）。跟随默认时上游一改默认，她的说话风格仍会悄悄变（手册"已知缺口" 2-2）。
- **记忆钉住**（I-222）：`settings.json` 的 `provider.memoryModel` 决定她的记忆归在哪个分区，换聊天模型不再换记忆。老配置第一次被 0.2.0 读入时，按它当时的聊天模型钉住并立刻写回同一个文件（2026-11-27 T-654 起照保存的规矩写：文件里残留的明文密钥字段和名字像密钥的未知字段不写回，四个密文字段原样保留，测试 `tests/cx654-first-pin-write.test.ts`，变异 `CX654-*`）；之后任何保存（窗口、内部通道、恢复默认设置）都保留存储里的值，窗口和通道送来的值一概不认（`electron/settings/memory-pin.ts`）。改它只能靠恢复整份配置备份。
- **宿主自己的记录**（C-517）：`settings.json` 里不是用户选择、只给宿主看的东西（她的记忆归在哪、换成乐器声那一次的记录），任何整份写入（包括「恢复默认设置」）都不抹掉，只在 `electron/settings/host-records.ts` 一处管。加新字段时在 `tests/c517-settings-host-records.test.ts` 里说清它是用户的还是宿主的。
- **预装模型换了安装文件夹**（2026-11-26，`docs/claude/2026-11-26-update-blank-card.md`）：`settings.json` 存的舞台模型是绝对路径。读不到、而且它是另一个安装文件夹里的预装模型（Gene、One、Mumi）时，`load()` 问 `relocateUnreadableModel`（由 `electron/wiring/actions-wiring.ts` 的 `startMotionStores` 在读设置前装上，`electron/cards/bundled-character-models.ts` 的 `relocateBundledModel`），换成这次安装自带、校验过的那一份。读得到的路径、用户自己的模型照旧（读不到就空着，不猜）。读的时候不改存着的路径，下次保存设置时才写成新路径。
- **读不出的 settings.json 不当成"没有"**（L-02 #2，2026-11-26，`docs/claude/2026-11-26-l02-power-cut.md`）：文件在、却读不出（断电写了一半、全是零、空的、不是对象、本版校验不过）时，`load()` 把它改名为 `settings.json.unreadable-<日期-时间>` 留在配置文件夹，这次用默认值，之后保存写一份新的；打不开（被占用、没权限）或挪不走时原地不动，这次所有保存都拒绝（`UNREADABLE_SETTINGS_SAVE_REFUSED`）。两种情况启动时都弹一次说明（`unreadable-settings.ts` 的 `tellUnreadableSettings`，接在 `startUiLanguage` 里；说明写出配置文件夹的路径、她会照角色卡带着模型出现、哪些要重新设），`SettingsStore.unreadable` 能读到是哪种。测试 `tests/l02-settings-unreadable.test.ts`，变异 `L02-2-*`。默认设置没有舞台模型，所以卡读完后 `restoreModelAfterUnreadable`（接在 `electron/wiring/cards-ready-wiring.ts` 的 `startCardStore`）按当前角色卡找回她的模型，和角色切换用同一个查法（`electron/cards/card-model-asset.ts`）：挪开的那种写进新的 settings.json，原地保留的那种只在这次运行的内存里、什么都不写；读得出的文件、没关联模型或模型也没了的情况都不动。测试 `tests/l02f-unreadable-model-back.test.ts`，变异 `L02F-*`。
- **读不出 settings.json 时，「她自己看一眼」是关的**（2026-12-25，`docs/claude/2026-12-25-privacy-promises.md`）：`unreadable-settings.ts` 的 `unreadableSettingsDefaults()`；坏文件收到一边以后还没存过新的，下次打开也照样关。以后加默认开着的感知开关，也写进这个函数。
- 设置页上写着"Claude"的字样（状态、按钮）是界面文字，换大脑时要改（brain-interface 6-8）。
- 陪伴命令本身不调用 Claude。

## 第一次安装的语言（I-219）

装的 Claude 在第一次启动前问"中文还是 English"，把答案写进 `.local/first-language.txt`；`first-language-hint.ts` 在界面语言读取之前读一次：配置全新（没有 `ui-language-settings.json` 也没有 `settings.json`）才用，存成界面语言偏好，文件读完就删；不覆盖已存的选择，不认识的值忽略。记录 `docs/claude/2026-11-25-first-language.md`。
