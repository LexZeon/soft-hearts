/** I-312: the moments the pictures and the numbers play, from the real mood engine on the bundled characters' own cards (pure: no node, no DOM). */
import { applyMoodEvent, createMoodState, getMoodSnapshot, type MoodEvent, type MoodParameters, type MoodState } from '../../../shared/foundation/mood';
import { setWantsYou } from '../../../shared/foundation/mood-wants';
import { deriveDispositions, type MoodView } from '../../../shared/mood';
import { sceneView } from '../../../tests/helpers/mood-show-scene';
import { cardOf, momentView, type HurtModel } from '../i263-hurt/scenes';
import type { StandScript } from '../i292-standing/loop';

export const WANTS_SCENES = ['calm', 'jealous', 'jealous-more', 'curious', 'eased', 'hurt', 'sad', 'angry', 'shy'] as const;
export type WantsSceneName = typeof WANTS_SCENES[number];
/** One way pushed to the front, for looking at it by itself (no card is like this). */
const WAYS = { direct: { playful: 1.8, close: 1.8, cautious: 0.6, comfortable: 1.2, expression: 75 }, stubborn: { playful: 1, close: 0.9, cautious: 0.8, comfortable: 0.4, expression: 25 }, quiet: { playful: 0.3, close: 1.1, cautious: 2.2, comfortable: 1.2, expression: 50 } } as const;
const cardWith = (card: MoodParameters, way: keyof typeof WAYS): MoodParameters => { const { expression, ...weights } = WAYS[way]; return { ...card, weights: { ...card.weights, ...weights }, intensity: { ...card.intensity, expression } }; };
const BASE = 1_000_000_000_000, SAID = 1;

export function wantsScene(model: HurtModel, name: WantsSceneName, way?: keyof typeof WAYS): { view(t: number): MoodView; pat(t: number): boolean; script: Partial<StandScript>; dispositions: ReturnType<typeof deriveDispositions>; id: string } {
  setWantsYou(true);
  const card = cardOf(model), parameters = way ? cardWith(card, way) : card, id = `wants-${model}`;
  const dispositions = deriveDispositions(parameters), none = () => false;
  if (name === 'hurt' || name === 'sad') { const calm = momentView(model, 'none', true, { parameters }), v = momentView(model, name, true, { parameters }); return { view: t => t < SAID ? calm : v, pat: none, script: {}, dispositions, id }; }
  const calm = sceneView(parameters, 'calm', id);
  if (name === 'calm' || name === 'angry' || name === 'shy') { const v = name === 'calm' ? calm : sceneView(parameters, name === 'angry' ? 'upset-plain' : 'shy', id); return { view: t => t < SAID ? calm : v, pat: none, script: {}, dispositions, id }; }
  let state: MoodState = createMoodState(BASE, parameters), done = -1;
  const send = (event: MoodEvent, t: number) => { state = applyMoodEvent(state, event, BASE + t * 1000, parameters); };
  /** eased: she is patted from 7 s, for 3 s. */
  const patted = (t: number) => name === 'eased' && t >= 7 && t < 10;
  const view = (t: number): MoodView => {
    if (done < 0 && t >= SAID) { done = t; send({ type: 'chat', id: 'm1' }, t); send({ type: 'appraisal', id: 'a1', responseTo: 'm1', delta: name === 'curious' ? { D: 2 } : { C: 2 }, wants: name === 'curious' ? 'curious' : 'jealous', ...(name === 'jealous-more' ? { wantsMore: true as const } : {}), reason: '用户说别人好' }, t); }
    if (patted(t) && Math.floor(t * 2) !== Math.floor(done * 2)) { done = t; send({ type: 'rua', id: `p${Math.floor(t * 2)}`, effectiveMs: 500 }, t); }
    const s = getMoodSnapshot(state, BASE + t * 1000, parameters);
    return { ...calm, parameters, snapshot: { ...calm.snapshot, values: s.values, wants: s.wants } } as MoodView;
  };
  return { view, pat: patted, script: {}, dispositions, id };
}
