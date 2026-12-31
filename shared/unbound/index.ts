// Unbound (part 7), shared half: the public page. Other parts, the wiring and the contract import Unbound only through this file
// (overhaul plan section 8). Files inside shared/unbound/ import each other directly.
// What is here is exactly what was imported from outside on 2026-11-16 (`node scripts/dev/part-surface.mjs --part unbound`).

// What she senses in Unbound, built from the app's state (the wiring).
export { sensesFrom } from './senses';
// The control window's Unbound switch: its view and patch (wire types the contract names).
export type { UnboundControlPatch, UnboundControlView } from './scene';
// Batches D, F: while she is out, the companion window's facts of her full-screen kinds are not taken (each line once).
export { companionFactAllowed, type HerFactKind } from './sense-relay';
// Arm ability per model (arm-gesture-capability): the stage's check-up page asks it, the page that builds her figure reports it.
export { SPEECH_BEAT_ARM_POSES, armWordHand, armWordsCannot, type ArmAbilityReport, type HandMissingReason } from './arm-ability';
export { ClickClassifier, CLICK_RULES } from './click'; // the small window's tap uses the same rule (src/mood/tap-watch.ts)
// I-250: the listening's minimum-jerk value, for her head's tilt in a call (src/unbound/window-mode/window-ear-tilt.ts).
export { Ease } from '../behaviors/graded-listening/choose';
