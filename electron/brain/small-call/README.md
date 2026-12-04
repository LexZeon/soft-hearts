# 小调用插口（I-246 第 4 步）

接线板上的第二个插口：大脑接口第 2 组"小调用"（`handbook/brain-interface.md`）。记录：`docs/claude/2026-11-27-i246-step4-host-from-slot.md`。

## 它是什么

应用里所有一次性的模型调用都经 `smallCall()`：内心循环、反应判断（没有待命进程时）、心情调整员、停停说说、调度台、聊天笔记、日记、回顾、特别的日子、她的文件夹、看图的小调用（喂食、屏幕缩略图、她自己看一眼）、一起看、一起听、三人同框、出问题时的台词、个性化、角色理解、Unbound 展示。

- 单次、不带工具（任务必须是 `kind: 'chat'`、`writable: false`）、可带应用自己的系统提示词、可带图。
- 签名和以前的 `streamClaude` 一样：字经 `emit('delta', …)` 到，结束时交回用量（不知道就是 null），失败就抛错。所以调用的地方只是换了名字，Claude 版行为不变。
- 插着哪一块看版本文件的 `slots.smallCalls`（`pluggedSmallCalls()`）。
- 每次调用结束时把用量交到唯一的出口（`../turn-usage.ts`，`'small'`）：干净结束的带数字，失败、取消、安全停止的报 null（"不知道"），从不报 0。

## 一块要提供什么（`contract.ts` 的 `SmallCallBlock`）

- `agent`：版本文件里它服务的 agent。
- `pictures`：能不能带图。不能看图的块，带图的调用在发出去之前就被拒绝（`SMALL_CALL_NO_PICTURES`），什么都不发。
- `keepsWarm`：能不能为一个固定的系统提示词留一个待命进程（反应判断的 `WarmLine`，`initiative/inner-loop/warm-line.ts`）。`false` 时反应判断每次都走 `smallCall`（`mood/reactions/wiring.ts` 的 `reactionsWantWarmLine`）。
- 二选一：
  - `run`：自己的单次调用，板子的检查在它里面。Claude 版就是 `streamClaude`（`claude-code.ts`），每个事件先过 Claude Code 的读法、再过板子。
  - `slot`：一段聊天的样子（`../chat-slot/contract.ts` 的 `ChatSlot`）。每次调用就是开一段聊天、跑一轮、收尾，板子套在外面（`../chat-slot/one-turn.ts`）。直连的版本（deep、open）用这种。

别的版本在自己的代码里调一次 `provideSmallCalls(块)`，并在版本文件里把 `slots.smallCalls` 指向它的 agent。

## 守约测试

- `tests/small-call.test.ts`：插着的是哪一块；Claude 版那一块就是 `streamClaude`，交回的用量和以前一样，用量只报一次、失败的报"不知道"；板子只把干净结束那一轮的用量交出去；体验记录里"不知道"的一个数都不写；待命进程的调用也报用量；**没有绕过插口的**（应用里除了这一块和她聊天自己的每条一个进程那条路，没有地方叫 `streamClaude`；接线不自己造 Claude 版的聊天引擎）。
- `tests/fake-agent-chat.test.ts`：假版本文件下，小调用和聊天都走进程内的直连假块（不起进程）。
- 变异 `HS3`、`HS4`、`HS5`、`HS8`、`HS12`（`scripts/dev/mutations/brain.json`、`mood.json`）。
