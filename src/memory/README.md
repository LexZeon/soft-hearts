# 记忆部分的窗口一侧（src/memory/）

控制窗口里「聊天记忆」那一组的面板。每个面板是一个类，拿一组"口"（`get`、`set`、`changed`……），不直接碰 `window.desktop`；接线在 `src/wiring/` 里。

| 文件 | 面板 |
|---|---|
| `MemoryPanel.ts`、`UserProfilePanel.ts`、`NicknameTableSection.ts`、`HerAlarmsSection.ts`、`WaitForAnswerSection.ts`（I-304「她会等你回答」的开关，只读写设置 `waitForAnswer`）…… | 记忆、画像、称呼 |
| `JournalPanel.ts` | 体验记录 |
| `HerDayPanel.ts`、`HerDayBar.ts`、`HerDayWorldSection.ts`、`her-day-words.ts`、`her-day.css` | **「她的一天」**（I-287 第 1 步）：她自己的开关、今天的时间条、她写的日子（改、删）、她的世界页、读不了的文件。总开关关着时整页不出现（`hidden`，侧边栏和搜索都不显示）。接线在 `src/wiring/her-day-wiring.ts`，宿主一侧见 `electron/memory/her-day/README.md` |

**桌宠小窗里的画像页**（两个窗口都画 `UserProfilePanel`）：称呼表的加、删两个窗口都能用；「她眼中的你」、闹钟、角色卡里程碑只有控制窗口能问主进程，小窗里不画（`companion-profile.ts`），给两个按钮带你去控制窗口那一节。新加画像页上的请求时，要么在主进程登记成两个窗口都能用，要么加进 `CONTROL_ONLY_PROFILE_CALLS`；`tests/nickname-small-window.test.ts` 会把小窗里每个按钮按一遍，对照登记处。小窗默认不弹失败通知，拒绝要写在页面上（`refusalSentence`）。

她的一天页的字句都在 `her-day-words.ts`（中文原文、英文字典、几个纯函数：时间条的比例、时长、日子的叫法），测试在 `tests/her-day-page-*.test.ts`。
