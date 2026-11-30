/**
 * 功能：她的动作碰上正在演的短反应（害羞、惊喜）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：她在回复里决定的动作到了舞台，桌面上的她正在演一段短反应（约 3 秒）。先看两边用的部位重不重叠：脸和表情、头、上身一边，
 * 手和手臂一边；不重叠（比心、挥手）马上做，两个一起进行；重叠（点头、鞠躬、眨眼）才等这段演出结束后接着做，最多等 showWaitMs。
 * 记录 docs/claude/2026-11-26-preview-does-not-act.md 第二节。这是试用值，没在真机上看过。
 */
export interface HerActionKnobs {
  readonly showWaitMs: number;
}

export const HER_ACTION_KNOBS: HerActionKnobs = Object.freeze<HerActionKnobs>({
  // 用户可能怎么说：她说想比心（点头、鞠躬……），正好在害羞，动作就被吞了（或者等太久才做，话早就说完了）
  // 怎么调：她的动作碰上和它用同一个部位的反应演出时，最多等多少毫秒让演出结束后接着做；超过就不做（回答"正忙"）。不会超过动作指令自己的寿命减去载入时间
  showWaitMs: 4000,
});
