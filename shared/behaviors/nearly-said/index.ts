/** 话到嘴边 (README.md here): the only entry. */
import { earlyOn } from '../../foundation/early-features';
import { NEARLY_SAID } from './knobs';
/** Off as shipped; on where new features are opened early (shared/foundation/early-features.ts). */
export const nearlySaidOn = (): boolean => NEARLY_SAID.enabled || earlyOn('nearly-said');
export { NEARLY_SAID, type NearlyPose } from './knobs';
export { DraftWatch, type PutAway } from './watch';
export { chooseNearly, nearlyDrive, type NearlyCharacter, type NearlyManner, type NearlySource } from './choose';
export { NearlyScript, type NearlyBeat } from './script';
export { NEARLY_TURN_FACT, nearlyFactOf, parseNearlyFact, type NearlyFact } from './fact';
