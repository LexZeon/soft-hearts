# Antigravity 块（gem 版，I-246 第 5 步；11-28 改成常驻）

soft hearts gem 的聊天插口上插的这一块：她的话和应用里所有小调用，都交给用户自己装、自己登录的 Google Antigravity 命令行 `agy`。记录：`docs/claude/2026-11-27-i246-gem-rebuild.md`（末节"接上新主线、改常驻"）。

## 它怎么接在接线板上

- 她的聊天：块自带引擎（`ChatSlot.engine`，`engine.ts`）。**一个 agy 一直开着**（`agy --input-format stream-json --output-format stream-json`，同一个进程连着聊很多轮）：软件打开、窗口出现、新对话或换角色之后先起好（什么都不发）；第一轮带整段窗口开场，之后每轮只发新的话（和 Claude 版常驻进程同一套 `planSessionTurn` / `composeSessionPrompt`，字一个没改）；agy 的 `text_delta` 一段段交给板子。板子（`../board.ts guardLine`）套在这段聊天外面，每一轮照样过它的检查。
- 换掉 agy 的时候：聊满 `residentTurns` 轮或 `residentChars` 字（"新聊天"开着时只按它自己的字数上限）、窗口对不上（清了聊天、改了话）、新对话、换角色、删聊天、闲太久、退出。agy 的 stream-json 没有取消这一轮的消息（发控制事件会让整段会话报错结束），所以**停下就结束整棵进程树**，然后马上再起一个等下一句。
- 走老路（每轮现起一个 agy、整段窗口重发，`../engine.ts slotChatEngine`）：没有对话身份的一轮、上一轮还没完时又来一轮、旋钮 `resident` 关掉。
- 引擎在第一次用到时才加载（`lazy-engine.ts`：它要的会话拼字模块会经 `edition-blocks.ts` 绕回来，加载时直接引会卡在半加载）。
- 小调用插口用同一块、不带引擎（`../../small-call/antigravity.ts`）：每次一个新 agy、一轮、看不了图、不留待命进程。**从不复用她聊天的 agy**：每个小调用的系统提示不同，而且不能看到她的聊天。
- 登记在 `../../edition-blocks.ts`（找程序的 `AGY_PROGRAM`）；版本文件的聊天、小调用、通道三个插口指向 `antigravity`，`lacks` 写了 `tasks`、`assistant`。
- **2026-11-29 起这块是默认的那条路**：插在板子上的是 `../gemini/` 的选路块（`gemChatSlot`、`gemSmallCallSlot`），用户存了 Gemini API Key 就改走直连，没存就把每件事原样交给这块（她的聊天照旧经这块自己的引擎）。存了 Key 时这块的 agy 一个都不起（`../gemini/README.md`）。

## 文件

| 文件 | 做什么 |
|---|---|
| `slot.ts` | 这一块：`open()` 开一段聊天（起不了 agy 时第一轮带着分好类的失败结束）；聊天那块带 `engine` |
| `engine.ts` | 她的聊天的引擎：一个 agy 一直开着、预热、对窗口、只发新的、换掉的时机、停下后再起一个 |
| `lazy-engine.ts` | 第一次用到时才加载 `engine.ts`，之前的调用按顺序排队 |
| `line.ts` | 一段聊天 = 一个 agy 进程、多轮：把 agy 的流如实报给板子（启动报告、有回应、字、想用工具、只一次的结束；用量按进程累计减出每一轮的）；停、收尾、出错都结束整棵进程树 |
| `session.ts` | 一个起好的 agy 和它已经说过的话（init 留着，别的事件等聊天来接） |
| `process.ts` | 找 agy（测试替身，再经共用的找程序）、起 agy（工作文件夹、agent 文件、拒绝表、读回核对）、结束整棵进程树；测试、替身环境、隔离配置里拒绝真 agy |
| `program.ts` | 共用找程序表里 agy 那一条（Google 安装器的位置、agy 自己的环境变量）；通道看一眼和聊天用同一条 |
| `tool-rules.ts` | 拒绝表；"能用的工具"怎么算（自定义 agent、整张拒绝表、不自动放行，三样都在才是空）；哪些步骤算对话 |
| `agent-file.ts` | 自定义 agent 文件（`tools: []`），系统提示原样放进正文；看不了图时那句话 |
| `history.ts` | 不在用户的 agy 会话历史里留她的聊天（11-28）：记下自己起的 agy 报的会话编号（流里的 `conversation_id`、它自己的日志 `--log-file` 里的 "Created conversation"），进程结束后先预演、再用 `agy conversations clean --yes <编号>` 一条条删；记号放在工作文件夹里，退出或崩溃后下次启动接着删；删不掉、认不准的不删，在聊天页说一次、记一行体验记录 |
| `workspace.ts` | 工作文件夹：路径不带用户名、只有本人能写、会话文件夹只有 agent 文件、清扫已经不在的进程留下的文件 |
| `failure.ts` | 失败分类（额度、太频繁、登录、型号、证书、网络、其他）；报错文字去掉主目录、用户名和令牌 |
| `models.ts` | 应用给的型号名换成 agy 的：读版本文件的型号表，旧的说法也认 |
| `descriptor.ts`、`knobs.ts` | 定值：agent id、首次回应时限、帮助页、板子停下时的五句；旋钮（含常驻的几个） |

