# 状态原话（I-309）：用户说过、她留着的话

她在回复里写一个看不见的记号，应用就把用户刚说的那句原话和时间一直放在她眼前。什么意思、管多久、算不算过去，都由她自己读。程序不认关键词、不猜、不替她拦。

**接上了，默认关着**：启动处是 `electron/wiring/said-words-start-wiring.ts`（`brain-wiring.ts` 的 `startCompanion` 里叫一次）。总开关是早开的新功能「她留着你说过的话」（`said-words`，考过才给用户打开）；关着时她读到的每个字和没有它一样。接在哪几处、为什么这样接：`docs/claude/2026-12-24-own-words-wiring.md`。

| 文件 | 做什么 |
|---|---|
| `shared/initiative/said-words/parse.ts` | 读记号，在原话里找她照抄的那一段，和那段所在的整句（`sentenceRange`：只抄了「提工作」，她和你的页面看到的都是「今天别提工作了」整句，她抄的那段另外标出） |
| `shared/initiative/said-words/words.ts` | 她读到的字（中文、英文各一份），只有事实 |
| `store.ts` | `said-words.json`：按角色存指针，没有字 |
| `host.ts` | 留、划、列；`ask=` 到了没有；她是不是坐在旁边 |
| `electron/memory/user-words.ts` | 从聊天记录里逐字取用户本人说的话 |
| `electron/wiring/said-words-wiring.ts` | 别处只从这里问 |

## 别处用哪个

| 函数 | 什么时候用 |
|---|---|
| `saidTurn(owner, { id, scope })` | 组她这一轮的提示时（打字聊天、打电话）。`id` 要和下面 `takeSaid` 的 `turnId` 一样，编号才对得上她读到的那张单子。这一轮不是用户本人对她说的话（访客、别人台上那句）：什么都不给。电话里趁停顿先想的那句还没进聊天记录，不带 `scope`；`spokenTurn` 替你判断旁边是不是别人 |
| `takeSaid(marks, { owner, turnId, scope, visitor })` | 她**说完整**一条回用户的话以后；停掉的、她自己开口的不交 |
| `saidForOwnWords(characterId)` | 她自己开口前。给小判断用的那份不加 |
| `saidRevision(characterId)` | 想一句话之前记一次，说出口之前再比：变了就是有一句被划掉了，这句不说。只有不走「开口的门」（`ProactiveSpeechGate`）的几句要自己比；走门的，拿走一句时 `dropOwnLine` 一起取消 |
| `ownAskHeld(characterId)` | 只用在"没什么事、她自己想起用户"那一种询问上。用户说话、碰她、提醒、回来，都不看它 |
| `besideNow` / `besideOver` | 她坐在旁边、从几点起；那句过去了自己就收；她自己换了事做、睡着了、换了角色时叫 `besideOver`（`electron/mood/company.ts` 和内心循环的接线叫，别处不用再叫） |
| `saidWordsCall`（页面走 `herAlarms` 那条通道）；`saidList` / `strikeSaid` | 用户画像页 `src/memory/SaidWordsSection.ts` |
| `saidHeld()` | 交给回收站 |

打电话时一口气接着说，聊天记录里那句会往后长（换行接上）；她在前半句里留的照旧读得到，后半句再留一次还是算一句。
