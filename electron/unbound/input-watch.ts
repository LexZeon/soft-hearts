/**
 * I-190 follow-up in the full-screen input box's senses panel. One click as the
 * companion's eye button (the screen and the dialogue together, off stops the dialogue first) with the same facts
 * (shared/senses/watch-together-state.ts), from the host side: the input box has no window.desktop, so its request comes here and goes
 * through the user's own switch paths (the permission bundle uses the same).
 *
 * 2026-12-21 (docs/claude/2026-12-21-panel-switches.md):
 *  - On asks for the dialogue first. When it does not come (no local recognizer), nothing else is opened and the row says why; what the click
 *    had opened for it goes back.
 *  - While she is out, off here stops the dialogue; the screen is a sense of its own and stays, unless 一起看 is what had opened it: then the
 *    permission bundle turns it off again with it (its `switched`), whichever way the dialogue was turned off.
 *  - She sees the screen but the words that are on (its own, or those of the computer's sound) do not come through: the click connects them
 *    again, and never turns off what it just turned on.
 * Never the camera, the microphone or 「和她一起听」's music: the click reaches only these ports.
 */
import { watchTogetherLook } from '../../shared/senses';
import { type PanelWatchLook, type WatchWhy } from '../../shared/unbound/sense-switches';
import type { AudioReadingView } from '../../shared/voice';

export interface InputWatchPorts {
  /** Screen sharing is on now. */
  screen(): boolean;
  /** The host's 读取音频 view (who is listening and where the capture is), null before there is one. */
  view(): Pick<AudioReadingView, 'sources'> | null;
  /** Anything of the computer's sound is on, the rhythm alone included. */
  sound(): boolean;
  /** Why the words cannot come now, read only (it asks nobody anything); null when they can. */
  wordsBlocked(): Exclude<WatchWhy, 'failed'> | null;
  /** The user turned the screen off out here (the mark stays while 一起看 has it open). */
  screenTurnedOff(): boolean;
  /** The user's own switch paths: screen sharing, and the computer's sound with words for watching (the 'movie' purpose only). */
  setScreen(on: boolean): Promise<void>;
  setDialogue(on: boolean): Promise<void>;
  /** Every use of the computer's sound off, as the app's own step. */
  soundOff(): Promise<void>;
  /** A fresh connection: takes every use of the computer's sound off and puts the same ones, and the dialogue, on again. */
  reconnect(): Promise<void>;
  /** She is out: the screen is left to its own switch. */
  screenHeld(): boolean;
  /** Done with what the off brought about (the screen 一起看 had opened). */
  settled(): Promise<void>;
}
export interface InputWatch {
  look(): PanelWatchLook;
  toggle(): Promise<PanelWatchLook>;
}

export function inputWatchTogether(ports: InputWatchPorts): InputWatch {
  let failed = false; // the last click did not open it, and nothing else says why
  const facts = () => watchTogetherLook({ screen: ports.screen(), view: ports.view() });
  const look = (): PanelWatchLook => {
    const now = facts();
    if (now.on) failed = false;
    return { ...now, why: now.on ? null : (now.hearing === 'off' ? ports.wordsBlocked() : null) ?? (failed ? 'failed' : null), broughtScreen: now.on && ports.screenTurnedOff(),
      listening: ports.view()?.sources?.['system-audio']?.music?.intent === true };
  };
  const off = async () => {
    try { await ports.setDialogue(false); }
    finally { if (!ports.screenHeld()) await ports.setScreen(false); await ports.settled(); }
  };
  const on = async (before: PanelWatchLook) => {
    if (before.hearing === 'error') await ports.reconnect();
    else if (!before.dialogue) {
      const had = ports.sound();
      try { await ports.setDialogue(true); }
      finally { if (!facts().dialogue && !had && ports.sound()) await ports.soundOff(); }
    }
    if (facts().dialogue && !before.seeing) await ports.setScreen(true);
  };
  return {
    look,
    async toggle() {
      const before = look();
      failed = false;
      if (before.on && before.hearing !== 'error') { await off(); return look(); }
      try { await on(before); } catch (error) { console.error(error); } // the row says it did not open
      failed = !facts().on;
      return look();
    },
  };
}
