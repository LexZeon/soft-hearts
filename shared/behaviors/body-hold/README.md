# 她的身体现在归谁（body-hold，I-279）

手册 `handbook/how-we-work.md`「动作的打断」第 8 条；来由见手册 `handbook/ideas.md` 的 I-279。

这里是"开始"的一半：她的大动作（走、凑到镜头前、亲亲抱抱、伸手、猜拳、递东西）开始前都来这里问一句"现在能不能开始"，做完把身体还回来。"打断"的另一半在 `shared/unbound/action-ends/`（什么能结束正在做的动作），两半说的是同一批大动作（`ACTION_KIND_HOLDS` 把那边的动作名对到这里的行，测试会核对）。

## 文件

| 文件 | 是什么 |
|---|---|
| `table.ts` | 一张表：行是"现在占着她的"，列是"想开始的 × 从哪来（你叫的 / 她回复里写的 / 她自己想的）"，每格是 开始 / 等它做完 / 正在做的让开 / 这次不做 之一，带一个封闭的原因词。`bodyStart(rows, start, source)` 是唯一的判断。 |
| `ledger.ts` | 账本：谁正占着她。会开始、会结束的动作（走、凑近、亲抱、伸手）`begin` / `end`，以页面报的真实事件为准（走到站稳、手回到原位），只有页面一直不报时才用上限兜底；住在别处的状态（睡着、被拉、被摸、猜拳、递东西）用 `probe` 在原地读；会让路的（递东西）登记时多带一个让开的办法（`probe(kind, read, giveWay)`）。`claim` 问表，答"让开"时请正在做的那个自己让开一次，探针上登记的也一样。 |
| `entries.ts` | 每个入口的登记：哪个主机的哪个公开方法会开始一个大动作、问哪一列。其余公开方法写在 `BODY_NOT_ENTRIES` 里并说明为什么不是入口。 |
| `journal.ts` | "这次没开始 / 等了 / 让开了"的体验记录行（`body-start`，封闭词，中文在这里，英文在 `shared/foundation/ui-copy.journal-actions.en.ts`）。 |
| `window.ts` | 小窗问同一张表：小窗页面上的猜拳、递东西、伸手、拖窗口当作表的行。 |

## 谁接进来了

- 应用只有一本账：`electron/wiring/body-hold-wiring.ts` 的 `bodyHold()`。伸手（`electron/initiative/hands/host.ts`）、猜拳、递东西、全屏的走（`shared/unbound/life/host.ts`）、凑近和亲抱（`electron/unbound/peek.ts`、`close-moments.ts`）都拿这一本。
- 读状态的 probe 在各自的接线文件里登记：睡着、拖窗口、被摸、猜拳、递东西在 `initiative-together-wiring.ts`，全屏里被拉在 `unbound-wiring.ts`。
- 全屏舞台上的其他角色各有一本（`electron/unbound/company/build.ts` 的 `extraBody`），读她自己的睡着和被拉，以及第一位的猜拳和递东西。
- 小窗的生活（`src/unbound/window-mode/window-arbiter.ts`）有自己的一本；小窗里伸手（`window-games.ts`）和原地亲抱（`src/wiring/speech-beats-wiring.ts`）问 `windowBodyStart`。
- 她这一轮能用哪些动作词（`shared/behaviors/speech-beats/availability.ts`）：全屏里亲抱问 close.reply 这一列（`electron/unbound/beat-situation.ts` 的 `closeNowOfBody`）。

## 新加一个大动作要做的事

1. 在 `table.ts` 加一行（它占着她时什么能开始）和一列（它想开始时被什么挡）。每格都要想清楚，写一句为什么。
2. 在它的主机里：开始前 `claim`，开始时 `begin`（给一个自然让开的办法），页面说真的结束了再 `end`。
3. 在 `entries.ts` 登记入口方法；`tests/body-hold-entries.test.ts` 会从主机类上读出所有公开方法，哪个没登记就失败。
4. 如果它也能被打断，同时在 `shared/unbound/action-ends/rules.ts` 加它的行，并在 `ACTION_KIND_HOLDS` 对上。

"禁止"只是不开始新的；这里从来不让正在做的定住。
