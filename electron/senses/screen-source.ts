/**
 * I-190: which screen or window "屏幕共享" reads (docs/claude/2026-11-22-i190-source-pickers.md). Before, every read of the shared screen
 * (the rough look, the clear look, small frames, closer looks, watch-together frames: electron/senses/screen-capture.ts) took the screen
 * her companion window is on; that stays the default ("跟着系统默认"). The user may pick another screen or one program's window from the
 * toolbar's ▾ or the Unbound input box's senses panel; the pick is an opaque desktopCapturer id ("screen:N:M" / "window:N:M").
 *
 * - Choosing never turns screen sharing on or off: this holds no switch and touches no media state (tests/i190-source-pickers.test.ts).
 * - Only an id listed in the last menu (two minutes) is accepted: a window cannot name a source it was not shown.
 * - Memory only: the choice is gone at the next start (window ids do not survive one anyway). Our own windows are never offered.
 * - A chosen window that gives no picture (minimized) gives nothing.
 *   I-252: when it can no longer be found while screen sharing is on, the sharing is turned off too (electron/senses/watch-continuity/source-gone.ts). A chosen window that can no longer be found (closed, or not listed
 *   by the system) gives nothing either, until the user picks again, and the menus say so once (2026-11-26 sweep, docs/claude/
 *   2026-11-26-sweep-safety-privacy.md: it used to fall back to the whole screen, even when the window only ranked past the menu's 40
 *   entries). Never the whole screen instead: the user narrowed what she sees. A chosen screen that was unplugged: back to the default.
 * - A read during which the choice changed gives nothing (that frame is skipped), never the screen she is on.
 */
import type { DesktopCapturerSource, SourcesOptions } from 'electron';
import { SOURCE_TEXT, parseScreenSourceId, screenSourceKind, type ScreenSourceEntry, type ScreenSourceMenuView, type ScreenSourceView } from '../../shared/senses';

export interface ScreenSourcePorts {
  capturer: { getSources(options: SourcesOptions): Promise<DesktopCapturerSource[]> };
  /** desktopCapturer ids of this app's own windows (BrowserWindow.getMediaSourceId), never offered. */
  ownWindows(): string[];
  /** The choice changed (by a pick or because the chosen source went away): the windows show it. */
  changed(view: ScreenSourceView): void;
  /** 2026-11-24 (续): the chosen window or screen went away and the read fell back to the default (一起看's facts, electron/senses/watch-continuity/). Told once per loss of a choice. */
  gone?(window: boolean): boolean | void;
  now?(): number;
}
/** How long a listed menu stays good for a pick. */
export const SCREEN_MENU_TTL_MS = 120_000;
const MAX_ENTRIES = 40;

export class ScreenSourceChoice {
  private choice: string | null = null;
  private note: string | undefined;
  /** The chosen window could not be found: reads give nothing until the user picks again (never resumes by itself: ids can be reused). */
  private lost = false;
  private listed: { at: number; ids: Set<string> } = { at: -Infinity, ids: new Set() };
  constructor(private readonly ports: ScreenSourcePorts) {}

  private now(): number { return this.ports.now?.() ?? Date.now(); }

  view(): ScreenSourceView { return { choice: this.choice, ...(this.note ? { note: this.note } : {}) }; }
  /** The chosen opaque id, or null: the screen her companion window is on. */
  get current(): string | null { return this.choice; }

  /** The screens and the other programs' windows, by opaque id; no thumbnails are made. */
  async menu(): Promise<ScreenSourceMenuView> {
    const sources = await this.ports.capturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
    const own = new Set(this.safeOwn());
    const all: ScreenSourceEntry[] = [];
    for (const source of sources) {
      const id = parseScreenSourceId(source.id);
      if (!id || own.has(id)) continue;
      const kind = screenSourceKind(id);
      all.push({ id, kind, label: kind === 'window' ? String(source.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80) : '' });
    }
    // The chosen source is looked for in the whole list, and kept in the menu even when it ranks past MAX_ENTRIES (sweep lead #32).
    const chosen = this.choice && !this.lost ? all.findIndex(entry => entry.id === this.choice) : -1;
    const entries = chosen < MAX_ENTRIES ? all.slice(0, MAX_ENTRIES) : [...all.slice(0, MAX_ENTRIES - 1), all[chosen]!];
    this.listed = { at: this.now(), ids: new Set(entries.map(entry => entry.id)) };
    if (this.choice && !this.lost && chosen < 0) this.missing(this.choice);
    return { ...this.view(), entries };
  }

  /** A pick from a menu: an id listed in the last two minutes, or null for the default. Never a switch. */
  choose(value: unknown): ScreenSourceView {
    if (value === null) return this.set(null);
    const id = parseScreenSourceId(value);
    if (!id) throw new Error('来源格式不正确。');
    if (!this.listed.ids.has(id) || this.now() - this.listed.at > SCREEN_MENU_TTL_MS) throw new Error('请重新点开列表再选。');
    return this.set(id);
  }

  /**
   * The source a read of the shared screen uses now: the chosen one while it exists; the companion's screen by default or when the chosen
   * one went away (then the choice resets). Null: nothing to read (no such screen, or a chosen window that gives no picture).
   */
  async source(companionDisplayId: string, thumbnailSize: { width: number; height: number }): Promise<DesktopCapturerSource | null> {
    const chosen = this.choice;
    if (chosen && this.lost) return null;
    const read = (types: Array<'screen' | 'window'>) => this.ports.capturer.getSources({ types, thumbnailSize, fetchWindowIcons: false });
    const screens = !chosen || screenSourceKind(chosen) === 'screen' ? await read(['screen']) : null;
    if (chosen) {
      const list = screens ?? await read(['window']);
      if (this.choice !== chosen) return null; // changed while reading (lead #30): skip this frame, never the default screen
      const hit = list.find(item => item.id === chosen);
      if (hit) return hit;
      this.missing(chosen); // a window is held (choice kept, nothing read); a screen goes back to the default
    }
    const fallback = (screens ?? await read(['screen'])).find(item => item.display_id === companionDisplayId) ?? null;
    // Only the default reads the screen she is on: never for a held window (lead #33), never when a window was picked during this read.
    return this.choice === null ? fallback : null;
  }

  private set(id: string | null): ScreenSourceView {
    const changed = id !== this.choice || this.note !== undefined;
    this.choice = id; this.note = undefined; this.lost = false;
    if (changed) this.tell();
    return this.view();
  }
  /** The chosen source is not in the system's list: a window holds (reads give nothing), a screen goes back to the default. Told once. */
  private missing(id: string): void {
    if (screenSourceKind(id) === 'window') {
      this.lost = true;
      let closed = false; // I-252: told first (the facts see the share still on); true = the share was turned off because of it
      try { closed = this.ports.gone?.(true) === true; } catch { /* the notice never changes the read */ }
      this.note = closed ? SOURCE_TEXT.windowLostClosedNote : SOURCE_TEXT.windowLostNote;
      this.tell();
      return;
    }
    this.choice = null; this.note = SOURCE_TEXT.screenGoneNote;
    this.tell();
    try { this.ports.gone?.(false); } catch { /* the notice never changes the read */ }
  }
  private tell(): void { try { this.ports.changed(this.view()); } catch { /* a closing window */ } }
  private safeOwn(): string[] { try { return this.ports.ownWindows(); } catch { return []; } }
}
