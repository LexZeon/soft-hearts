// What is on has moved on: another film or video from the same player is not the one before, and a film the player said was paused
// may be running again (docs/claude/2026-12-26-read2-watching.md). The title is the system's now-playing report (memory only,
// compared and never kept beyond the last one). Songs change on their own, so the caller looks for a new title only while voices
// are heard. Pure: no timers, no I/O.

/** The part of a now-playing report that says which thing this is. */
export interface NowItem { title: string; app: string; status: 'playing' | 'paused' }

/** Her own voice is reported too, under the app's title; a tab's unread counter is not a new title. */
const OWN_TITLE = /^soft hearts(?: next)?$/iu;
const COUNTER = /^\s*[(（【[]\d+\+?[)）】\]]\s*/u;
const named = (item: NowItem) => item.title.replace(COUNTER, '').trim();

export class TitleFollow {
  private last: { title: string; app: string; viewing: string | null } | null = null;
  /** What the player said about it last: paused, or playing again after that. */
  private halt: 'paused' | 'again' | null = null;

  clear(): void { this.last = null; this.halt = null; }

  private same(item: NowItem | null): item is NowItem { return !!item && !!this.last && item.app === this.last.app && named(item) === this.last.title; }

  /** True once when the player, having said this one was paused, says it plays again (whatever the sound is judged to be by then). */
  playsAgain(item: NowItem | null): boolean {
    if (!this.same(item)) return false;
    if (item.status === 'paused') { this.halt = 'paused'; return false; }
    if (this.halt !== 'paused') return false;
    this.halt = 'again';
    return true;
  }
  /** It was paused, and by the player's report it is not now: nothing may say it stopped. */
  playsOn(item: NowItem | null): boolean { return this.halt === 'again' && this.same(item) && item.status === 'playing'; }

  /**
   * The same player now plays something under another title: 'viewing' when the one before was on during this very viewing (which
   * ends here), 'since' when it belonged to an earlier one. null otherwise; another player is only remembered: a song or a call
   * beside the film is no new film.
   */
  moved(item: NowItem | null, viewing: string | null): 'viewing' | 'since' | null {
    if (!item || item.status !== 'playing') return null;
    const title = named(item);
    if (!title || OWN_TITLE.test(title)) return null;
    const was = this.last;
    this.last = { title, app: item.app, viewing };
    if (was && was.app === item.app && was.title === title) return null;
    this.halt = null;
    return was && was.app === item.app ? (was.viewing === viewing ? 'viewing' : 'since') : null;
  }
}
