# Gemini API 块（gem 版，2026-11-29）

soft hearts gem 的第二条聊天路：用户在设置里存了自己的 Google AI Studio API Key，她的聊天和所有小调用就直接发给 Gemini API；没存就照旧借用户登录好的 Antigravity 命令行 `agy`（`../antigravity/`），一点不变。为什么要有：Google 的 Antigravity 常见问题说个人方案下把 `agy` 包进第三方应用"不支持"，条款第 6 节把第三方接入算作违约、可能停号；Google 推荐第三方应用用 Gemini Enterprise 或 Google AI Studio 的 API Key。记录：`docs/claude/2026-11-29-gem-api-key.md`。

## 选路（和 deep 同一条规则）

- 存了 Gemini Key（共用的密钥入口 `../../agent-key`，设置页「改用 API 密钥直连」那一节）→ 直连（`slot.ts`）。
- 没存，或者 Key 读不出来 → agy（`../antigravity/`），和以前完全一样。
- 切换就是存或清 Key，下一段对话就换，不用重启；没有别的开关、没有新的窗口接口。设置页那一节会写"现在用：……"（共用的 `src/settings/ChatFallbackPanel.ts`）。
- 插口上的名字一直是 `antigravity`（版本文件的四个插口不变；`gemini` 这个 agent 挂在用不到的 `tasks` 插口上，因为版本文件不收没有插口用的 agent，deep 也是这样）。

## 它怎么接在接线板上

- `connection.ts`：选路的那块（`createGemConnectionSlot`）和她聊天的引擎（`createRoutedEngine`）。每件事先问一次"存了 Key 没有"，按调用的先后一件件来：
  - 存了 Key：会起 agy 的事（预热、窗口出现、换上下文、忘掉角色）一件都不交给 agy；第一次判出走直连时，已经开着的 agy 马上放掉（`close('route')`，不会再起新的）；这一轮交给宿主的引擎（一轮一个请求，整段窗口发过去），板子包着。
  - 没存：每件事照原来的顺序交给 agy 自己的引擎（一个 agy 一直开着）。
  - 这块的首次回应时限、帮助页和板子停下时的话跟着上一段对话走的路，Key 不对时"需要处理"里打开的是 AI Studio 的 Key 页。
- `index.ts`：两块现成的（`gemChatSlot`、`gemSmallCallSlot`），`../../edition-blocks.ts` 登记；直连那边宿主的引擎第一次走直连时才加载（避开经 `edition-blocks.ts` 绕回来的加载顺序问题）。小调用的块在 `../../small-call/gemini.ts`（看不了图：agy 那条路看不了，看图的开关也跟着聊天插口的 agent 走）。

## 文件

| 文件 | 做什么 |
|---|---|
| `slot.ts` | 直连块：一轮一个 POST，停下就是断开这次请求；只报告、不判断，判断都在板子 |
| `protocol.ts` | 请求体（没有 `tools`、`reasoning_effort`、要用量）、读一条流事件（只认 `delta.content`）、用量换算、失败分类（中文） |
| `models.ts` | 型号：这条路默认 `gemini-3.5-flash-lite`（没选过型号时，到这里的名字是 agy 的默认 `gemini-4-hydrogen-low`，在这里换成自己的默认）；可选 hydrogen 三档（`gemini-4-hydrogen` 是 low，`-medium`、`-high`），换成 `gemini-4-hydrogen` 加思考档位 |
| `connection.ts` | 选路的块、选路的引擎 |
| `descriptor.ts` | 定值：agent id、地址、首次回应时限、帮助页、板子的五句、设置页 Key 旁边那句隐私说明 |
| `index.ts` | 对外的一页：两块现成的、`geminiKeyStored` |

## 守着的线

- 请求永远不带 `tools`（`tool_choice`、`functions` 也不带）；回来了工具调用照实报给板子，板子停下这一轮和这段对话（变异 GEM22、GEM25）。
- 只有 `delta.content` 是她的话；`reasoning_content`、`reasoning`、`thought`、`extra_content`、标成思考的片段一律不说，也不要思考摘要（变异 GEM23、GEM24）。
- 思考档位默认 low（Gemini 4 关不掉思考，`minimal` 不收；3.5 Flash-Lite 在 low 上没有思考的 token，首字 0.5～0.9 秒）。
- 默认型号是这条路自己的，设置里「聊天模型」的默认那一行写着两条路各自的默认，Key 旁边那句也写（变异 GEM33、GEM34）。
- Key 只在主进程读，只放进这次请求的 `Authorization: Bearer` 头；服务器回显的 Key 从失败文字里抹掉；不进日志、体验记录、用量、窗口消息；设置页只知道已填未填和那句说明（变异 GEM26，共用的 AK1～AK7）。没有 Key 不发请求（变异 GEM27）。
- 存了 Key 不起 agy、刚存时放掉开着的 agy、存了就走直连（变异 GEM28～GEM30）。
- 守约：`tests/chat-slot-contract.test.ts`（"Gemini 直连实现（本机假服务）"13 条）、`tests/chat-engine-contract.test.ts`（直连、存了 Key 的选路引擎、没存 Key 的选路引擎各 5 幕）；块自己的 `tests/gem-gemini-direct.test.ts`，选路、设置页、Key 不外泄 `tests/gem-gemini-route.test.ts`。

## 没验证的

2026-11-29 晚上用一把免费档 Key 真调过（流的样子、用量、Key 不对、太忙、超额、没有这个型号，见记录）。没见过的：地区不支持、安全过滤的原话；429 里每分钟和每天怎么分；付费 Key 上的表现；3.5 Flash-Lite 和 hydrogen 说话的质量没有比过。
