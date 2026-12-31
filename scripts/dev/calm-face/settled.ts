// What her face settles on for a view with each centre (for the numbers, the pictures and tests/calm-face-centre.test.ts). No node, no page.
import { anchorWeights } from '../../../src/mood/mood-face/anchors';
import { faceValues, type FaceCentre } from '../../../src/mood/mood-face/centred-reading';
import { rawPoint } from '../../../src/mood/mood-face/reading';
import { emptyExpression, expressionTargets, type ExpressionChannels } from '../../../src/stage/continuous-expression';
import type { MoodView } from '../../../shared/mood/mood-runtime';

export const CENTRES: readonly FaceCentre[] = ['fixed', 'own', 'between'];
const still = { smile: 0, brow: 0, lid: 0, blush: 0 };

/** What her face settles on for this view: the typical states it is made of and the sliders (no blink, no drift). */
export function settled(view: MoodView, centre: FaceCentre): { weights: Record<string, number>; sliders: ExpressionChannels } {
  const s = view.snapshot, mood = { ...s, faceValues: faceValues(view, centre) };
  const primary = anchorWeights(rawPoint(mood), [{ label: s.primary, weight: 1 }]);
  const sliders = { ...expressionTargets(mood, s.intensity.expression / 50, 0, 1, still, emptyExpression(), { primary, companion: [{ label: s.companion ?? '', weight: 1 }] }) };
  return { weights: Object.fromEntries(primary.map(w => [w.label, w.weight])), sliders };
}
const GLAD = ['content', 'close', 'happy', 'excited'], DOWN = ['disappointed', 'sad', 'concerned', 'longing'];
export const shares = (weights: Record<string, number>) => {
  const sum = (names: string[]) => names.reduce((n, name) => n + (weights[name] ?? 0), 0);
  return { calm: weights.calm ?? 0, glad: sum(GLAD), down: sum(DOWN) };
};
