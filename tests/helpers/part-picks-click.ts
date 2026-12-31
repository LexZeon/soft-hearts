// The five (or seven) spots a person would click on a model at rest, through the product's own click (src/stage/part-picks.ts pickAt),
// with a ray from the front. The spots are placed from the model's own joints, read before its names are taken away.
import { Raycaster, Vector3, type SkinnedMesh } from 'three';
import type { PartKey, PartPicks } from '../../shared/stage/part-picks';
import { applyPartPicks, pickAt } from '../../src/stage/part-picks';

export function fivePicks(mesh: SkinnedMesh, at: (name: string) => Vector3, eyes = false): PartPicks {
  const head = at('頭'), chest = at('上半身2'), hips = at('下半身'), neck = at('首');
  const hand = (side: '左' | '右') => at(`${side}手首`).clone().lerp(at(`${side}中指１`), 0.6);
  const spots: Partial<Record<PartKey, Vector3>> = {
    head: new Vector3(head.x, head.y + (head.y - neck.y) * 1.6, 0),
    handLeft: hand('左'), handRight: hand('右'),
    chest: new Vector3(chest.x + 0.3, chest.y, 0), waist: new Vector3(hips.x + 0.3, hips.y, 0),
    ...(eyes ? { eyeLeft: at('左目'), eyeRight: at('右目') } : {}),
  };
  const picks: PartPicks = {};
  for (const [key, spot] of Object.entries(spots) as [PartKey, Vector3][]) {
    applyPartPicks(mesh, true, picks); // an eye is looked for under the head pointed at before it
    const hit = pickAt(mesh, new Raycaster(new Vector3(spot.x, spot.y, 100), new Vector3(0, 0, -1)), key);
    if (hit) picks[key] = hit;
  }
  applyPartPicks(mesh, false, null);
  return picks;
}
