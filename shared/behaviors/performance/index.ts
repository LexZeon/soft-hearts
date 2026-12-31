/**
 * 表演层 (I-290 step 1, docs/claude/2026-12-14-performance-layer-step1.md; README.md here): an expression or a move is a short scene,
 * not one face or one pose. Pure, model-general (a model without a morph or a bone: that channel does nothing). Every number is in
 * ./knobs.ts; the switch is PERFORMANCE_KNOBS.enabled (off: the stages are byte for byte what they were before the layer).
 */
export { PERFORMANCE_KNOBS, type PerformanceKnobs } from './knobs';
export { S5, bump, eased, beatValue, beatEnd, type BeatShape } from './envelope';
export { BODY_KEYS, NO_BODY, PerformanceScenes, lagOf, seeded, vary, type BodyKey, type BodyOffsets, type ChainChannel, type SceneBeat } from './scene';
export { SMILES, expressionPlan, faceLag, type ExpressionPlan, type FacePart } from './expression';
export { DelayLine, FaceDelay, SMILE_SLOTS, SmileTail, namedPart, slotPart } from './face-lag';
export { NEUTRAL_MOTION, moodMotion, tunedSpring, withCharacter, type MoodMotion, type MoodNumbers } from './mood';
export { SpeechAhead, speechMouthGoal, type SpeechMouthState } from './speech';
export { QUIET as REACTION_QUIET, ReactionStudy, quietContentRollOn, reactionStudyOn, setQuietContentRollEnabled, setReactionStudyEnabled, type Accent as ReactionAccent, type ReactionInput } from './reaction-study';
export { BodyPerformance, type BodyPerformanceFrame, type BodyPerformanceInput, type Turn } from './body';
export type { PerformanceSoft, SoftBeatDrive, SoftTool } from './soft';
import { PERFORMANCE_KNOBS } from './knobs';

let override: boolean | null = null;
/** The layer is on now (the knob, unless a test set it). Read every frame, so a switch takes effect on the next one. */
export function performanceOn(): boolean { return override ?? PERFORMANCE_KNOBS.enabled; }
/** Tests (and a developer readout later): on, off, or back to the knob (null). */
export function setPerformanceOn(on: boolean | null): void { override = on; }
