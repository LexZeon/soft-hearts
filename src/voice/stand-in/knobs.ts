/**
 * 功能：慢的声音设备还没醒时，她先用你「听」清单里的下一个说（2026-12-22）
 *
 * 旋钮文件：写法同 src/voice/output-wake/knobs.ts；handbook/knobs.md 由 `node scripts/list-knobs.mjs` 从这些行生成。
 */

// 用户可能怎么说：刚启动那几句断断续续
// 怎么调：替补播放时声音提前备好多少毫秒（大一点页面忙时不容易断，她出声也晚这么多；浏览器少于 200 就不肯开始播）
export const STAND_IN_AHEAD_MS = 280;
// 怎么调：替补设备自己多少毫秒还没响起来就不用它（照旧等第一个设备）
export const STAND_IN_OPEN_LIMIT_MS = 2_000;
// 用户可能怎么说：明明喇叭好好的，头一句却从显示器出来
// 怎么调：开始叫醒第一个设备后，先等它多少毫秒；这么快就醒了就直接用它，不用替补
export const STAND_IN_GRACE_MS = 600;
