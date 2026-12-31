/**
 * 只有你们懂的暗号 on the small window's body (docs/claude/2026-12-23-secret-signal.md): her answer's steps as beats for the showcase performer
 * (window-beats.ts playSecret), so every part of it is a goal the springs walk to, added to whatever else she does.
 *
 * Any model: a hand sign goes to the hand the arm layer can draw it with (the one already up by her face, else the right first; not one her own
 * action holds). While she thinks with a hand at her chin the other arm used to go through that one to reach her lips. A little finger or an
 * index she cannot raise (no such finger, no measured palm, your gesture switch off, her arms in use) becomes a nod and a slow blink with the
 * same line: she always answers with what she has.
 */
import { Vector3, type Object3D, type SkinnedMesh } from 'three';
import { figureBone } from '../model/figure-bones';
import type { SignalStep } from '../../../shared/mood';
import type { ShowcaseBeat } from '../../../shared/unbound/showcase';
import { beatOnAHand, type CanDrawHand } from './beat-hand-side';
import type { TurnHand } from './window-turn-hands';

export interface SecretHands { canDraw: CanDrawHand | null; held: readonly TurnHand[]; /** Your gesture switch is off, or her arms are in use. */ off: boolean;
  /** The one hand up by her face now (handAtHerFace), or null. */ near?: TurnHand | null }
export interface SecretBeats { beats: ShowcaseBeat[]; /** Which signs a hand makes (none: the nod stood in). */ signs: ('hush' | 'pinky')[] }

/** The one hand she has up by her face now (closer to it than her upper arm is long, so any model's own size); null: neither, both, or unreadable. */
export function handAtHerFace(mesh: Pick<SkinnedMesh, 'skeleton'>, head: Object3D | null): TurnHand | null {
  if (!head) return null;
  const at = (name: string) => figureBone(mesh, [name])?.getWorldPosition(new Vector3()) ?? null, face = head.getWorldPosition(new Vector3());
  const up = (prefix: string) => { const [arm, elbow, wrist] = [at(`${prefix}腕`), at(`${prefix}ひじ`), at(`${prefix}手首`)]; return !!arm && !!elbow && !!wrist && wrist.distanceTo(face) < arm.distanceTo(elbow); }; // ui-zh-ok: bone names inside model files
  const left = up('左'), right = up('右'); // ui-zh-ok: bone names inside model files
  return left === right ? null : left ? 'left' : 'right';
}

// ui-zh-ok: the performer's own note of what a beat is for, never shown
const FEEL = '你们的暗号';

export function secretBeats(steps: readonly SignalStep[], hands: SecretHands, side: 'left' | 'right'): SecretBeats {
  const beats: ShowcaseBeat[] = [], signs: SecretBeats['signs'] = [];
  let stoodIn = false;
  const add = (beat: Omit<ShowcaseBeat, 'feel'>) => { beats.push({ ...beat, feel: FEEL }); };
  // Both signs on one hand, or neither: a finger at her lips and the other hand's little finger would read as two things.
  const wanted = [...new Set(steps.flatMap(step => step.do === 'hush' || step.do === 'pinky' ? [step.do] : []))];
  const able = (one: 'left' | 'right') => wanted.every(sign => beatOnAHand({ kind: 'hand-sign', sign, side: one }, hands.canDraw, hands.held, hands.off));
  const hand = !wanted.length || hands.off ? null : hands.near && able(hands.near) ? hands.near : able('right') ? 'right' as const : able('left') ? 'left' as const : null;
  for (const { at, dur, do: what, size } of steps) {
    if (what === 'look-away') add({ at, dur, kind: 'glance', dir: side === 'left' ? 'down-left' : 'down-right', intensity: size });
    else if (what === 'smile') add({ at, dur, kind: 'expression', name: 'warm-smile', onset: 'quick', intensity: 0.45 * size });
    else if (what === 'warm') add({ at, dur, kind: 'expression', name: 'warm-smile', onset: 'quick', intensity: Math.min(1, 0.35 + 0.75 * size) });
    else if (what === 'nod') add({ at, dur, kind: 'expression', name: 'confirm-smile', onset: 'quick', intensity: size });
    else if (what === 'slow-blink') add({ at, dur, kind: 'blink-style', style: 'soft', intensity: size });
    else if (hand) { add({ at, dur, kind: 'hand-sign', sign: what, side: hand, intensity: size }); signs.push(what); }
    else if (!stoodIn) { stoodIn = true; add({ at, dur: 1.4, kind: 'expression', name: 'confirm-smile', onset: 'quick', intensity: size }); add({ at: at + 0.5, dur: 1.6, kind: 'blink-style', style: 'soft', intensity: size }); }
  }
  return { beats, signs };
}
