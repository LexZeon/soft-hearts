/**
 * The negative looks and surprise in numbers, on the window's real frame loop in node (../i292-standing/): what tests/negative-looks-stage.test.ts asks.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/negative-looks/run.ts [models] [moods] [fps]     prints before / after; writes nothing
 */
import { setNegativeLooksOn, type MoodView } from '../../../shared/mood';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { setMoodShowOn } from '../../../src/unbound/window-mode/window-mood-show';
import { sceneView } from '../../../tests/helpers/mood-show-scene';
import { cardOf, dispositionsOf, momentView, type HurtModel } from '../i263-hurt/scenes';
import type { StandFrame } from '../i292-standing/loop';
import { standRun } from '../i292-standing/run';
import { footDrift, unexpected } from '../i292-standing/stats';

export type Mood = 'angry' | 'hurt' | 'cry' | 'sad' | 'surprise' | 'calm';
export const MOODS = ['angry', 'hurt', 'cry', 'sad', 'surprise'] as const;
export const FROM = 2, TO = 11, SECONDS = 15;
export function moodView(model: HurtModel, mood: Mood): MoodView {
  const card = cardOf(model), id = `neg-${model}`;
  return mood === 'hurt' || mood === 'cry' ? momentView(model, mood === 'hurt' ? 'hurt' : 'sad', true, { parameters: card, characterId: id }) : sceneView(card, mood === 'angry' ? 'upset-plain' : mood === 'sad' ? 'sad' : 'calm', id);
}
/** Calm, `mood` from 2 s to 11 s, calm again. */
export async function negativeRun(model: HurtModel, mood: Mood, on: boolean | null, fps = 30, extra: Partial<Parameters<typeof standRun>[2]> = {}): Promise<StandFrame[]> {
  const calm = moodView(model, 'calm'), view = moodView(model, mood); let done = false;
  setMoodShowOn(true); setStanceOn(true); setNegativeLooksOn(on);
  try {
    return await standRun(model, fps, { seconds: SECONDS, pointer: () => ({ x: 0.1, y: 0.3 }), view: (t: number) => t < FROM || t > TO ? calm : view,
      before: (t: number, face: { show: (name: string, o: object) => unknown }) => { if (mood === 'surprise' && !done && t >= FROM) { done = true; face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); } }, ...extra } as never, { dispositions: dispositionsOf(model), characterId: `neg-${model}` });
  } finally { setMoodShowOn(null); setStanceOn(null); setNegativeLooksOn(null); }
}
/** The quickest any bone followed turns (degrees a second). */
export function quickest(frames: readonly StandFrame[], fps: number): { v: number; bone: number; t: number } {
  let out = { v: 0, bone: -1, t: 0 };
  for (let i = 1; i < frames.length; i++) if (frames[i]!.t > 1) frames[i]!.turns.forEach((q, k) => { const v = q.angleTo(frames[i - 1]!.turns[k]!) * 180 / Math.PI * fps; if (v > out.v) out = { v, bone: k, t: frames[i]!.t }; });
  return out;
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('negative-looks/run.ts')) {
  const [models = 'gene,one,mumi', moods = MOODS.join(','), rates = '30,60'] = process.argv.slice(2);
  for (const model of models.split(',') as HurtModel[]) for (const mood of moods.split(',') as Mood[]) for (const fps of rates.split(',').map(Number)) for (const on of [false, true]) {
    const f = await negativeRun(model, mood, on, fps), late = f.filter(x => x.t > 1), u = unexpected(late), q = quickest(f, fps), at = (t: number) => f.find(x => x.t >= FROM + t)!, base = at(-0.1);
    console.log(model, mood, fps, on ? 'after ' : 'before', `step ${u.worst.toFixed(3)}° (bone ${u.bone}, ${(u.t - FROM).toFixed(2)} s)  quickest ${q.v.toFixed(0)}°/s (bone ${q.bone}, ${(q.t - FROM).toFixed(2)} s)  feet ${footDrift(f).toFixed(1)} mm  head at 1 s ${(at(1).headPitch - base.headPitch).toFixed(1)}° ${(at(1).headYaw - base.headYaw).toFixed(1)}°`);
  }
}
