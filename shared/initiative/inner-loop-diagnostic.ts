/**
 * What is kept about one inner-loop opportunity for the developer panel: categories, timings and counts only, never any text.
 * Pure; re-exported by ./inner-loop.
 */
import type { OpeningWhy } from '../brain';
import { INNER_LOOP_ACTIONS, type InnerLoopAction, type InnerLoopCueKind } from './inner-loop-answer';

export type InnerLoopResult = 'ok' | 'delivered' | 'undelivered' | 'invalid' | 'timeout' | 'cancelled' | 'error' | 'asleep';
/** One developer diagnostic line: categories, timings and counts only, never any text. */
export interface InnerLoopDiagnostic {
  at: number;
  cue: InnerLoopCueKind;
  called: boolean;
  decision: InnerLoopAction;
  result: InnerLoopResult;
  /** The quiet rules withheld speech (drowsy / night) or she was asleep. */
  quiet: boolean;
  /** This speech opportunity was the night's one rest reminder chance. */
  restReminder?: boolean;
  ms: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}
export interface InnerLoopView {
  /** App setting `innerLoop` (default on). */
  enabled: boolean;
  developerMode: boolean;
  /** Newest last; empty unless developer mode recorded them. */
  recent: InnerLoopDiagnostic[];
  /**
   * I-020 #10: the last few "这次挑了什么、为什么" lines, newest first (shared/behaviors/opening-choice/). Developer mode only, memory only:
   * category labels and reasons, never what she said, saw or heard; never in the 体验记录 or a file.
   */
  opening?: OpeningWhy[];
}

const ACTIONS = INNER_LOOP_ACTIONS;
export const INNER_LOOP_RESULTS: readonly InnerLoopResult[] = ['ok', 'delivered', 'undelivered', 'invalid', 'timeout', 'cancelled', 'error', 'asleep'];
const RESULTS = INNER_LOOP_RESULTS;
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** Whitelist copy: any unexpected field (for example text) is dropped. */
export function sanitizeInnerLoopDiagnostic(value: unknown): InnerLoopDiagnostic | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!Number.isSafeInteger(v.at) || (v.at as number) < 0 || (v.cue !== 'motion' && v.cue !== 'speech') || typeof v.called !== 'boolean'
    || !ACTIONS.includes(v.decision as InnerLoopAction) || !RESULTS.includes(v.result as InnerLoopResult) || typeof v.quiet !== 'boolean') return null;
  return { at: v.at as number, cue: v.cue, called: v.called, decision: v.decision as InnerLoopAction, result: v.result as InnerLoopResult,
    quiet: v.quiet, ...(v.restReminder === true ? { restReminder: true } : {}),
    ms: count(v.ms), inputTokens: count(v.inputTokens), outputTokens: count(v.outputTokens), costUsd: count(v.costUsd) };
}
