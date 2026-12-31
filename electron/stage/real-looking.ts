/**
 * "看"是真的看 (I-107): where the things she may look at are, for her own window and her full-screen page. Only places this app has anyway:
 *  - the cursor, while 「看鼠标」 is on (the same reading she follows it by, not cut off at her window's edge);
 *  - this app's own windows that you use (the settings window, the box you type to her in…): a new one for a few seconds, then the one you
 *    are working in; never her own windows, never another program's;
 *  - the place you named in a line to her ("看右上角"): the place only, a few seconds, in memory; the line is not kept.
 *  - another program's window, only while 「知道你别的程序的窗口在哪」 is on (electron/senses/window-places/): the one a line of
 *    yours or hers means, for a few seconds, and the one you just went over to. Which one is meant is kept, never the line.
 * Nothing is stored,
 * logged or sent anywhere but to her window. No Electron in it: the wiring gives the ports (electron/wiring/real-looking-wiring.ts).
 */
import { MOST_SIGHTS, REAL_LOOKING, THEIRS, WindowSwitch, fillsScreen, lookedAtSpot, meantWindow, placeSaid, realLookingOn, seenSpot, toUnits, windowSaid, type ScreenPlace, type Sight, type SightsReading } from '../../shared/stage';
import type { WindowPlacesReading } from '../../shared/senses';

interface Rect { x: number; y: number; width: number; height: number }
export interface OwnWindow { readonly id: number; readonly bounds: Rect; readonly focused: boolean }
export interface SightPorts {
  now(): number;
  /** 「看鼠标」 is on. */ followsMouse(): boolean;
  cursor(): { x: number; y: number };
  /** This app's windows the owner can use, on screen now; hers left out. */ ownWindows(): readonly OwnWindow[];
  /** The bounds of the screen a window is on. */ display(of: Rect): Rect;
  /** Where other programs' windows are; null: the switch is off, or not known now. Absent: never. */ otherWindows?(): WindowPlacesReading | null;
  /** Every screen's bounds (asked only with a reading). */ screens?(): readonly Rect[];
}
/** The window you work in is news again only this long after it opened (s): she has just looked at it. */
const SETTLED_S = 20;
/** Not asked for this long (s): what was opened meanwhile is no news. */
const ASLEEP_S = 3;

/** What the wiring reads of one of this app's windows. */
export interface AppWindow { readonly id: number; readonly focusable: boolean; readonly visible: boolean; readonly minimized: boolean; readonly focused: boolean; bounds(): Rect }
/** The ones the owner uses: they take the keyboard (her bubble, her emoji, the Unbound window and its cards never do), are on screen, and are not her own. */
export const usableWindows = (all: readonly AppWindow[], her: number | null): OwnWindow[] =>
  all.filter(w => w.id !== her && w.focusable && w.visible && !w.minimized).map(w => ({ id: w.id, bounds: w.bounds(), focused: w.focused }));

export class SightHost {
  private said: { place: ScreenPlace | 'cursor'; at: number; id: string } | null = null;
  private readonly opened = new Map<number, number>();
  /** The window a line meant: its number for this run, and when. */
  private meant: { id: number; at: number; n: number } | null = null;
  private readonly went = new WindowSwitch();
  private switched: { id: number; at: number; n: number } | null = null;
  private n = 0; private askedAt = -Infinity;
  /** Which start of the helper the kept numbers are from. */
  private run: number | undefined;
  constructor(private readonly ports: SightPorts, private readonly on: () => boolean = realLookingOn) {}

