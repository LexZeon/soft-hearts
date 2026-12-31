/** "看"是真的看 (I-107, I-081): the public page of this behaviour folder (README.md). */
export { REAL_LOOKING, realLookingOn, type RealLookingKnobs } from './knobs';
export { aimAt, seenDirection, type Aim, type Offset } from './aim';
export { lookedAtSpot, MOST_SIGHTS, parseSightsReading, SIGHT_KINDS, THEIRS, toUnits, type Sight, type SightKind, type SightsReading } from './sights';
export { placeSaid, type ScreenPlace } from './places';
export { lookTemper, USUAL_LOOKER, type LookCharacter, type LookMood, type LookTemper } from './temper';
export { fillsScreen, meantWindow, seenSpot, windowSaid, WindowSwitch, type WindowMeant } from './windows';
export { RealLook, type LookEvent, type LookInput, type LookKind, type LookOut, type Seen } from './look';
