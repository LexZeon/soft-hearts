// 她的动作碰上正在演的短反应（害羞、惊喜）时，舞台是怎么做的（2026-11-26，docs/claude/2026-11-26-preview-does-not-act.md 第二节）。
// 封闭的词加一个毫秒数，随舞台的回答回到主机，再进体验记录；不含任何聊天内容。没有这个字段 = 直接做的（或直接拒的）。
//   with-show：她的动作和演出用的部位不重叠（手和脸），马上做，两个同时进行
//   waited：部位重叠，等演出结束后接着做（waitedMs：等了多久）
//   timeout：等了最长时间还没轮到，这次没做（回答 busy）
//   dropped：等着的时候被新的动作顶替、停止、换了角色或对话、她睡着或不在画面里了，没做（回答 busy）
//   after-hand（2026-12-20，一只手腕一个主人）：这只手还在做手势（贴脸、比 V，这句的或上一句的），等它放下后开始做（waitedMs：从到达到开始做的第一帧）
//   after-words（2026-12-20，全屏）：这句话的字还被开场那一拍压着，等字出来后开始做（waitedMs：同上）
//   「做」都只说开始了：played 证明第一帧写出来了，不证明做完、你看见了（Codex T-1721、T-1763）
export const HER_ACTION_HOWS = ['with-show', 'waited', 'timeout', 'dropped', 'after-hand', 'after-words'] as const;
export type HerActionHow = (typeof HER_ACTION_HOWS)[number];
export const HER_ACTION_WAITED_MS_MAX = 60_000;

/** The closed fields of a stage answer (shared/actions/her-actions.ts readHerActionOutcome) or of a journal input: a known word, a bounded whole number. */
export function readHerActionHow(row: { how?: unknown; waitedMs?: unknown }): { how?: HerActionHow; waitedMs?: number } {
  const how = (HER_ACTION_HOWS as readonly unknown[]).includes(row.how) ? row.how as HerActionHow : undefined;
  if (!how) return {};
  const ms = row.waitedMs;
  const waitedMs = typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? Math.min(HER_ACTION_WAITED_MS_MAX, Math.round(ms)) : undefined;
  return { how, ...(how !== 'with-show' && waitedMs !== undefined ? { waitedMs } : {}) };
}
