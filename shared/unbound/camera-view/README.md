# 全屏里的镜头（I-271，默认关）

用户在全屏里拉近、拉远、绕着她转、上下左右移，加几个预设和「回到原样」。开关：`CAMERA_VIEW_KNOBS.enabled` 或早开表里的 `camera-unbound`（`cameraViewOn()`）。
关着时页面只有一台相机，和以前逐个数相同（`tests/i271-camera-view.test.ts` 守着）。

- `knobs.ts` 能调的值；`setup.ts` 用户设的七个数、上下限、预设、手怎么动；`messages.ts` 页面和主进程互相说的话。
- `place.ts` 她画在画面哪里：装得下时脚踩原来那条地面线，太高了头顶留在上边、脚往下沉，靠边会收一点，脸不会出画面。
- `fade.ts` 她自己走近时把画面交还给她（凑近、亲、抱、你拉她过来都是原来的取景），过程里她只会越来越大。
- `visit.ts` 她只是凑过来一会儿时你动了镜头：眼前的听你的，另算一份她站回去以后的；存的是后一份（`rig.kept`，不是 `rig.target`）。
- `answer.ts` 你拉近看她时她的心情怎么答（自己走近，或面对着你退一步，最多 `BACK_STEP_M`）；镜头停稳（`answerAfterS`）她才动，这中间又动了镜头就算了；`spring.ts` 不看帧率的弹簧。
- 页面：`src/unbound/camera-view/`（`page.ts` 接线用的总口，`rig.ts` 两台相机，`edit.ts` 手和小卡片，`panel-row.ts` 小面板那一行）。
- 主进程：`electron/unbound/camera-view/`（`store.ts` 存 `unbound-camera.json`，`bridge.ts` 收发和她的回应）。

记住的是那张图，不是倍数：换模型、下次从别处出来，`rig.ts` 的 `samePicture` 把倍数改成在那里的（台上不止她一位时不改）。她坐到地上或睡下，画面跟着她的头下去（`rig.ts` 的 `downOf`）。

两台相机：`lens` 是她的世界自己的（走路、站位、睡在哪、被拉、凑近、换屏都按它算，不受用户镜头影响），`view` 是画出来的（点中、气泡、手势落点、雾都读它）。
新代码要"她在画面哪里"就用 `view`，要"她在世界哪里、往哪走"就用 `lens`；离相机多远用 `src/unbound/camera.ts` 的 `aheadOf`，不要直接减 z。