  /** A line of yours to her: a place named in it, or nothing. */
  heard(text: unknown): void { if (!this.on()) return; if (this.means(text, 'user')) return;
    const place = placeSaid(text); if (!place) return;
    // You meant a window and it is not clear which: she looks to that side, as quietly (THEIRS) as at the window, or her mood's record would tell whether there was one.
    const quiet = windowSaid(text) !== null && !!this.ports.otherWindows?.();
    this.said = { place, at: this.ports.now(), id: `${quiet ? THEIRS : 'said:'}${++this.n}` }; this.meant = null;
  }
  /** A line of hers, once it is whole: a window she speaks of. */
  spoke(text: unknown): void { if (this.on()) this.means(text, 'her'); }
  forget(): void { this.said = null; this.dropWindows(); }
  private dropWindows(): void { this.meant = this.switched = null; this.went.reset(); }
  /** Where they are now. From a helper started anew, however soon: its numbers are other windows, so what was kept of the old ones goes. */
  private windows(): WindowPlacesReading | null {
    const windows = this.ports.otherWindows?.() ?? null;
    if (windows && windows.run !== this.run) { this.dropWindows(); this.run = windows.run; }
    return windows;
  }
  private means(text: unknown, by: 'user' | 'her'): boolean {
    const windows = this.windows(), which = windows && windowSaid(text, by);
    const id = windows && which ? meantWindow(which, windows, this.ports.screens?.() ?? [], this.went.was) : null;
    if (id === null) return false;
    this.meant = { id, at: this.ports.now(), n: ++this.n }; this.said = null;
    return true;
  }

  /** A window asks: only her own is answered (`sender` and `page`: the asking page and her window's). */
  answer(sender: number, her: { page: number; bounds(): Rect } | null): SightsReading | null { return her && sender === her.page ? this.read(her.bounds()) : null; }

  read(window: Rect | null): SightsReading | null {
    if (!window || !this.on()) return null;
    const p = this.ports, now = p.now(), sights: Sight[] = [], follows = p.followsMouse(), k = REAL_LOOKING;
    const add = (id: string, kind: Sight['kind'], at: { x: number; y: number }) => { const u = toUnits(at, window); if (u && sights.length < MOST_SIGHTS) sights.push({ id, kind, ...u }); };
    if (this.said && now - this.said.at > k.said.keepS * 1000) this.said = null;
    if (this.said) {
      const { place, id } = this.said, screen = p.display(window);
      if (place !== 'cursor') add(id, 'said', { x: screen.x + screen.width * place.across, y: screen.y + screen.height * place.down });
      else if (follows) add(id, 'said', p.cursor());
    }
    const slept = now - this.askedAt > ASLEEP_S * 1000, here = p.ownWindows();
    this.others(now, slept, add);
    this.askedAt = now;
    for (const w of here) {
      if (!this.opened.has(w.id)) this.opened.set(w.id, slept ? -Infinity : now);
      const age = (now - this.opened.get(w.id)!) / 1000;
      if (age <= k.opened.secondS) add(`opened:${w.id}`, 'opened', lookedAtSpot(w.bounds));
      else if (w.focused && age > SETTLED_S) add(`window:${w.id}`, 'window', lookedAtSpot(w.bounds));
    }
    for (const id of this.opened.keys()) if (!here.some(w => w.id === id)) this.opened.delete(id);
    return { pointer: follows ? toUnits(p.cursor(), window) : null, sights };
  }

  /** Another program's windows: where the meant one is now, and the one you went over to. Nothing known: nothing kept either. */
  private others(now: number, slept: boolean, add: (id: string, kind: Sight['kind'], at: { x: number; y: number }) => void): void {
    const windows = this.windows(), k = REAL_LOOKING;
    if (!windows) { this.dropWindows(); return; }
    // Not asked for a while (her page was hidden, the screen locked): where you went meanwhile is no news, and what a line meant is over.
    if (slept) { this.went.reset(); this.switched = null; if (this.meant && now - this.meant.at > ASLEEP_S * 1000) this.meant = null; }
    const screens = this.ports.screens?.() ?? [], to = this.went.frame(now / 1000, windows, k.switched.settleS);
    if (to !== null) this.switched = { id: to, at: now, n: ++this.n };
    if (this.meant) { const spot = now - this.meant.at <= k.said.keepS * 1000 ? seenSpot(this.meant.id, windows, screens) : null; if (spot) add(`${THEIRS}${this.meant.n}`, 'said', spot); else this.meant = null; }
    if (this.switched) {
      const it = windows.windows.find(w => w.id === this.switched!.id), spot = it && now - this.switched.at <= k.opened.secondS * 1000 && !fillsScreen(it.rect, screens) ? seenSpot(it.id, windows, screens) : null;
      if (spot) add(`switched:${this.switched.n}`, 'switched', spot); else this.switched = null;
    }
  }
}