## 守着的线

- 启动不带工具：三样都在才报"没有能用的工具"，不然把 agy 列的工具全报上去，板子拒绝；拒绝的那一轮根本不写给 agy（`tests/gem-agy-units.test.ts`、`tests/gem-agy-block.test.ts`、`tests/gem-agy-engine.test.ts`，变异 GEM2、GEM6）。
- 见工具就停：任何不是对话的步骤 → `toolWanted`，agy 连同子进程马上结束、之后的字节不读，常驻的那个也不再留着（`tests/gem-agy-block.test.ts`、`tests/gem-agy-engine.test.ts`，变异 GEM1、GEM7）。
- 一轮只完成一次：块自己的 `end()` 只交一次；agy 重复的结果按 `num_turns` 认出、不算下一轮的；板子再兜一次（变异 GEM3）。
- 停得下：用户停下的信号传到 agy，整棵进程树结束（变异 GEM8）。
- agy 不留着应用已经没有的东西：窗口对不上、新对话、换角色、删聊天、退出都结束它（变异 GEM9、GEM10）。
- 她的聊天进程够不到内部通道：拒绝表里的 `mcp(*)`、自定义 agent 的空工具、见工具就停。
- 真 agy 只在用户真用的时候起（变异 GEM5）。
- 她的聊天不留在用户的 agy 会话历史里，只删自己起的 agy 存的那几条（`history.ts`，`tests/gem-agy-history.test.ts`，变异 GEM13～GEM21）：编号只认 agy 对我们的进程亲口说的（流里的、它日志里的），不从列表里猜（列表没有文件夹和归属，用户自己的 "(untitled)" 认不出来）；进程结束后才删；每次先 `--dry-run` 预演，只出现这一条编号才删；删的命令永远只带一个编号、不带过滤条件（agy 的 clean 不带编号会匹配全部）；还在跑的另一个软件进程记下的不碰；冒烟的占位程序那里不删。删不掉（隔 10 分钟再试、试满 3 次）或认不准的照实说：聊天页说一次（`AGY_HISTORY_NOTICE`），体验记录 `agent-history` 一行（封闭的词，`../../agent-history.ts`）。旋钮 `forgetConversations` 关掉就不删。
- 守约：`tests/chat-slot-contract.test.ts`（13 条）、`tests/chat-engine-contract.test.ts`（自己的引擎 5 幕）；从头聊到尾 `tests/gem-chat-end-to-end.test.ts`。

## 没验证的

真 agy 一次都没调。真 agy 的报错原文、`agy mcp list` 的输出格式、一直开着的 agy 闲着算不算额度、同一个 agy 连着聊很多轮时它自己记的上下文会不会和应用发的窗口打架、stdin 断开 agy 会不会自己退出，都没在真机上看过；真 agy 验收清单在记录末节。
