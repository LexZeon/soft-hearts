# 聊天插口（I-246 第 2 步）

接线板上的第一个插口：大脑接口第 1 组"聊天"（`handbook/brain-interface.md`），加上第 6 组里聊天出错的分类和帮助页。记录：`docs/claude/2026-11-27-i246-step2-chat-slot.md`。

## 它是什么

插口按"一段聊天"来定，不按"起一个装成 Claude Code 的进程"来定。一块实现可以在应用里直接说对方的协议（直连），也可以起一个中间的小程序（转接），都接在同一个接口上。

- `contract.ts`：接口。
  - 实现这边要提供 `ChatSlot`（`open` 开一段聊天，开得早就是预热）和 `ChatLine`（`send` 发一轮、`stopTurn` 中途停、`close` 收尾）。
  - 实现这边要调用 `ChatTurnSink`：`report` 启动报告（带了哪些工具、是哪个型号）、`answered` 有回应了、`delta` 一段字、`toolWanted` 想用工具（必须如实报）、`end` 这一轮结束（只一次）。
  - 应用这边拿到的是 `ChatConversation`。
  - 接口里没有任何 Claude Code 的参数名或事件名。失败只落在 `shared/brain/claude-failure.ts` 已有的几类里。
- `board.ts`：板子自己的检查，对任何实现都生效，不靠实现自觉。
  1. 启动报告里有工具，或者没说清，就不放行：这一轮失败，这段聊天关掉。
  2. 没见到干净的启动报告之前，一个字都不放。
  3. 一轮里对方报出要用工具：这一轮和这段聊天都停，之后的字不放。
  4. 一轮只完成一次。结束以后、用户停下以后、收尾以后来的字和结束都丢掉。
  5. 首次回应的时限：插口的时限再加 1 秒（`BOARD_DEADLINE_GRACE_MS`），一直没回应就按"连不上"（`network`）结束、关掉这段聊天。有回应、正在中途停的不算。
  6. 认不出的结束不当成功；空回复是失败（`empty`）；不在已知几类里的失败算 `other`；成功时交给应用的字只算板子放过去的。
  - `guardLine(slot, line)` 把这些检查套在任何一块实现外面。Claude 版自己的两处跑一轮的地方（`claude-process.ts` 的常驻进程、`claude.ts` 的 `streamClaude`）每一轮也过同一个 `ChatTurnWatch`，排在 Claude Code 自己的检查后面，只会多停，不会少停。
- `launch.ts`：聊天程序从哪起，只这一处。（2026-12-22 起可以多带一个 `quietFolder`，只有 Claude Code 用，见 `../claude-quiet/`。）三个起聊天进程的地方都问它：`streamClaude`、`PersistentClaudeChat`（常驻和备用进程）、`initiative/inner-loop/warm-line.ts`（待命的反应判定）。实现自己登记怎么找程序（`provideChatLaunch`），这里按版本文件的 `slots.chat` 挑。这次运行里找到过、现在找不到（多半在自己更新），先等最多 4 秒再找，还没有才说找不到（2026-12-25，`tests/chat-launch-while-updating.test.ts`）。块可以在 `ChatLaunch.env` 里加几个普通变量（I-246 共用部分第 6 项：比如转接用应用自己的 Electron 当 Node 跑要的 `ELECTRON_RUN_AS_NODE=1`），两处启动点用 `withLaunchEnvironment(claudeEnvironment(), …)` 叠在上面；名字像密钥的、Claude Code 自己的 `ANTHROPIC_*`/`CLAUDE*`、值像密钥的，开始前就拒绝（`tests/chat-launch-env.test.ts`，变异 LE1～LE3）。Claude 版这一块不加。
- `claude-code/`：Claude 版这一块。
  - `descriptor.ts`：它的定值：agent 名 `claude-code`、首次回应时限 30 秒、两页帮助。
  - `facts.ts`：把 Claude Code 的 stream-json 事件翻成板子的话，条件和 `ClaudeStreamReader` 的一样（测试逐个事件对过）。
  - `slot.ts`：`claudeChatSlot`，一段聊天就是一个 `ClaudeChatProcess`。

插着哪一块由接线决定：`electron/wiring/chat-slot-wiring.ts` 的 `pluggedChatSlot()` 读版本文件的 `slots.chat`。现在主进程从它拿"需要处理"面板的两页帮助。

## 宿主从插口拿她的聊天（I-246 第 4 步）

