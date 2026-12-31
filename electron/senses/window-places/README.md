# 知道你别的程序的窗口在哪（默认关）

点过头的边界（2026-12-24），不许放宽：只读位置和大小（还有哪扇在最前、谁盖着谁、在哪块屏）；不读标题、程序名、内容，不截图；单独一个开关、默认关；位置只在本机内存里，用来决定她往哪儿看。记录：`docs/claude/2026-12-24-where-windows-are.md`。

- `helper.ts`：读取的小程序（PowerShell 里一个小循环，每秒一次）和它说的每一行。只会说数字；一行里有别的字就整行不用。
- `reader.ts`：开关这个小程序，把屏幕像素换成 Electron 的坐标（每块屏按自己的缩放；每次都重新换，屏幕拔了、改了缩放也对）。每个读数带着是第几次启动说的（`run`）：每次启动窗口号从头编，所以换了一次启动，她记着的号码全忘。小程序停了以后管子里剩下的话不听。
- `host.ts`：开关本身，和什么时候读。关着、锁屏、你走开了（五分钟没动键盘鼠标：I-066 的「不在」，也直接问系统，所以「知道你是不是在忙」关着时一样停）、她睡着、她不在屏幕上、「她真的看过去」关着时：小程序停掉，手上的位置马上丢掉。超过 3.5 秒没有新的，就当不知道。屏幕锁没锁听系统的事件，也直接问系统（应用启动前就锁着时没有事件）；说不准当锁着。关掉没写成文件时删掉旧文件、再试着写，重启后不会自己又开。停过之后隔 1 秒才再启动，连点开关只起一个。
- 接线：`electron/wiring/window-places-wiring.ts`。用它的只有一处：`electron/stage/real-looking.ts`。
- 面板：`src/senses/WindowPlacesPanel.ts`。量开销：`scripts/dev/window-places-measure.mjs`。在真应用里试着弄坏它：`scripts/dev/window-places-hostile.mjs`。
- 她看了别的程序的窗口，不写回心情：心情的每一刻会带时间写进体验记录，那就等于记下了你几点切的窗口。
- 没有实现的系统（Mac）：`reader` 是 null，开关显示不可用。

守着这几条的测试：`tests/window-places*.test.ts`；变异条目 `WIN*` 在 `scripts/dev/mutations/senses.json`、`stage.json`、`safety.json`、`foundation.json`。
