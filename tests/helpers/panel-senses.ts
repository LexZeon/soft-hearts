/** The full-screen panel's switches for a test page: every sense on unless told otherwise, and a click that flips the one it names. */
import { SENSE_ROWS, type SenseRow, type SenseSwitchLook } from '../../shared/unbound/sense-switches';
export const senseLooks = (over: Partial<Record<SenseRow, Partial<SenseSwitchLook>>> = {}): SenseSwitchLook[] =>
  SENSE_ROWS.map(row => ({ row, on: true, byYou: false, why: null, ...over[row] }));
export const senseApi = (looks: () => SenseSwitchLook[] = () => senseLooks()) => ({ senseSwitches: async () => looks(), setSense: async () => looks() });
