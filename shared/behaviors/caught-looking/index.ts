/** 偷看你，被你抓到了 (README.md here): the only entry. */
import { earlyOn } from '../../foundation/early-features';
import { CAUGHT_LOOKING } from './knobs';
/** Off as shipped; on where new features are opened early (shared/foundation/early-features.ts). */
export const caughtLookingOn = (): boolean => CAUGHT_LOOKING.enabled || earlyOn('caught-looking');
export { CAUGHT_LOOKING, PRETENDS, type CaughtPose, type Pretend, type PretendHand } from './knobs';
export { caughtDrive, chooseManner, choosePretend, lookS, nextPeekS, type CaughtCharacter, type CaughtManner, type CaughtSource } from './choose';
export { CaughtWatch, onFace, stillThere, type CaughtSpot } from './spot';
export { CaughtScript, type CaughtBeat, type CaughtEvent, type CaughtInput } from './script';
export { CAUGHT_TURN_FACT, parseCaughtFact, type CaughtFact } from './fact';
