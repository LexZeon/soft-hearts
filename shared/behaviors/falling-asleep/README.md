# 慢慢睡过去（I-078 第 4 步）

她怎么睡过去、怎么醒过来。记录：`docs/claude/2026-12-23-falling-asleep.md`。默认关，在「实验功能」里打开（id `falling-asleep`）。

- 什么时候困、什么时候睡着：`shared/mood/fatigue.ts`，这里不改。
- 躺哪儿、用不用枕头：`shared/behaviors/sleep-body`、`src/stage/sleep-body.ts`，这里不改。
- 这个文件夹（纯函数，归「心情和反应」，从 `shared/mood` 导出）：
  - `knobs.ts`：能调的值和开关。
  - `temper.ts`：`sleeperNow` 按她此刻的心情（对着她自己的平常）、动法、睡相，算出这一晚的她；`stirredByReturn` 你回来会不会弄得她动一下。
  - `plan.ts`：点头、挪动、呼吸的时间线。
- 用它的地方：`src/stage/drift-off.ts`（骨头、眼皮、小表情，开着才建），`src/unbound/window-mode/window-drift.ts`（小窗口和全屏共用的接线），`electron/mood/came-back.ts`（你回来了），`electron/mood/sleep-look.ts`（测试用的样子）。

改一条的时候：动作都要从现在的位置接着走（`MinJerk`），`tests/falling-asleep-stage.test.ts` 在真实帧循环上量 60 帧和 30 帧。
