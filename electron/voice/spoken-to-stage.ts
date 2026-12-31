import { isStopOnly } from '../../shared/behaviors/call-listen/stop-call';
/**
 * 2026-12-26 (docs/claude/2026-12-26-codex-red-丙.md): a sentence of continuous voice input while the one you clicked is someone else on the
 * full-screen stage is hers (I-209 step 3: 点谁和谁说). It goes to her as a line typed to her does, so her card, memory, mood, bubble and voice
 * answer it. 2026-12-27 (docs/claude/2026-12-27-voice-walk.md, 5): in a call too; before, every sentence of a call was the desktop companion's, and
 * one for her was joined to the next one for the first. Sentences go in the order they were heard, each once nothing is being answered in voice
 * (that reply is not cut off for it).
 */
export interface SpokenToStagePorts {
  /** The window only listens for the desktop companion's name (no call on). */
  forName(owner: string): boolean;
  /** The one you clicked, when that is someone else on stage; else null. */
  addressee(): string | null;
  /** That one's name, for the words that come back to you. */
  name?(id: string): string | null | undefined;
  /** A voice reply is still being made (in a call: or has not been said yet), or someone else than `to` still answers. `afterOther`: the sentence before this one was for someone else. */
  replying(to: string, afterOther: boolean): boolean;
  /** What is read aloud stops: you spoke over it, to `to`. */
  quiet(to: string, afterOther: boolean): void;
  /** You said nothing but "stop": what is read aloud, or about to be, stops (without it: as `quiet` for `to`). */
  stop?(): void;
  /** Someone else on stage than `to` says something, or is about to. */
  others?(to: string): boolean;
  /** One of them still writes an answer, and nothing of it is read aloud yet. */
  unread?(): boolean;
  /** `back`: it cannot be said there. */
  say(text: string, to: string, back: () => void): void;
  wait(ms: number): Promise<void>;
}

const STEP_MS = 100;
/** Only a bound on the wait: two minutes, longer than any reply takes. */
const STEPS = 1_200;

/**
 * Hands one recognized sentence to the one it was said to. True: it is taken (the desktop companion gets no turn of it). `still`: the capture
 * that heard it is still on; false later, `back` gets the words.
 */
export type StageSentence = (text: string, still: () => boolean, back: (meant?: string) => void) => boolean;

/**
 * Asked as a clip is sent to be recognized, or, with T held, as the voice in it begins (./voice-chat-host.ts `voiced`): settled then, not when
 * the words come back: who you click meanwhile, or she leaving, changes nothing. Null: the desktop companion's, as before.
 */
export function spokenToStage(ports: SpokenToStagePorts): (owner: string) => StageSentence | null {
  let before: Promise<void> = Promise.resolve(), heard: string | null = null, sent: string | null = null, waiting = 0;
  const after = (one: string | null, to: string) => one !== null && one !== to;
  return owner => {
    if (ports.forName(owner)) return null;
    const to = ports.addressee();
    if (!to) return null;
    let name: string | undefined;
    try { name = ports.name?.(to) ?? undefined; } catch { /* without a name */ }
    const overOther = ports.others?.(to) === true;
    return (text, still, giveBack) => {
    const back = () => giveBack(name);
    // Nothing but "stop", with a sentence still waiting, or over someone else than the one clicked: it stops, and is no line for anybody (it would
    // wait too, and then cut the answer to the one before it). An answer still being written stops as for a typed line: the one who writes it is told.
    if (isStopOnly(text) && (waiting > 0 || overOther)) {
      const writer = sent !== null && ports.unread?.() ? sent : null;
      if (ports.stop) ports.stop(); else ports.quiet(to, false);
      if (writer !== null) ports.say(text, writer, () => { /* she left: nothing is written any more */ });
      return true;
    }
    ports.quiet(to, after(heard, to)); heard = to; waiting++;
    before = before.then(async () => {
      try { for (let step = 0; step < STEPS && still() && ports.replying(to, after(sent, to)); step++) await ports.wait(STEP_MS); } finally { waiting--; }
      if (still()) { sent = to; ports.say(text, to, back); } else back(); // voice input went off meanwhile: not sent, back to you
    }).catch(() => { back(); });
    return true;
    };
  };
}
