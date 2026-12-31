/** A command for the director from the host (a peek, a kiss, a hug; a cancel; I-203 a frame of her reply), as the page takes it. Moved out of src/unbound/main.ts (2026-12-25). */
import { parsePeekSideCommand, type PeekCommand } from '../../../shared/unbound/director';
import { parseDirectorPlan } from '../../../shared/unbound/close-moments';
import type { Director, DirectorWorld } from './director';

/** `started`: a plan began (null figure: nothing starts). */
export function takePeekCommand(value: PeekCommand, director: Pick<Director, 'command'>, world: DirectorWorld | null, hasFigure: boolean, started: () => void): void {
  if (!world || !value || typeof value !== 'object') return;
  if (value.type !== 'start') { const side = parsePeekSideCommand(value); if (side) director.command(side, world); return; }
  if (typeof value.id !== 'string') return;
  const plan = parseDirectorPlan(value.plan);
  if (!plan || !hasFigure) return;
  director.command({ type: 'start', id: value.id.slice(0, 40), plan, trial: value.trial === true, armAfterMs: Math.min(5_000, Math.max(0, Number(value.armAfterMs) || 0)) }, world);
  started();
}
