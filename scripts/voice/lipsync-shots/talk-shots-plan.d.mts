// Types for talk-shots-plan.mjs (I-286 step 5), for tests/i286-talk-shots.test.ts.
export interface Take { id: string; voice: 'huihui' | 'zira' | 'david'; text: string; mood?: string; beat?: string; long?: boolean }
export const TAKES: readonly Take[];
export const LONG_TEXT: string;
export const LONG_TAKE: Readonly<Take>;
export const VOICE_NAMES: Readonly<Record<string, RegExp>>;
export function pickVoice<V extends { name: string }>(voices: readonly V[], key: string): V | null;

export interface SpeechEvent { type: string; t: number; name?: string | null; charIndex?: number }
export interface SpeechEntry { text: string; voice?: string; events: SpeechEvent[] }
export interface Word { t: number; from: number; to: number; text: string }
export interface Utterance { text: string; voice?: string; start: number; end: number | null; words: Word[] }
export function utterances(log: readonly SpeechEntry[] | null | undefined, t0: number): Utterance[];
export function wordAt(list: readonly Utterance[], t: number): string;

export interface SheetLayout { width: number; height: number; cell: number; labelH: number; titleH: number; cells: { x: number; y: number }[] }
export function sheetLayout(options: { count: number; columns?: number; cell?: number; labelH?: number; gap?: number; titleH?: number }): SheetLayout;
export function sheetsOf<F extends { img?: unknown; t: number }>(frames: readonly F[], perSheet?: number, span?: { from: number; to: number } | null): F[][];

export type VowelNames = { aa: string | null; ih: string | null; ou: string | null; ee: string | null; oh: string | null };
export interface ShotFrame { t: number; w?: Record<string, number>; img?: unknown }
export function vowelsOf(frame: ShotFrame, names: VowelNames): number[];
export interface MouthNumbers {
  seconds: number | null; openMean: number | null; openMax: number | null; bigSteps: number | null; maxStep: number | null; flaps: number | null;
  shapeChanges: number | null; pauseOpen: number | null; pauses: number; tailOpen: number | null; shares: Record<'a' | 'i' | 'u' | 'e' | 'o', number | null> | null;
}
export function mouthNumbers(frames: readonly ShotFrame[], names: VowelNames, list: readonly Utterance[],
  options?: { stepAt?: number; swing?: number; holdMs?: number; gapMs?: number; tailMs?: number }): MouthNumbers;
export function timeLabel(ms: number): string;
