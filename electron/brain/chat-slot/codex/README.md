# Codex 块（soft hearts open，I-246 第 7 步；11-28 改成常驻、逐字）

open 版聊天插口和小调用插口上插的那一块：直连，应用自己开着用户的 `codex app-server`、自己说它的 JSON-RPC，中间没有转接程序。记录：`docs/claude/2026-11-27-i246-open-rebuild.md`（末节"接上新主线、改常驻"）。

## 怎么跑

1. 找程序（`locate.ts`）：先按共用的 `scripts/codex-discovery.mjs`（CODEX_PATH、PATH、Codex 应用的 bin），再按这一块登记给共用找法的位置（`CODEX_PROGRAM_ENTRY`，经 `edition-blocks.ts` 的 `EDITION_AGENT_PROGRAMS`，通道看一眼时也用它）：`~/.codex/.sandbox-bin/codex.exe`。CODEX_HOME 设在别处时看那里的 `.sandbox-bin`。CODEX_PATH 指向的不存在就是"找不到"。
2. 起 app-server（`server.ts`，整个运行期一个，软件打开时预热，或第一句时起）：
   - 应用自己的临时文件夹：一个空的工作文件夹、一个空的 CODEX_HOME（只给检查用）；
   - 型号目录：`codex --no-daemon debug models --bundled`（在空的 CODEX_HOME 里），去掉每个型号要工具的元数据；
   - `codex --no-daemon app-server --listen stdio:// <开关>`（`args.ts`），在空的工作文件夹里，用用户自己的 CODEX_HOME（登录在那里）；
   - `initialize` → `initialized` → `config/read`（只读出用户配置里 MCP 服务器的名字，什么都不起）。
3. 线程：每一轮一个新的一次性线程（宿主每轮都带整段窗口，线程留着上一轮就会听两遍）。每个型号提前备好一个、保持订阅（`thread/start` 时 Codex 也先连上服务端）；用过的退订，后面再备一个。`thread/start`（`thread.ts`）：一次性、只读沙箱、从不问批准、`baseInstructions` 换掉写代码的底稿、没有动态工具和环境、用户配置里的每个 MCP 服务器都 `enabled: false`。
4. 启动报告：零工具检查（`codex debug prompt-input`，同一套开关，空的 CODEX_HOME，不调型号）查到的工具 + 命令行上少了的开关 + 线程参数和回答里不对的地方 + 给这个线程报"在启动"的 MCP 服务器。板子只放行空清单。
5. 一轮：`turn/start`（这一轮的字和图片、型号、思考档、从不问批准），读消息（`events.ts`）：`item/agentMessage/delta` 一段段交给板子；`reasoning` 算有回应；任何别的条目（命令、改文件、MCP、搜索、计划、动态工具、生图……）、给这个线程起的 MCP 服务器、diff 和计划、以及 app-server 反过来问应用的事（批准、提问、工具调用：`rpc.ts` 先一律拒绝）都如实报成要用工具，随即 `turn/interrupt`。用量来自 `thread/tokenUsage/updated`，结束紧跟着到的也算。
6. 停：`turn/interrupt`；过一会儿（默认 3 秒）还没停就结束整棵进程树（`process.ts`），下一轮重起。软件退出时（引擎的 dispose）也结束进程树。一轮只结束一次。

## 她的聊天对 app-server 只说什么

`thread.ts` 的 `CODEX_CLIENT_METHODS`：`initialize`、`config/read`、`thread/start`、`turn/start`、`turn/interrupt`、`thread/unsubscribe`，外加 `initialized` 通知。别的（写配置、写文件、装插件、登录登出、跑命令、`mcpServerStatus/list`——它会把服务器都起起来）连接层直接拒绝，一个字节都不发。运行期从不写 Codex 的配置。

## 型号（`models.ts`）

聊天没选型号时：`gpt-6.2-sol` → `gpt-6.1-terra` → `gpt-6-luna`（`gpt-6.2-astra` 留给设置里手选：效果最好，Plus 每 5 小时条数最少）。一轮在出第一个字之前因为"型号用不了""额度""太频繁"失败，同一轮换下一个（新线程），那个型号跳过一阵（6 小时、1 小时、10 分钟）；换了在聊天页说一句（`shared/brain/claude-model.ts` 的 `chatModelSwitchNotice`）。用户在设置里选了型号的不换，失败照实说。账号自己说它是免费档（`account/updated`、`account/rateLimits/updated` 的 `planType`，只读这一个字段）时，没选型号的聊天直接用 Luna，不先试 Sol、Terra；档位变了再照默认（`models.ts` 的 `CODEX_LUNA_ONLY_PLANS`）。她的文件夹（线程工作目录、空 CODEX_HOME、型号目录）建在不带用户名的共享位置（`workroot.ts`：Windows 先 `%PUBLIC%`，不行才退到系统临时文件夹并在日志写一行），用之前先收成只有她能写（见下面「文件夹」）。小调用写的不是这一版的型号时用小模型（`gpt-5.6-luna`），从不换。名字以本机 codex-cli 0.167.0-alpha.3.2 的 `debug models --bundled` 和在线型号表为准（6.2 两个型号不在这版自带的目录里，靠默认参数跑；零工具检查对它们照样做得了的验证见 docs/claude/2026-11-27-i246-open-rebuild.md 末节）。

