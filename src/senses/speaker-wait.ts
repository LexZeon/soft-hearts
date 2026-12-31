/**
 * The microphone is asked for and nothing is heard yet: is it the speaker? (docs/claude/2026-12-30-slow-speaker.md)
 * The browser has one audio thread and echo cancellation needs the speaker, so behind a speaker that is waking up (13 s as a rule, up to 58 s
 * measured) no microphone opens. The host gives an opening nobody answers 45 s (electron/senses/opening-wait.ts); only this window can tell it that
 * the speaker is what is waited for. The device list says nothing: the browser answers it from memory while its sound service stands still.
 *
 * So the speaker itself is asked, with the inaudible element that wakes it for her voice (src/voice/sound-ready.ts askSpeaker): it plays, or it does not.
 *   - Late, at SPEAKER_ASK_MS: asked first, the speaker would keep the stand-in that hears at once from opening (./mic-cover.ts). By then that one is open or was too late.
 *   - Not playing at SPEAKER_TOLD_MS: told, once; and once more when it wakes. Refused or no such element: nothing is known and nothing is said.
 *   - A microphone that never answers can hold the browser's audio thread itself, and the element with it. So her own voice's clock on the same speaker
 *     (`goes`) is looked at too: a speaker that is sounding is awake, whatever the element does.
 * It asks nothing of any microphone, and ends with the wait: heard, off, replaced.
 */
export const SPEAKER_ASK_MS = 17_000;
/** From here on every place that says 「在接通」 says what is waited for. */
export const SPEAKER_TOLD_MS = 20_000;

export interface SpeakerWaitPorts {
  /** Plays something inaudible on the system's speaker. `awake`: it plays (false: it could not). `stop`: at any time. */
  ask(): { awake: Promise<boolean>; stop(): void };
  /** The clock of her voice on that speaker; null when none is open there. */
  goes(): number | null;
  tell(asleep: boolean): void;
}

export class SpeakerWait {
  private off: ((heard: boolean) => void) | null = null;
  constructor(private readonly ports: SpeakerWaitPorts) {}
  /** A wait begins; the one that was on is over. */
  begin(): void {
    this.end();
    let live = true, told = false, answered = false, stop = () => {}, from: number | null = null;
    let timer = setTimeout(() => {
      from = this.ports.goes();
      const asked = this.ports.ask(); stop = asked.stop;
      void asked.awake.then(awake => {
        if (!live) return;
        answered = true; stop();
        if (told && awake) { told = false; this.ports.tell(false); }
      });
      timer = setTimeout(() => {
        const now = this.ports.goes();
        if (answered || from !== null && now !== null && now > from) { stop(); return; }
        told = true; this.ports.tell(true);
      }, SPEAKER_TOLD_MS - SPEAKER_ASK_MS);
    }, SPEAKER_ASK_MS);
    this.off = heard => { live = false; clearTimeout(timer); stop(); if (heard && told) this.ports.tell(false); };
  }
  /** `heard`: the microphone is heard, so what was told of the speaker is taken back. */
  end(heard = false): void { const { off } = this; this.off = null; off?.(heard); }
}
