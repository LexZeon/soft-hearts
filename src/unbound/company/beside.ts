/**
 * Which way somebody else on stage is from her, for a glance over there (I-312, window-mode/window-wants.ts): the one you were last with if that is not
 * herself, else the nearest. From facing you: + toward her left (the right of your screen). Written each frame by the stage page, one page a character.
 */
import type { StageView } from '../../../shared/unbound/company/bodies';

const BESIDE = Object.freeze({ least: 0.24, most: 0.5, farM: 1.6 });
let there: number | null = null;

export function besideOf(view: Pick<StageView, 'self' | 'others' | 'focus'> | null, xM: number): number | null {
  if (!view?.others.length) return null;
  const other = view.others.find(one => one.id === view.focus) ?? [...view.others].sort((a, b) => Math.abs(a.xM - xM) - Math.abs(b.xM - xM))[0], dx = other.xM - xM;
  return Number.isFinite(dx) && dx !== 0 ? Math.sign(dx) * (BESIDE.least + (BESIDE.most - BESIDE.least) * Math.min(1, Math.abs(dx) / BESIDE.farM)) : null;
}
export function noteBeside(view: Parameters<typeof besideOf>[0], xM: number): void { there = besideOf(view, xM); }
export const besideNow = (): number | null => there;
