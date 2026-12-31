# 她怎么去睡（I-308 小样）

两样分开的开关，出厂都关，在「实验功能」里打开。记录：`docs/claude/2026-12-25-sleepy-way-round11.md`（现在的样子和为什么），更早的几轮在 `docs/claude/2026-12-24-sleepy-way.md`。

- `bed-way`：全屏里她困了、站的地方躺不下，要往后走时，面朝着用户退过去；远的先走，最后几步转回来。
- `bed-night`：两种睡法，侧睡（枕头）和趴桌子，一晚一种；同一晚不变，重开也不变。朝左还是朝右看她站在哪、屏幕哪边有地方。

这个文件夹（纯函数，归「心情和反应」，从 `shared/mood` 导出）：

- `knobs.ts`：能调的值和两个开关。
- `way.ts`：`bedWay` 按她此刻的心情（对着她自己的平常）和动法，给出多远以内整段退、最后多少米转回来、多快、多大步。
- `sleepy.ts`：`sleepyWay` 她这会儿困成什么样：背和头沉多少、多久点一次头、眼皮（一直半闭，不会睁大）、晃、步子匀不匀、打不打哈欠（只有嘴、眼睛、肩膀，手不上脸）。画它的是 `src/stage/sleepy-body.ts`，跟着 `bed-way` 开。
- `down.ts`：`bedTimes` 她走到以后站多久、跪坐着多久、躺下去和起来多久（心情已经在传进来的时间里，这里只缩短、夹上下限）。
- `night.ts`：`bedWeights` 两种睡法今晚的分量，`bedOrder` 排成先后，`nightOf` 哪一晚。

用它的地方：

- 走：`src/unbound/her/out-sleep.ts` 出发时要一次，`src/unbound/gait-back.ts` 走。没人要的时候走路和以前逐字节一样。
- 睡法：`electron/mood/sleep-night.ts` 抽、存（`sleep-night.json`），放进心情视图的 `fatigue.bed`；`src/stage/sleep-framing.ts` 从前往后挑第一个放得进画面的；样子在 `src/stage/sleep-styles.ts`。页面只看主程序有没有递来今晚的睡法，不自己读开关：`bed-night` 是主程序读的，页面里问它总是关。
- 躺下去：`src/stage/sleep-way-down.ts`，一段一段（跪坐、手撑地、侧身坐、手肘、肩膀、头落枕），撑地的手和脚站在原处；起来倒着走同一条路，自己醒的慢一点（`riseOwn`），中间在手肘上（`elbowRests`）、跪坐那儿（`sitsUp`）各停稳一下。去小桌子边是 `src/stage/sleep-desk-way.ts`：同样先落一条膝盖，手撑在桌上，桌子在手底下挪过来，再趴下。
- 手：`src/stage/sleep-hands.ts`，下面那只在脸旁边的枕头上，上面那只搁在身前地上，手心朝着垫着它的东西（`palmsDown`），手指自然半蜷；袖子互相搁着、不穿进去（`wanting` 量还差多少）。
- 空着的那只手搁在她穿的东西上，不陷进去：`src/stage/sleep-hand-on-lap.ts`（手臂、手掌、越过膝盖）、`sleep-cloth-top.ts`（布面这一刻有多高；和 `sleep-ground.ts` 的着色器是同一个算式，改一边要改两边，用 `scripts/dev/i308-bed/settle-check.ts` 对）、`sleep-hand-ease.ts`（贴上和松开都有过渡）。
- 手掌贴住底下的东西：`src/stage/sleep-hand-rest.ts`，每帧最后做（点头、呼吸写完以后），手掌和每根手指落到地、枕头或桌面上。
- 贴地那面的暗：`src/stage/sleep-shade.ts`，只改颜色。
- 睡着以后：`src/stage/sleep-body-limbs.ts` 的 `quietMoves`，隔几分钟动一小下，不翻身。
- 地：`src/stage/sleep-ground.ts`，身子底下的影子，裙摆和衣摆落到腿上、地上，搭在胳膊上的斗篷跟着胳膊走，裙子底下的腿画得离你远一点（屏幕上的位置不变），不从裙子里穿出来；头发往下垂在 `src/stage/sleep-hair.ts`（只管 MMD，VRM 有自己的弹簧）。

加一种睡法：在 `BED_POSES` 加名字、`bedWeights` 加一行、`BED_STYLES` 加一段（写腿想去哪儿，不写死角度；躺着的手放哪儿写在 `sleep-hands.ts`，趴桌的由 `restArms` 按这个身体自己的胖瘦让开，`sleep-legs.ts` 的 `restLegs` 让腿自己落到地上）。量它们的测试：`tests/going-to-bed-poses.test.ts`（随包三个模型和一个假 VRM 穿不穿）、`-legs`（腿悬不悬、两种分不分得开）、`-lying`（一路有没有东西撑着、手腕、睡着后动多少、用完清不清）、`-desk`（手一路撑在桌上、不穿桌子、起身多快）、`-down` 和 `-steps`（每一段的先后和快慢）、`-face`（困的脸和手指）、`-rests`（手掌贴不贴、趴着呼吸时手臂动不动、起身分段、贴地的暗）。
