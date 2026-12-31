/**
 * Where the face's middle is (I-306; docs/claude/2026-12-23-calm-face.md). The user picked `between` on 2026-12-24, and it is what the app
 * shows, in the small window and in full screen; the other two stay for comparing (tests and picture scripts), with no switch in the app.
 *
 *   between  around her own baseline, plus as much of the temperament as leaves her calm face mostly calm: all of it on a card near 50 (her
 *            resting face is then what it always was), on a card further out only as far as calm still is FACE_CALM_SHARE of what shows. (Half
 *            of the baseline's distance, the first prototype, left a melancholy card's calm face still half a disappointed one.)
 *   fixed    what it was before: her numbers around 50, whoever she is. A card far from 50 wears that as a standing expression.
 *   own      around her own baseline (shared/mood/reading.ts): at rest every card has the calm face, and nothing of her temperament shows.
 *
 * With `own` and `between`, a card whose baseline is 50 reads as with `fixed`. Only the face gets these numbers: they travel beside her
 * values (`faceValues`), never in their place, because her small motions, blinks and breath read `values` around 50 on purpose (the user's
 * decision of 2026-11-03: the baseline shows in her manner). What follows her face goes along: the chin's tiny pitch (under 0.7 degrees) and
 * the soft layer's slump or stretch of her shoulders (about a hundredth of a head width; stage/deform/box/box-drive.ts reads the face's share).
 */
import { herMoodNow, type HerMoodSource } from '../../../shared/mood/reading';
import { anchorWeights } from './anchors';
import { rawPoint } from './reading';

export type FaceCentre = 'fixed' | 'own' | 'between';
type Five = HerMoodSource['snapshot']['values'];
const KEYS = ['D', 'O', 'E', 'N', 'C'] as const;
/** `between`: how much of her resting face stays the calm one, at least; the rest may be her temperament. */
export const FACE_CALM_SHARE = 2 / 3;

/** The user's pick (2026-12-24). */
export const FACE_CENTRE: FaceCentre = 'between';
let centre: FaceCentre = FACE_CENTRE;
/** Tests and picture harnesses only; without a value: back to what the app shows. */
export function setFaceCentre(value: FaceCentre = FACE_CENTRE): void { centre = value; }

/** Her five numbers as her face reads them: the very same object with the `fixed` centre, or without a reading. */
export function faceValues<V extends HerMoodSource>(view: V, use: FaceCentre = centre): V['snapshot']['values'] {
  if (use === 'fixed' || !view.snapshot?.values) return view.snapshot?.values;
  // The face never read the card's evidence (that is for the label rules), so a card at 50 stays exactly as it is.
  const now = herMoodNow({ snapshot: view.snapshot, parameters: { baseline: view.parameters.baseline, evidence: { level: 1 } } });
  if (!now) return view.snapshot.values;
  const keep = use === 'between' ? temperKept(view.parameters.baseline) : 0;
  const out = {} as Five;
  for (const key of KEYS) out[key] = Math.min(100, Math.max(0, now[key] + keep * (view.parameters.baseline[key] - 50)));
  return out;
}

const kept = new Map<string, number>(), scaled = {} as Five, CALM = [{ label: 'calm', weight: 1 }];
/** How much of the way from 50 to this baseline her calm face may go (0..1): the first place on that way where calm stops leading, or all of it. */
export function temperKept(baseline: Readonly<Five>): number {
  const key = KEYS.map(k => baseline[k]).join();
  const known = kept.get(key);
  if (known !== undefined) return known;
  const calm = (part: number) => {
    for (const k of KEYS) scaled[k] = 50 + part * (baseline[k] - 50);
    return anchorWeights(rawPoint({ values: scaled }), CALM).find(w => w.label === 'calm')?.weight ?? 0;
  };
  let part = 0;
  while (part < 1 && calm(part + 1 / 256) >= FACE_CALM_SHARE) part += 1 / 256;
  if (kept.size > 64) kept.clear();
  kept.set(key, part);
  return part;
}

/** Her snapshot for the layer that draws her face and her small motions: the same object, or one that carries `faceValues` as well. */
export function faceMood<V extends HerMoodSource>(view: V): V['snapshot'] & { faceValues?: Five } {
  const values = faceValues(view);
  return values === view.snapshot?.values ? view.snapshot : { ...view.snapshot, faceValues: values };
}
