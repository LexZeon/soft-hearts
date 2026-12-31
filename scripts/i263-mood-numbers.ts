/**
 * I-263 measurement (made-up scenarios, no model call, no files read): what her mood engine does with something that
 * hurts her. Prints, per scenario, the numbers and the label she would be told at the next turn. Run:
 *   node_modules/.bin/tsx scripts/i263-mood-numbers.ts
 * The scenarios follow the app's own order (electron/brain/companion.ts): the user's message ('chat'), her reply's tail
 * ('appraisal'), and, with the reaction table on (default), haiku's share of the mood lifted after it (it takes 70%).
 */
import { advanceMood, applyMoodEvent, applyMoodLift, createMoodState, getMoodSnapshot, DEFAULT_MOOD_PARAMETERS as P, type MoodContext, type MoodState, type MoodValues } from '../shared/foundation/mood';
import { moodNumbersText } from '../electron/mood/mood-numbers-text';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';

// --hurt: the same scenarios with the I-263 prototype switched on.
setHurtFeelings(process.argv.includes('--hurt'));

const T0 = 1_000_000_000_000, S = 1_000, MIN = 60 * S, HOUR = 60 * MIN;
type Delta = Partial<MoodValues>;
const HURT: Delta = { D: -6, O: -6, E: -6, N: 6, C: 6 }; // the biggest the tail may give
const LETDOWN: Delta = { D: -6, O: -4, E: -2, C: 3 };
const NEGLECT: Delta = { D: -3, O: -3, C: 2 }; // shared/foundation/mood-guide.ts "被晾着、被敷衍"

function message(state: MoodState, i: number, at: number): MoodState { return applyMoodEvent(state, { type: 'chat', id: `m${i}`, reason: '收到用户聊天' }, at); }
function tail(state: MoodState, i: number, at: number, context: MoodContext, delta: Delta, share = 1): MoodState {
  const scaled = Object.fromEntries(Object.entries(delta).map(([k, v]) => [k, (v as number) * share])) as Delta;
  return applyMoodEvent(state, { type: 'appraisal', id: `a${i}`, responseTo: `m${i}`, delta: scaled, context, reason: '用户说了让她不舒服的话' }, at);
}
/** haiku's share as electron/mood/reactions/host.ts lifts it: no context of its own for a hurt (so the default rule applies). */
function haikuLift(state: MoodState, i: number, at: number, delta: Delta): MoodState {
  return applyMoodLift(state, { id: `reaction-mood-m${i}`, delta, reason: '你说的话让她心情有点变化' }, at);
}
const line = (name: string, state: MoodState, at: number): string => {
  const s = getMoodSnapshot(advanceMood(state, at, { online: true }), at);
  const v = s.values, n = (x: number) => x.toFixed(1);
  return `  ${name.padEnd(30)} D${n(v.D)} O${n(v.O)} E${n(v.E)} N${n(v.N)} C${n(v.C)}  ctx=${s.context.padEnd(14)} 主感受=${s.primary}${s.hurt ? `  委屈=${s.hurt.depth.toFixed(0)}(${s.hurt.kind})` : ''}`;
};
function scenario(title: string, turns: { context: MoodContext; delta: Delta; gap?: number; haiku?: Delta }[], share = 1): void {
  console.log(`\n# ${title}`);
  let state = createMoodState(T0, P), at = T0;
  turns.forEach((turn, i) => {
    at += turn.gap ?? MIN;
    state = message(state, i, at);
    state = tail(state, i, at + 3 * S, turn.context, turn.delta, turn.haiku ? 0.3 : share);
    console.log(line(`第${i + 1}句后 +4s（气泡刚出）`, state, at + 4 * S));
    if (turn.haiku) {
      state = haikuLift(state, i, at + 5 * S, Object.fromEntries(Object.entries(turn.haiku).map(([k, v]) => [k, (v as number) * 0.7])) as Delta);
      console.log(line('  + haiku 的那份到了', state, at + 6 * S));
    }
    at += 3 * S;
  });
  if (title === '一句很伤人的话（尾注满档 offense）' || title === '接连三句') console.log('  [她下一句开口前读到的] ' + moodNumbersText(getMoodSnapshot(advanceMood(state, at + 31 * S, { online: true }), at + 31 * S), '', ''));
  for (const [label, later] of [['下一句（31s 后）开口前看到的', 31 * S], ['3 分钟后', 3 * MIN], ['20 分钟后', 20 * MIN], ['1 小时后', HOUR], ['3 小时后', 3 * HOUR]] as const) console.log(line(label, state, at + later));
}

scenario('一句很伤人的话（尾注满档 offense）', [{ context: 'offense', delta: HURT }]);
scenario('接连两句伤人的话（隔 1 分钟）', [{ context: 'offense', delta: HURT }, { context: 'offense', delta: HURT }]);
scenario('接连三句', [{ context: 'offense', delta: HURT }, { context: 'offense', delta: HURT }, { context: 'offense', delta: HURT }]);
scenario('扫兴（disappointment 满档）一句', [{ context: 'disappointment', delta: LETDOWN }]);
scenario('扫兴连两句', [{ context: 'disappointment', delta: LETDOWN }, { context: 'disappointment', delta: LETDOWN }]);
scenario('一下午被敷衍三次（按指南的幅度）', [{ context: 'disappointment', delta: NEGLECT, gap: 30 * MIN }, { context: 'disappointment', delta: NEGLECT, gap: 30 * MIN }, { context: 'disappointment', delta: NEGLECT, gap: 30 * MIN }]);
scenario('伤人一句，haiku 也给了一点负面（反应清单默认开）', [{ context: 'offense', delta: HURT, haiku: { O: -2, C: 2 } }]);
scenario('伤人一句，haiku 那边给了一点正面（比如当成玩笑）', [{ context: 'offense', delta: HURT, haiku: { D: 2, N: 1 } }]);

console.log('\n# 她看到 sad / longing 要隔多久没理她（M = (小时-12)*1.5）：longing≥30 需要 ' + (12 + 30 / 1.5) + ' 小时，sad≥60 需要 ' + (12 + 60 / 1.5) + ' 小时；一发消息 M 立刻清零');