- `engine.ts`：`ChatEngine`，宿主驱动她聊天用的那一层（打字、语音、通话、她再看一眼都经它的 `stream`）。接线 `pluggedChatEngine(options)` 向插着的那一块要：
  - 块自己带引擎就用它的：别的版本的块写在 `ChatSlot.engine` 上；Claude 版那一块的引擎在 `claude-code/engine.ts`（`claudeChatEngine`，接线的 `chatEngines()` 按块挑；不挂在块上，是因为会话池加载时会读聊天设置，而聊天设置又加载大脑的公开页，挂上去会成环）。Claude 版就是原来的会话池（`session-pool/`：每个角色一个热进程、备用、预热、换班、启动门、首句路径），一个字没变。这种引擎必须自己让每一轮过板子（Claude 版在 `claude-process.ts` 和 `streamClaude` 里）。
  - 块不带引擎就用宿主的 `slotChatEngine`：每一轮开一段聊天、发一轮（整个窗口在提示词里，和以前每条一个进程那条路一样）、收尾，板子套在外面（`one-turn.ts`）。什么都不留热，所以预热、待命、可见性都没事可做。
- 为什么落在这一层而不是 `ChatLine`：Claude 版的会话把进程、记忆窗口对齐、提示词组装、通话的小画面、换班绑在一起；在 `ChatLine` 上重搭会动到最热的那条路。在这一层 Claude 版原样不动，简单的块从下面插进来。
- `one-turn.ts`：`runOneTurn(slot, 打开选项, 输入, signal, onDelta, 上限)`，宿主驱动任何"一段聊天样子"的块的唯一办法；失败交回 `ChatSlotFailureError`（带板子定下的类别 `failureKind`，"需要处理"面板直接用它，不再从别的程序的话里猜）。
- 用量：`ChatTurnEnd` 成功时可以带 `usage`（`ChatUsage`：输入、输出、写缓存、读缓存的词元，等价费用）；板子只把干净结束那一轮的交出去（停下的、失败的、安全停止的没有）。每一轮结束时引擎告诉宿主一次（`ChatEngineOptions.usage`），宿主交到唯一的出口 `../turn-usage.ts`（`'chat'`），体验记录只记数字，"不知道"不记成 0。
- 守约：`tests/chat-engine-contract.test.ts`（Claude 版引擎每条一个进程和常驻两种、宿主的引擎配照剧本的假块和进程内直连假块；接线表里每一块都要在里面）、`tests/chat-slot-contract.test.ts`（多了进程内直连假块那一行）、`tests/fake-agent-chat.test.ts`（假版本文件下从头聊到尾）。变异 `HS1`、`HS2`、`HS6`、`HS7`、`HS9`、`HS10`。

## Claude 版的行为

一个字不变：启动参数、环境变量、热进程复用、首句路径、日志行都和以前一样。现有测试一条没改，金样没重录。唯一改到的钉值是 `scripts/lib/smoke-isolation.mjs` 的 `CLAUDE_DISCOVERY_SHA256`：发现脚本按版本文件里的命令名找程序，字节变了。

## 守约测试

`tests/helpers/chat-slot-contract.ts` 是一组约定，给它一个"造实现"的函数就能跑。`tests/chat-slot-contract.test.ts` 现在对两块实现跑：照剧本的假实现（`tests/helpers/scripted-chat-slot.ts`，不起进程，自己从不守规矩）和 Claude 版（底下是 `scripts/lib/fake-claude.mjs`，用 `SCENE:` 演每一幕）。版本自己的块不改这个文件（第五批）：在 `tests/helpers/<版本 id>-chat-worlds.ts` 导出 `CHAT_SLOT_WORLDS`（给这份守约）和 `CHAT_ENGINE_WORLDS`（给引擎守约，名字以块的 agent 编号开头），两份共用测试自己读进来（`tests/helpers/edition-chat-worlds.ts`）。

板子的单项检查、Claude 事件翻译和读法逐个对照、"读法被改坏时板子照样停"、程序从哪起、接线和帮助页：`tests/chat-slot-board.test.ts`。变异 `CS1`～`CS21`（`scripts/dev/mutations/brain.json`）。

## 已知的口子（留给第 5～7 步）

- ~~应用的聊天还没走插口~~（第 4 步做了：宿主经 `pluggedChatEngine` 要引擎，小调用经 `../small-call/`）。Claude 版自己的引擎内部仍直接用 `ClaudeChatProcess` 和 `streamClaude`，板子在那里是第二道；直连的版本（deep、open）只写一块 `ChatSlot`，宿主的引擎替它跑每一轮。gem 的转接装成 Claude Code，照 Claude 版的路接。
- ~~**环境变量**~~：做了（共用部分第 6 项），见上面 `launch.ts` 一条。密钥永远不经这里。
- **出错的话**：Claude 版自己的错句留在 `claude.ts`、`claude-process.ts`、`claude-start-gate.ts` 原处（版本文件的金样按文件钉着每一句）。插口上只有板子要说的五句（`ChatSlotWords`），Claude 版指向同样的常量。
