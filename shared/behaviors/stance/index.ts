/**
 * I-292: how she stands (./README.md). The owner's switch is the setting 「她站着时松一点」 (AppSettings.easyStand, on by default), which the companion
 * window's stage hands to setStanceOn at run time. A page that never does (full screen, tests, tools) has STANCE_KNOBS.enabled: off, every
 * frame is what it was before.
 */
import { STANCE_KNOBS } from './knobs';
export { STANCE_KNOBS, type StanceKnobs } from './knobs';
export { Glide } from './glide';
export { NO_STANCE, PLAIN_CHARACTER, Stance, stanceManner, type StanceBody, type StanceCharacter, type StanceFrame, type StanceInput, type StanceManner, type StanceMood, type StancePhase, type StanceReason, type StanceRot } from './stance';

let override: boolean | null = null;
export function stanceOn(): boolean { return override ?? STANCE_KNOBS.enabled; }
/** The window stage's setting, tests and the compare page: on, off, or back to the knob (null). */
export function setStanceOn(on: boolean | null): void { override = on; }
