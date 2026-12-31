// What the other window says about her voice, and the end of it when that window is gone (docs/claude/2026-12-21-page-comes-back.md).
// One window reads her aloud and tells the other over a channel "speaking", "a short sound", "about to speak"; only the reader ever says the
// end. On 2026-12-21 the companion's page died in the middle and the control window's preview went on moving its mouth for ever.
//
// So what is said holds only while the page that said it lives. Every page holds a browser lock for as long as it lives; the browser lets go
// of it when the page is closed, loaded again or its process ends, however it ended. While the other window's speech is on, this one waits
// for the other's lock: getting it means nobody is there to say the end, so it is said here.
export type SpeakerWindow = 'pet' | 'controls'; // no-pet-ok: the existing window kind values
export interface PageLocks { request(name: string, held: () => unknown): Promise<unknown> }

/** One message of the channel, as the listeners take it; the ends are the same words the reader would have sent. */
export type OtherSpeechMessage = boolean | { fillerMouth: null } | { prepare: false };

const lockName = (page: SpeakerWindow): string => `soft-hearts-page:${page}`;
function browserLocks(): PageLocks | null {
  try { return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks as unknown as PageLocks : null; } catch { return null; }
}

export class OtherWindowSpeech {
  private readonly on = { speaking: false, filler: false, preparing: false };
  private waiting = false;
  constructor(private readonly page: SpeakerWindow, private readonly receive: (message: OtherSpeechMessage) => void, private readonly locks: PageLocks | null = browserLocks()) {
    try { void this.locks?.request(lockName(page), () => new Promise(() => { /* held for the page's life */ })).catch(() => {}); } catch { /* no locks: nothing is watched, as before */ }
  }

  /** Every message of the channel, before the window acts on it. */
  heard(data: unknown): void {
    if (typeof data === 'boolean') this.on.speaking = data;
    else if (data && typeof data === 'object') {
      if ('fillerMouth' in data) this.on.filler = data.fillerMouth !== null && data.fillerMouth !== undefined;
      if ('prepare' in data && typeof data.prepare === 'boolean') this.on.preparing = data.prepare;
    }
    if (!this.waiting && (this.on.speaking || this.on.filler || this.on.preparing)) this.watch();
  }

  private watch(): void {
    if (!this.locks) return;
    this.waiting = true;
    const gone = () => { this.waiting = false; this.end(); };
    try { void this.locks.request(lockName(this.page === 'pet' ? 'controls' : 'pet'), gone).catch(() => { this.waiting = false; }); } // no-pet-ok: the existing window kind values
    catch { this.waiting = false; }
  }

  private end(): void {
    const { speaking, filler, preparing } = this.on;
    this.on.speaking = this.on.filler = this.on.preparing = false;
    if (filler) this.receive({ fillerMouth: null });
    if (preparing) this.receive({ prepare: false });
    if (speaking) this.receive(false);
  }
}
