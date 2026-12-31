/** I-278: her forehead against yours (README.md of the family, 「抵额头」). */
import { earlyOn } from '../../../foundation/early-features';
import { FOREHEAD_KNOBS } from './knobs';
export { FOREHEAD_KNOBS, FOREHEAD_KNOB_RANGES } from './knobs';
export { answerWait, foreheadReading, keepsAway, ownForehead, type ForeheadHer, type ForeheadReading } from './will';
export { foreheadSpot, planForehead } from './plan';
export { ForeheadWait, parseForeheadWait, type ForeheadPlace, type ForeheadWaitAnswer, type ForeheadWaitReport, type WaitPointer } from './wait';
/** The one switch, read on the host and on the page. */
export const foreheadOn = (): boolean => FOREHEAD_KNOBS.enabled || earlyOn('forehead');
