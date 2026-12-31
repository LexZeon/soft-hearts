// I-316: what "小一点 / 再久一点" may step to. A direction only means something between values that lie on one line; "永不", "不限", "跟随系统" and
// choices of kind (a language, a model, an instrument) lie on none, so a direction never lands on them, and from them it goes nowhere: the
// user names the value instead. tests/she-hears-review.test.ts walks the whole catalog, so a new choice setting has to be placed here.
import type { AgentSettingSpec, AgentSettingValue } from '../../../shared/safety';

/** Choice settings whose values are more and less of one thing, least first. `head_rhythm` and `her_own_time_quota` begin at none at all. */
const LINES: Readonly<Record<string, readonly AgentSettingValue[]>> = {
  fps: [24, 30, 60],
  voice_call_hang_up: [2, 5, 15, 30], // 0 is "never": the far end of longer, though it reads as the smallest
  proactive_talk: ['less', 'normal', 'more'],
  physics_quality: ['low', 'standard', 'high'],
  head_rhythm: ['off', 'low', 'mid', 'high'],
  soft_feel: ['real', 'soft', 'toon'],
  her_own_time_quota: ['off', 'small', 'medium', 'large'],
};
/** Numbers whose 0 means "no limit": less of them is not a step towards 0. */
const NO_LIMIT_AT_ZERO: ReadonlySet<string> = new Set(['drama3_monthly_limit']);

/** One step of these is smaller than a fifth of the range: a voice that reads slowed by much more than this sounds dragged. */
const SMALL_STEP: Readonly<Record<string, number>> = { character_voice_rate: 15 };

/** The step nearest to a value that is none (75 where the steps are 70 and 80); at the same distance the one nearer to `now`. More than half a step off: null. */
export function nearestStep(spec: AgentSettingSpec, value: unknown, now: AgentSettingValue | null): number | null {
  if (spec.kind !== 'number' || typeof value !== 'number' || !Number.isFinite(value)) return null;
  const at = (value - spec.min) / spec.step, from = typeof now === 'number' ? now : value;
  const [best] = [Math.floor(at), Math.ceil(at)].map(n => spec.min + n * spec.step).filter(step => step >= spec.min && step <= spec.max)
    .sort((a, b) => Math.abs(a - value) - Math.abs(b - value) || Math.abs(a - from) - Math.abs(b - from));
  return best === undefined || Math.abs(best - value) > spec.step / 2 || best === 0 && NO_LIMIT_AT_ZERO.has(spec.id) ? null : best;
}

/**
 * The number in the words a change was read from, when the value is only the nearest there is to it ("1000" where 100 is the most, 75 where the steps are
 * 70 and 80). Undefined: it is the value itself, or the words count some other way ("half", "1.5 times").
 */
export function saidNumber(spec: AgentSettingSpec, said: string, value: AgentSettingValue): number | undefined {
  const numbers = said.match(/\d+(?:\.\d+)?/gu) ?? [], number = Number(numbers[0]);
  if (spec.kind !== 'number' || numbers.length !== 1 || number === value || number < spec.min) return undefined;
  return (number > spec.max ? spec.max : nearestStep(spec, number, value)) === value ? number : undefined;
}

/** The values one direction offers from `now`: the next one, for a number also the one after it. Empty: this direction means nothing here. */
export function stepsFrom(spec: AgentSettingSpec, now: AgentSettingValue | null, up: boolean): AgentSettingValue[] {
  if (spec.kind === 'boolean') return [up];
  if (spec.kind === 'enum') {
    const line = Object.hasOwn(LINES, spec.id) ? LINES[spec.id] : [], at = now === null ? -1 : line.indexOf(now), next = line[at + (up ? 1 : -1)];
    return at < 0 || next === undefined ? [] : [next];
  }
  if (typeof now !== 'number' || NO_LIMIT_AT_ZERO.has(spec.id)) return [];
  // A fifth of the range is a difference one can hear or see; the second button goes twice as far.
  const step = SMALL_STEP[spec.id] ?? Math.max(spec.step, Math.round((spec.max - spec.min) / 5 / spec.step) * spec.step), sign = up ? 1 : -1;
  const at = (value: number) => Math.min(spec.max, Math.max(spec.min, spec.min + Math.round((value - spec.min) / spec.step) * spec.step));
  return [...new Set([at(now + sign * step), at(now + sign * 2 * step)])].filter(value => value !== now);
}
