# “看”是真的看（I-107、I-081，默认关）

她看向一样东西时，看的就是它在屏幕上真实的位置：眼睛先到，头晚一点跟上，身子再跟一点。记录：`docs/claude/2026-12-23-real-looking.md`。

- `knobs.ts`：开关 `REAL_LOOKING.enabled`（默认关；早开登记 `real-looking`）和所有能调的数。
- `aim.ts`：一个地方离她眼睛多远（用她的身高量）→ 看过去的角度。方向永远不变，转到头能转的极限就慢慢停。
- `sights.ts`：主进程告诉她窗口的“有什么可看”：只有位置，没有标题、名字、画面；多一个字段就整份不要。
- `places.ts`：你的话里说到的屏幕位置（“看右上角”“看这里”）。本机的固定词表，话不留。只有叫她看才算（“我在左边看书”不算）；“你左边”是她的左边。
- `windows.ts`：别的程序的窗口（只在用户自己开了「知道你别的程序的窗口在哪」时）：一句话说的是哪一扇（左边那个窗口、你前面那个、另一个窗口）、那扇窗露在外面的是哪一块、你什么时候切到了另一扇。分不清就不看，不猜。她看了这些窗口、看的时候被你抓到，都不告诉心情（`sights.ts` 的 `THEIRS`、`look.ts` 的 `begin` 和 `notice`）：那会留下时间。
- `temper.ts`：性格和心情 → 多好奇、看多久、多快、多害羞。平常的人在自己的基线上，全是 1。
- `look.ts`：看什么、什么时候、看多久、被你发现了怎么办。

别处的接线：

- 引擎一侧（小窗和全屏共用）`src/unbound/her/real-looking.ts`；
- 主进程 `electron/stage/real-looking.ts`（位置从哪来）、`electron/mood/real-looking.ts`（写回心情）、`electron/wiring/real-looking-wiring.ts`；
- 小窗每 0.1 秒问一次：`src/wiring/real-looking-wiring.ts`；全屏由 `src/unbound/her/out-page.ts` 问。

不做：不读别的程序的窗口叫什么、里面有什么；它们在哪由 `electron/senses/window-places/` 读（只有位置，单独的开关，默认关，点头）；不存、不记日志；不代替姿势识别的“看着你”（开着时，看你那部分全归它）。
