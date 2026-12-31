# 她有分量（I-308 原型，默认关）

一句话：**你拖小窗时，她被带着走：胯、胸、头依次晚一点跟上，停下时晃回来站稳；慢慢挪她纹丝不动。** 设计、数字和没验证的在 记录。

| 文件 | 做什么 |
|---|---|
| `knobs.ts` | 开关和所有数字。大小按她自己的身高和关节角，不写任何一个模型的数。 |
| `drive.ts` | `WindowInertia`：窗口的位置进来，胯、胸、头落在后面多少（-1.25～1.25）和头发受的推力（几倍重力）出去。慢于 `stillMps` 严格是 0；再快也有上限。 |
| `feel.ts` | 心情和性格怎么改幅度、快慢、收得多稳、脸往哪边走。中间性格、平时心情时全是 1。她在闹别扭或在哭（`sore`）时，拽她不会笑。 |
| `face.ts` | `YankFaces`：快快一拽时的脸，连着拽"一愣"会变淡，几分钟后又新鲜。它看的是手在屏幕上的快慢，不是她画得多大（`facePxPerM`）。 |
| `index.ts` | 出口、开关（`windowInertiaOn`：旋钮或「实验功能」），和页面读窗口位置的 `windowPlace`。 |

谁用它：`src/wiring/window-inertia-wiring.ts`（只在陪伴小窗；把窗口位置和"你是不是正拖着"交给舞台）→ `src/unbound/window-mode/window-inertia.ts`（`WindowRide`：量成米，在身体和脚之间把这份位移写到骨头上，把推力交给物理，把脸叠上去）。

读心情（A、C、N、D、E 和性格），不写回：原因在 `shared/mood/links/body.ts` 的 `window-inertia`。