## 关掉的东西

`args.ts` 的 `CODEX_CHAT_OVERRIDES`（命令行上，零工具检查用同一套）：不问批准、只读沙箱、不搜网、`mcp_servers={}`、不读项目说明、25 个功能开关、不要计划和问用户的工具、请求里不带 Codex 的环境/权限/应用/技能/插件段落、不发统计、`skills.include_instructions=false`（Codex 自带的技能说明会写出用户主目录路径，连用户名一起发给 OpenAI；零工具检查渲染里再见到 `<skills_instructions>` 就算不安全）、`notify=[]`（用户配置里每轮之后跑的程序）、不查更新。外加 `--no-daemon`（不接共享的后台服务）。

app-server 没有 `--ignore-user-config`：用户的 `config.toml` 会读进来。本机在临时 CODEX_HOME 里量过（11-28）：`-c mcp_servers={}` 去不掉用户登记的服务器（层是合并的），所以每个线程逐个关；开关是一个值的（列表、布尔）会盖过用户的值。

## 文件夹（11-29，`folder-guard.ts`，照 gem 版 `antigravity/workspace.ts` 改写）

位置（`workroot.ts`）：`%PUBLIC%\soft-hearts-open` → `%ProgramData%\soft-hearts-open` → 系统临时文件夹下的 `soft-hearts-open`（带用户名，日志写一行）；冒烟和预试用用 `OPEN_WORK_ROOT` 指到自己的临时文件夹。每次运行在里面建 `soft-hearts-codex-<进程号>-XXXXXX`，里面是 `models.json`、空的 `chat/`（Codex 的工作目录）、`probe-home/`（检查用的空 CODEX_HOME）。

- **先收住**：一个位置第一次用之前，Windows 上用 `whoami`、`icacls`（经启动线程，不在主线程，不经冒烟的钩子）把它设成：主人是当前用户，断开继承，只有当前用户、SYSTEM、管理员完全控制，再把权限读回来（SDDL）核对。收不住（别的账户建过、改不了主人、读回来别人还能写、是个链接）就不用这个位置、换下一个；一个都收不住就不起 Codex，说 `CODEX_FOLDER_REFUSED`（安全停止）。同一次运行里同一个文件夹只收一次，被删了重建就再收。别的系统：自己的文件夹、0700。
- **清扫**：每次起 app-server 前，清掉同一位置里已经退出的应用进程留下的运行文件夹：只认名字，lstat，链接只删链接本身、从不顺着走，本进程和还活着的进程的不碰；旧名字（没有进程号）的只在里面一个文件都没有时才删。
- **起之前查**：起 app-server 前一刻，运行文件夹里必须正好是应用写的东西：`models.json` 逐字节不变、`chat/` 是空文件夹、`probe-home/`（Codex 自己的型号目录命令可能往里写）、哪儿都没有链接；不对就不起，说 `CODEX_FOLDER_CHANGED`，运行文件夹按不跟链接的方式删掉。
- Codex 会从工作目录和往上直到项目根（默认认 `.git`）读：`AGENTS.override.md` / `AGENTS.md`（`project_doc_max_bytes=0` 关掉）、`.codex/config.toml`、`.codex/hooks`、`.codex/agents`、`.rules`（没被信任的文件夹里的都不生效）、`.agents/skills`。位置收住了，`chat/` 和它上面两层别人动不了；再往上的 `C:\Users\Public`、`C:\` 不归这里管（见记录）。

## 没关掉、要知道的

- 用户自己的 `~/.codex/AGENTS.md`（全局说明）照样进她的请求：`thread/start` 的回答 `instructionSources` 看得到它进来了（应用日志每次起 app-server 写一行，只写有没有、不写路径）；试了几种开关都去不掉，只有换 CODEX_HOME 才行，而登录也在那里。
- `baseInstructions` 服务端到底照没照用、最后发出去的请求长什么样，从这里看不到（没有不调型号就能看的办法）。
- 技能清单（只是文字，没有读技能的工具）可能还在请求里。

## 守约

- `tests/chat-slot-contract.test.ts`、`tests/chat-engine-contract.test.ts` 各一行（假 Codex：`tests/helpers/open-fake-codex.ts`，app-server 替身 `scripts/editions/open/fake-app-server.mjs`）。
- `tests/open-codex-block.test.ts`：命令行、线程参数和回答、只说六件事、反问一律拒、读一轮、失败分类、型号和退路、环境、找程序、常驻（一个进程、每轮新线程、预热）、MCP 关不掉就不放行、批准请求、停下（turn/interrupt，停不下来结束进程树，含真的子进程树）、一轮只结束一次。
- `tests/open-codex-chat.test.ts`：这一版从头聊到尾。
- `tests/open-codex-folder.test.ts`：位置收住（假 whoami/icacls，另有一条在测试自己的临时文件夹上跑真的）、换位置和拒绝、清扫、删除不跟链接、起之前的检查、块里的顺序。
- 变异 OP1～OP10、OP13～（`scripts/dev/mutations/brain.json`；文件夹的是 OP41～OP47），通道的 OP11、OP12（`safety.json`）。
- 首字：`node node_modules/tsx/dist/cli.mjs scripts/editions/open/measure-first-char.ts [轮数] [--prewarm]`（真的替身进程，见记录）。
