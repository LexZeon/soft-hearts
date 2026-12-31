/**
 * 只有你们懂的暗号 (I-308 prototype, default off; docs/claude/2026-12-23-secret-signal.md): the two of you agree in chat that a way you
 * knock on her means something ("以后我敲你两下，就是今天有点累"); later you knock, type nothing, and she answers with the line she chose
 * that day. Pure: types and closed words only.
 *
 * One circle: she writes the agreement down with an unseen mark in her own reply (parse.ts) -> the host keeps it (electron/initiative/
 * secret-signal/store.ts) -> your knocks in the small window are counted (rhythm.ts) -> her mood and character shape the answer (choose.ts)
 * -> the small window plays it and shows her kept line, no model called -> her mood moment -> her next turn knows it happened (prompt.ts).
 *
 * `SignalInput` is the one place an entrance is named. Holding her hand, a said codeword or a reach to the camera are later entrances to the
 * same store and page: a new word here, its recogniser, and nothing else.
 */
import type { HerMood } from '../../mood/reading';

/** Quick knocks on her in the small window, then stillness. */
export const SIGNAL_INPUTS = ['tap2', 'tap3', 'tap4'] as const;
export type SignalInput = typeof SIGNAL_INPUTS[number];
export const inputOfKnocks = (knocks: unknown): SignalInput | null => knocks === 2 ? 'tap2' : knocks === 3 ? 'tap3' : knocks === 4 ? 'tap4' : null;

/** What her hand does: a finger to her lips and then a little finger; only one of them; or no hand at all. */
export const SIGNAL_ACTS = ['hush-pinky', 'hush', 'pinky', 'nod'] as const;
export type SignalAct = typeof SIGNAL_ACTS[number];

/** What it means to you, as far as her mood needs to know: tired and low also move her concern. */
export const SIGNAL_FEELS = ['tired', 'low', 'happy', 'close', 'other'] as const;
export type SignalFeel = typeof SIGNAL_FEELS[number];

export interface SecretSignal {
  readonly id: string;
  readonly input: SignalInput;
  readonly act: SignalAct;
  readonly feel: SignalFeel;
  /** What it means, in her words ("今天有点累"). */
  readonly means: string;
  /** The line she answers with, exactly as agreed. */
  readonly say: string;
  /** When you agreed on it. */
  readonly at: number;
  /** How often you have used it, and the last time (0: never). */
  readonly used: number;
  readonly lastAt: number;
}

export type SignalMarker = { readonly kind: 'set'; readonly spec: Pick<SecretSignal, 'input' | 'act' | 'feel' | 'means' | 'say'> } | { readonly kind: 'drop'; readonly which: number };

/** Her at this moment, as the answer reads it. */
export interface SignalNow {
  readonly mood: Readonly<HerMood> | null;
  /** She is hurt and it shows. */
  readonly hurt: boolean;
  /** 0..100, 50 = usual (the I-037 dispositions). */
  readonly character: { readonly shy: number; readonly lively: number; readonly restrained: number; readonly clingy: number } | null;
}

/** One step of her answer: seconds from the start. The small window plays them through its own performer. */
export type SignalStep =
  | { readonly at: number; readonly dur: number; readonly do: 'look-away' | 'smile' | 'warm' | 'slow-blink' | 'nod'; readonly size: number }
  | { readonly at: number; readonly dur: number; readonly do: 'hush' | 'pinky'; readonly size: number };

export interface SignalAnswer { readonly steps: readonly SignalStep[]; /** When her line comes (s). */ readonly lineAt: number; /** Closed words for the record: what shaped it. */ readonly why: readonly SignalWhy[] }
export const SIGNAL_WHYS = ['close', 'missed-you', 'sleepy', 'held-back', 'shy', 'lively', 'restrained'] as const;
export type SignalWhy = typeof SIGNAL_WHYS[number];

/** The cue to the small window (on the reactions' channel, kind 'secret'); checked again there. */
export interface SecretSignalCue { readonly id: string; readonly kind: 'secret'; readonly steps: readonly SignalStep[]; readonly line: string; readonly lineAt: number }
/** The window's second answer about a cue: whether her line came out (the first one, under the cue's own id, is about her body). */
export const secretLineId = (cueId: string): string => `${cueId}.line`;
const STEP_WORDS = new Set<string>(['look-away', 'smile', 'warm', 'slow-blink', 'nod', 'hush', 'pinky']);
const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export function readSecretSignalCue(value: unknown): SecretSignalCue | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.kind !== 'secret' || Object.keys(v).sort().join(',') !== 'id,kind,line,lineAt,steps') return null;
  if (typeof v.id !== 'string' || !/^secret-[A-Za-z0-9-]{1,80}$/u.test(v.id) || typeof v.line !== 'string' || v.line.length > 80 || !within(v.lineAt, 0, 12)) return null;
  if (!Array.isArray(v.steps) || !v.steps.length || v.steps.length > 8) return null;
  const steps: SignalStep[] = [];
  for (const one of v.steps as Record<string, unknown>[]) {
    if (!one || typeof one !== 'object' || !within(one.at, 0, 12) || !within(one.dur, 0.1, 8) || !within(one.size, 0, 1) || !STEP_WORDS.has(one.do as string)) return null;
    steps.push({ at: one.at, dur: one.dur, do: one.do, size: one.size } as SignalStep);
  }
  return { id: v.id, kind: 'secret', steps, line: v.line, lineAt: v.lineAt };
}

/** The page's request (it rides on the herAlarms call: the preload may not grow) and what it sees. */
export type SecretSignalsRequest = { readonly action: 'secret-signals'; readonly forget?: string; readonly page?: unknown };
export interface SecretSignalsView { readonly on: boolean; readonly items: readonly Pick<SecretSignal, 'id' | 'input' | 'means' | 'say' | 'at' | 'used'>[] }
export const isSecretSignalsRequest = (value: unknown): value is SecretSignalsRequest => !!value && typeof value === 'object' && (value as { action?: unknown }).action === 'secret-signals';
