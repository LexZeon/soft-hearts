// 她正吃醋或好奇、脸偏着，你说了险话（I-313 压在 I-312 上面）：眼睛只往你身上回，不先跟着脸往外甩（修前 Gene 从偏 23° 甩到 45°，两秒才回来），也不转过头去另一边
// （修前两秒时脸和眼都偏到另一边 20°）。三个自带模型，真的帧循环，小窗和全屏，60 和 30 帧。
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { setWantsYou } from '../shared/foundation/mood-wants';
import type { WorryStage } from '../shared/mood';
import { herView } from './helpers/mood-body-view';
import { worriedFullRun } from './helpers/worried-full-run';
import { worriedRun } from './helpers/window-worried-run';

beforeEach(() => setWantsYou(true)); afterEach(() => setWantsYou(null));

type Shot = { t: number; face: number; eyes: number };
const wanting = (kind: 'jealous' | 'curious') => ({ snapshot: { ...herView().snapshot, wants: { kind, depth: 80, since: 1000, coaxed: 0 } } });
async function shotsOf(where: 'window' | 'full', model: 'Gene' | 'Mumi' | 'One', fps: number, kind: 'jealous' | 'curious', stage: WorryStage, seconds = 3): Promise<Shot[]> {
  const view = wanting(kind), plan = { lead: 6, seconds, steps: [{ at: -5, stage: null, view }, { at: 0, stage, view }, { at: 3, stage: null, view }] };
  return where === 'full' ? worriedFullRun(model, fps, plan) : (await worriedRun(model, fps, plan)).shots;
}
const at = (shots: Shot[], t: number) => shots.find(s => s.t >= t - 1e-6)!;
const most = (shots: Shot[], from: number, to: number, of: (s: Shot) => number) => Math.max(...shots.filter(s => s.t > from + 1e-6 && s.t <= to + 1e-6).map(of));
/** The largest change of her eyes' move in a thirtieth of a second (degrees). */
const jerk = (shots: Shot[], fps: number, from: number) => { const e = shots.filter(s => s.t > from), q = fps / 30; let m = 0; for (let k = 2 * q; k < e.length; k++) m = Math.max(m, Math.abs(e[k]!.eyes - 2 * e[k - q]!.eyes + e[k - 2 * q]!.eyes)); return m; };

for (const where of ['window', 'full'] as const) for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${where === 'full' ? '全屏' : '小窗'}，${model}：正吃醋时听到险话，眼睛只往你身上回，半秒多就看着你，不甩出去，不转到另一边，一路没有跳`, async () => {
  for (const fps of [60, 30]) for (const stage of ['urgent', 'worried'] as const) {
    const shots = await shotsOf(where, model, fps, 'jealous', stage), start = at(shots, 0), told = `${fps} ${stage}`;
    assert.ok(start.face > 18, `${told}: 她的脸本来偏着 ${start.face.toFixed(0)}`);
    const out = most(shots, 0, 3, s => s.eyes); assert.ok(out < Math.max(start.eyes, 12) + 3, `${told}: 从 ${start.eyes.toFixed(1)}° 往外走到 ${out.toFixed(1)}°`);
    assert.ok(Math.abs(at(shots, 0.5).eyes) < 15, `${told}: 半秒时 ${at(shots, 0.5).eyes.toFixed(1)}°`);
    const after = most(shots, 1, 3, s => Math.abs(s.eyes)); assert.ok(after < 7, `${told}: 一秒以后还偏 ${after.toFixed(1)}°`);
    const past = most(shots, 0, 3, s => -s.face); assert.ok(past < 9, `${told}: 脸转过了头 ${past.toFixed(1)}°`);
    assert.ok(jerk(shots, fps, 0) < 4.1, `${told}: 眼睛跳了 ${jerk(shots, fps, 0).toFixed(1)}`);
  }
});
for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}：好奇时听到险话照旧直接回来，也不转到另一边`, async () => {
  for (const [where, fps] of [['window', 60], ['window', 30], ['full', 30]] as const) {
    const shots = await shotsOf(where, model, fps, 'curious', 'urgent'), start = at(shots, 0), told = `${where} ${fps}`;
    assert.ok(most(shots, 0, 3, s => s.eyes) < Math.max(start.eyes, 2) + 1.5, told); assert.ok(most(shots, 0.8, 3, s => -s.eyes) < 4, `${told}: 偏到另一边 ${most(shots, 0.8, 3, s => -s.eyes).toFixed(1)}°`);
  }
});
test('说没事了，她又吃起醋来：从看着你慢慢转回去，不跳', async () => {
  for (const where of ['window', 'full'] as const) { const shots = await shotsOf(where, 'Gene', 30, 'jealous', 'urgent', 7); assert.ok(at(shots, 6.5).face > 15, where); assert.ok(jerk(shots, 30, 2.9) < 3, `${where}: ${jerk(shots, 30, 2.9).toFixed(1)}`); }
});
test('你说的时候她正在想怎么回（鼠标本来就不牵着她的眼睛）：急着时只看着你，松下来、放在心上以后眼睛照旧跟鼠标，不等到几小时后担心整个过去', async () => {
  const cursor = (x: number) => ({ pointer: { x, y: 0 } });
  // How far her eyes go between the cursor on the left and on the right, in each part of it.
  const follows = async (thinking: boolean) => {
    const { shots } = await worriedRun('Gene', 30, { lead: 5, seconds: 24, steps: [{ at: -5, stage: null, input: cursor(-0.9) }, { at: -1.5, stage: null, input: cursor(-0.9), thinking }, { at: 0, stage: 'urgent', input: cursor(-0.9), thinking }, { at: 2, stage: 'urgent', input: cursor(-0.9), thinking: false }, { at: 5, stage: 'urgent', input: cursor(0.9) },
      { at: 8, stage: 'eased', input: cursor(-0.9) }, { at: 12, stage: 'eased', input: cursor(0.9) }, { at: 16, stage: 'kept', input: cursor(-0.9) }, { at: 20, stage: 'kept', input: cursor(0.9) }] });
    const between = (left: number, right: number) => Math.abs(at(shots, right).eyes - at(shots, left).eyes); return { urgent: between(4.9, 7.9), eased: between(11.9, 15.9), kept: between(19.9, 23.9) };
  };
  const [thought, not] = [await follows(true), await follows(false)], told = JSON.stringify({ thought, not });
  assert.ok(thought.urgent < 4, told); assert.ok(not.kept > 5 && not.eased > 2, `鼠标本来牵得动: ${told}`);
  for (const part of ['eased', 'kept'] as const) assert.ok(thought[part] > not[part] * 0.8, `${part}: ${told}`);
});
