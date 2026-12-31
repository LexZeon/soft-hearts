/**
 * 语音输入's wiring, 「打着电话时电脑锁屏」, and the camera alone (docs/claude/2026-12-28-call-when-locked.md): gives LockedScreen its ports. Whose lock it was, and when the
 * system is asked, is decided in electron/senses/locked-screen.ts; closing and opening is MediaRuntime.holdForLock (the camera) and
 * AudioCaptureHost.rest (the microphone, through syncAudioCapture). Nothing here ends a call or moves a switch.
 */
import { powerMonitor } from 'electron';
import type { CardLanguage } from '../../shared/foundation/character-card';
import type { RuntimeState } from '../../shared/foundation/runtime-state';
import type { PresenceView } from '../../shared/behaviors/user-activity/interface';
import { callLockedNote } from '../../shared/voice/call-locked-note';
import { cameraUses, LockedScreen, presenceWhileLocked, STILL_LOCKED_EVERY_MS } from '../senses/locked-screen';
import type { MediaRuntime } from '../senses/media-runtime';

export interface CallLockedNeeds {
  /** Read when used: 看 makes it after 语音输入. */
  media(): Pick<MediaRuntime, 'state' | 'holdForLock'> | undefined;
  mediaChanged(previous: RuntimeState): void;
  voiceCall: { readonly on: boolean; readonly controller: { readonly since: number | null }; voiceChanged(): void };
  power?: { on(event: string, then: () => void): unknown; getSystemIdleTime(): number; getSystemIdleState?(threshold: number): string };
  /** What was half said in the call is over (a thought begun at its pause: CallEarlyThink.goOn). */
  halfSaid?(): void;
}

/** Longer than any lock: the system's answer then says "locked" or not, and nothing about when the keyboard was touched. */
const NEVER_IDLE_S = 1_000_000_000;

let screen: LockedScreen | null = null;
/** The user locked the screen and her microphone and camera are closed for it: nothing new of hers is started meanwhile (what the user asked to be told on time still comes). */
export const lockRests = (): boolean => screen?.resting === true;

/** What the opening choice and her urge read. */
export const presenceBehindLock = (seen: PresenceView | null): PresenceView | null => presenceWhileLocked(seen, lockRests());

/** The control window's snapshot (「拍照」) uses the camera with both switches off: electron/main.ts keeps that permission, given for one shot. */
let snapshot: () => boolean = () => false;
/** The same answer, and the lock knows of it: a shot asked for behind a locked screen waits for the unlock (electron/wiring/shell-wiring.ts guardSession). */
export function lockKnowsSnapshot(on: () => boolean): () => boolean {
  snapshot = on;
  return () => { const now = on(); if (now) screen?.switched(); return now; };
}

/** For her next typed turn: from when to when the camera rested and she did not see the user. `done`: her reply completed, so she was told (brain-turn-facts-wiring.ts). */
export function unseenBehindLock(language: CardLanguage | null): { line: string; done(): void } {
  const at = screen, span = at?.unseen() ?? null;
  return { line: callLockedNote(null, language, span).trim(), done: () => at?.toldUnseen(span) };
}

export function wireCallLocked(needs: CallLockedNeeds) {
  const power = needs.power ?? powerMonitor, { voiceCall } = needs;
  const locked = screen = new LockedScreen({
    on: (event, then) => { power?.on(event as 'suspend', then); },
    idleSeconds: () => power.getSystemIdleTime(),
    stillLocked: () => { const now = power.getSystemIdleState?.(NEVER_IDLE_S); return now === 'locked' ? true : now === 'active' || now === 'idle' ? false : null; },
    every: look => { const timer = setInterval(look, STILL_LOCKED_EVERY_MS); timer.unref?.(); return () => clearInterval(timer); },
    hears: () => needs.media()?.state.voiceInput === true,
    camera: () => cameraUses(needs.media()?.state, snapshot()),
    sees: () => { const state = needs.media()?.state; return !!state && (state.cameraLocal === true || (state.cameraImages === true && state.cameraHeld !== true)); },
    call: () => voiceCall.on ? voiceCall.controller.since : null,
    rest: on => {
      const runtime = needs.media();
      if (on) needs.halfSaid?.();
      if (!runtime) return;
      const previous = { ...runtime.state };
      if (runtime.holdForLock(on)) needs.mediaChanged(previous);
      voiceCall.voiceChanged(); // both windows say so at once
    },
    now: () => Date.now(),
  });
  return {
    /** Before the microphone and the camera follow their switches (syncAudioCapture, called at every change of the switches before any window is told). */
    switched: () => locked.switched(),
    /** What every window of the call is told. */
    live: (): { locked?: true } => locked.resting ? { locked: true } : {},
    /** For her next turn, once. */
    note: (language: CardLanguage | null): string => { const unseen = locked.unseen(); locked.toldUnseen(unseen); return callLockedNote(locked.takeUnheard(), language, unseen); },
  };
}
