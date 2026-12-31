/**
 * 2026-12-22（用户选「轻声回应」）：深夜或她犯困时，你先碰她，她可以照白天那样回应一次，只是这一句声音轻。
 * 只放开这一种：她自己起头的话（含全屏里「注意到你做了什么」）照旧安静；睡着照旧不出声。
 * 记录：docs/claude/2026-12-22-night-touch.md。
 *
 * Pure; imports nothing that runs. The host (electron/initiative/inner-loop/) and the page (src/voice) both read it.
 */
import { TOUCH_RESPONSE_KNOBS } from './knobs';

/** The inner loop's quiet reading (shared/initiative/inner-loop.ts InnerLoopQuiet). */
export interface TouchQuiet { readonly asleep: boolean; readonly drowsy: boolean; readonly night: boolean; readonly quiet: boolean }

/** This line is the soft answer: the user's own touch asked for it (`byHand`), it is night or she is drowsy, and she is not asleep. */
export function softTouchNow(quiet: TouchQuiet, byHand: boolean): boolean {
  return byHand === true && !quiet.asleep && (quiet.night || quiet.drowsy);
}

/** What still keeps her from answering a touch: asleep, or a quiet that is neither night nor drowsiness (an unreadable clock). */
export function touchStopsAtQuiet(quiet: TouchQuiet): boolean {
  return quiet.asleep || (quiet.quiet && !quiet.night && !quiet.drowsy);
}

/** What she is told for that line, beside what you did: the fact only. */
export function softTouchFact(quiet: TouchQuiet): string {
  const facts = [...(quiet.night ? ['现在是深夜'] : []), ...(quiet.drowsy ? ['你现在很困'] : [])];
  return facts.length ? `${facts.join('，')}。` : '';
}

/**
 * The voice settings one line is read with: a soft one gets a copy with the volume turned down (knob softAnswerDb), every other line the
 * settings as they are. The settings themselves are never written, so the next line is at your usual level however this one ends.
 * Every voice path takes its level from this `volume` (the system voice's utterance, the cloud and instrument player's gain, which sits
 * after the loudness following).
 */
export function lineVoice<V extends { readonly volume: number }>(voice: V, soft: boolean, db: number = TOUCH_RESPONSE_KNOBS.softAnswerDb): V {
  if (soft !== true) return voice;
  return { ...voice, volume: voice.volume * 10 ** (Math.min(0, db) / 20) };
}
