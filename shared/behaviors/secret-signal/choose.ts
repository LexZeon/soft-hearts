/**
 * How she answers a signal now: the same agreed line every time, and a body that is hers today. Reads O, M, A, C and the hurt against her own
 * usual (shared/mood/reading.ts), and her character; at her baseline with a middling character it is exactly the agreed act.
 *  - close (O up) or missing you (M): quicker and bigger;  - sleepy (A): a slow blink, a small smile, the line; no hand;
 *  - hurt, or under much more strain than usual (C): she waits a beat and keeps it small, and she still answers;
 *  - shy: her eyes leave you first;  - lively: straight to it, bigger;  - restrained: of "lips, then little finger" only the first, and a nod
 *    (an act of the little finger alone that you two agreed on is still that act).
 * Pure; `random` only moves the times a little.
 */
import { gain, liftOf, sleepyOf } from '../../mood/reading';
import type { SignalAct, SignalAnswer, SignalNow, SignalStep, SignalWhy } from './interface';
import { SECRET_SIGNAL_KNOBS } from './knobs';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

export function chooseSignalAnswer(act: SignalAct, now: SignalNow, random: () => number = Math.random, k = SECRET_SIGNAL_KNOBS.answer): SignalAnswer {
  const { mood, character: c } = now, why: SignalWhy[] = [];
  const O = liftOf(mood, 'O'), missed = clamp(((mood?.M ?? 0) - k.missed) / (100 - k.missed), 0, 1);
  const held = now.hurt || liftOf(mood, 'C') >= k.heldC, sleepy = sleepyOf(mood) >= k.sleepy;
  const shy = (c?.shy ?? 50) >= k.shy, restrained = (c?.restrained ?? 50) >= k.restrained, lively = !shy && !restrained && (c?.lively ?? 50) >= k.lively;
  if (O > 0.12) why.push('close');
  if (missed > 0) why.push('missed-you');
  if (sleepy) why.push('sleepy');
  if (held) why.push('held-back');
  if (shy) why.push('shy'); else if (restrained) why.push('restrained'); else if (lively) why.push('lively');
  const size = r2(clamp(0.65 * gain(O, k.sizeO, 0.7, 1.35) * (1 + k.sizeM * missed) * (lively ? 1.25 : shy || restrained ? 0.8 : 1) * (held ? 0.65 : 1), 0.25, 1));
  const pace = clamp(gain(O, k.paceO, 0.8, 1.25) * (1 + k.paceM * missed) * (lively ? 1.1 : shy ? 0.88 : 1) * (held ? 0.85 : 1), 0.7, 1.4);
  const vary = (s: number) => s * (1 + k.vary * (2 * clamp(random(), 0, 1) - 1)) / pace;
  const steps: SignalStep[] = [];
  let t = held ? k.heldS : vary(k.beginS);
  const step = (what: SignalStep['do'], dur: number, at = t) => { steps.push({ at: r2(at), dur: r2(dur), do: what, size } as SignalStep); };
  if (sleepy) { step('slow-blink', 1.6); step('smile', 2.6, t + 0.5); return { steps, lineAt: r2(t + 1.1), why }; }
  if (shy) { const away = vary(k.awayS); step('look-away', away); t += away * 0.9; }
  // Restrained: only one sign of it.
  const hands: SignalAct = restrained && act === 'hush-pinky' ? 'hush' : act;
  if (hands === 'nod') { step('nod', 1.4); step(held ? 'smile' : 'warm', 2.8, t + 0.4); return { steps, lineAt: r2(t + 0.9), why }; }
  let lineAt = t + 1.0;
  if (hands !== 'pinky') { const dur = vary(k.hushS); step('hush', dur); step('smile', dur, t + 0.5); t += dur - 0.5; lineAt = t + (hands === 'hush' ? 0.1 : 0.9); if (restrained) step('nod', 1.2, t); }
  if (hands !== 'hush') { const dur = vary(k.pinkyS); step('pinky', dur); step(held ? 'smile' : 'warm', dur, t + 0.3); }
  return { steps, lineAt: r2(lineAt), why };
}
