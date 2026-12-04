# deep 版的聊天块：借用户的 DeepSeek Harness，直连当备用

deep 默认借用户已经装好、登录好的 DeepSeek Harness 聊天，不用贴密钥；直连 DeepSeek 接口（用户自己的 API 密钥）留作备用。记录：`docs/claude/2026-11-28-i246-deep-edition.md`；实测依据：`docs/claude/2026-11-28-deep-harness-acp-measure.md`。

## 文件

- `resident.ts`：整个运行期一个常驻的 `dsh --profile acp --patch chat-only.yml`。找程序（版本文件的 `dsh` + `program.ts` 的安装位置）、经共用的 cmd.exe 检查起法起它（工作目录是应用自己的 `<配置>/deepseek-harness`，补丁按文件名传）、`initialize`、备用会话、按会话选路由和思考档、插件的 stderr 行、崩了下一轮重起、停不下就结束进程树。
- `acp.ts`：ACP（标准输入输出上的 JSON-RPC）。应用什么都不提供：Harness 来要权限一律回"取消"，要文件、终端一律"没有这个"，都当成想用工具报上去。
- `slot.ts`：一段聊天 = 一个 ACP 会话。逐字从插件来，插件没给就用 ACP 的整条消息；她的设定按会话写给插件，会话在第一个字之前没确认用上设定就整轮重来、设定放进消息开头；`tool_call` 就报"想用工具"并取消；停下先 `session/cancel`。
- `routing.ts`：先账号路由（`deepseek-account`），再官方路由（`deepseek-official`：Harness 不管存没存 API 密钥都列着它，没存时 Harness 回"no API key"，按登录问题进"需要处理"），都没有就进"需要处理"；思考关。一个进程第一次开会话时 Harness 还没取到账号的型号，只列官方路由，账号路由从下一个回答起才有（11-28 真测）：所以每次设置的回答里再选一次，有更好的路由就换过去（`betterRoute`），会话用之前就换好。
- `connection.ts`：默认和备用：存了 DeepSeek API 密钥（设置页「改用 API 密钥直连」那一节，共用的密钥入口）就走直连块（`../deepseek/`），清掉就回到 Harness。
- `tree-check.ts`：每次起常驻进程之前先查树。用同一个程序、同样的参数加 `--dump-config`、同一个文件夹和环境，让 Harness 打出它要跑的合成配置（不开会话、不调模型、不起插件），读出来看：还有开着的 MCP 客户端（名字里带 mcp 的 Harness 包）、工具插件（`dsh-tool-*`，执行器和超时策略除外，加上源码里会登记工具的几个包）、Harness 以外的插件（她自己补丁旁边那个插件除外）、看不到内容的 include，就不起进程，按安全停止报给面板，话里说清是哪一个、去哪里拿掉。Harness 太旧不认这个参数、查失败、读不懂，也不起（算进崩溃限速），请用户更新 Harness 或改用 API 密钥直连。实测在这台电脑上约 0.5 秒，每个进程只查一次（启动时，有预热就在打开应用时），不是每句话都查。
- `index.ts`：应用里的那一份（常驻进程、聊天块、小调用块、预热）；`program.ts`：找 `dsh` 的登记（叶子模块，避开导入环）。
- 随包带的补丁和插件在 `scripts/editions/deep/harness/`（`package.json` 的 `extraResources` → `resources/deepseek-harness`），每次启动复制进应用的文件夹。

## 守着的线

- 不读 Harness 的凭据，应用自己从不写 `~/.dsh` 下任何东西；补丁经 `--patch` 传。`~/.dsh/profiles/acp` 由 Harness 第一次运行 acp 配置时自己建；Harness 每次起 acp 进程都会自己重写 `~/.dsh/profiles/acp/cordis.yml`（它合成的配置），这一步是 Harness 做的，应用不碰。
- 她收到的东西里没有用户名和路径：会话开在系统盘根（`C:\`），插件用同名的空条目盖住 Harness 必带的"当前工作目录"。
- 密钥只在主进程：Harness 进程的环境里去掉 `DEEPSEEK_API_KEY`，也去掉能跳过批准的 `DSH_PERMISSION_MODE`。
- 会话存档、缓存、图片都在应用自己的文件夹里；每段聊天结束就删那一段的存档和会话缓存（`storages/session_projcache/sessions/<会话>.json`，里面是整段窗口；关掉会话后再扫一次，防 Harness 晚写），每次启动清空存档、会话缓存和设定。数据地图 `deepseek-harness` 一行。
- 补丁关掉 Harness 默认的会话日志上传（`session-log-deepseek` 的 `enabled: false`）：否则它会在发给 DeepSeek 的请求里另附一份会话日志。
- 起不来也算进崩溃限速（60 秒内 3 次就先停），不会每一轮都重起。
- 她的聊天不带工具，三层（2026-12-04，`docs/claude/2026-12-04-deep-acp-mcp.md`）：补丁按 id 关掉 Harness 自己的工具条目和应用自己频道在 acp 里的登记（`mcp-soft-hearts-deep`、`-dev`；补丁只能按 id 指条目，别的 id 够不着）；启动前查树（`tree-check.ts`，用户 acp 层或 `~/.dsh/cordis.patch.yml` 加的 MCP 客户端实测会留在树里、在她的聊天进程里被启动、工具到模型那里）；进程里插件在每个会话一开始用 Harness 自己的 `tools.restrict({ allow: [] })` 挡住全部全局工具、`tools.guard` 拒绝每次调用。事后的两道（插件报工具就停、`tool_call` 或代理来要东西就停）照旧；插件的工具报告现在读得懂 Harness 0.2.2 的步骤工具集（以前那一路实测从来报不出来）。

找程序：先看 `DSH_PATH`（指定了就只用那个文件，不是文件就报"指定的不对"、不往下找，和 `CLAUDE_PATH` 一样），再 PATH，再 Harness 的安装位置。打包冒烟和预试用把 `DSH_PATH` 指向它们的占位文件，块经大脑的启动口起它，拦截器把那一个换成假 Harness（`scripts/editions/deep/smoke-stand-in.mjs`：`fake-dsh.mjs` 给冒烟、`fake-dsh-relay.mjs` 给预试用）；应用里没有钩子，就是后台线程直接起。

测试：`tests/deep-harness-chat.test.ts`、`tests/deep-harness-fixes.test.ts`（真测发现的几样、Windows 上经真 `.cmd` 和后台线程起）、`tests/deep-edition.test.ts`、`tests/deep-direct-chat.test.ts`，守约 `tests/chat-slot-contract.test.ts`、`tests/chat-engine-contract.test.ts`（假 dsh：`scripts/editions/deep/fake-dsh.mjs`，也会答 `--dump-config`：`FAKE_DSH_TREE` 选 safe / mcp / old / broken），查树 `tests/deep-harness-tree.test.ts`（真 Harness 打出的树做夹具：`tests/fixtures/deep-harness-tree-*.yml`，机器路径换成编的）。变异 `DH1`～`DH20`、`DHT1`～`DHT13`（`scripts/dev/mutations/brain.json`）。
