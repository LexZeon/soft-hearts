/**
 * I-190: the full-screen input box's senses panel. Full-screen Unbound has no toolbar,
 * so the small button beside the line (or a right click on her) opens this: each sense she has (microphone, camera, screen, the computer's
 * sound), whether it is on, and its source list, drawn by the same builder as the companion toolbar (src/foundation/source-menu.ts) from the
 * same choices (shared/senses/source-choices.ts). Each row also has its own switch since 2026-12-21, and the panel a × of its own. The rows show what the host reads
 * (electron/unbound/sense-switches.ts), never what a click hoped for. A source pick still never turns a sense on or off.
 * DOM ports keep it testable: the page passes its elements and its preload API.
 */
import { renderSourceList, focusChecked } from '../foundation/source-menu';
import { uiText } from '../foundation/ui-language';
import { createSourceChoices, type ScreenSourceApi, type SourceChoices, type SourceKind } from '../../shared/senses';
import { parseSenseSwitches, watchFollows, watchingAlong, watchLine, watchLost, type PanelWatchLook, type SenseRow, type SenseSwitchLook } from '../../shared/unbound/sense-switches';
import { senseRow } from './sense-rows';
import type { DefaultPlaceLook, PlaceKeepRefusal } from '../../shared/unbound/life/place-record';
import type { CompanyLook } from '../../shared/unbound/company/presence';
import { companyRows } from './company/panel-row'; // I-209 step 1: 谁在场
import { cameraRows } from './camera-view/panel-row';

export interface SensesPanelApi extends ScreenSourceApi {
  /** Each sense's switch as the host reads it, and one click on one of them (the answer is all of them, read again). */
  senseSwitches(): Promise<SenseSwitchLook[] | null>;
  setSense(row: SenseRow, on: boolean): Promise<SenseSwitchLook[] | null>;
  panel(open: boolean): Promise<void>;
  /** 「和她一起看」 as the eye button shows it, and its one click (electron/unbound/input-watch.ts). */
  watchTogether?(): Promise<PanelWatchLook | null>;
  toggleWatchTogether?(): Promise<PanelWatchLook | null>;
  /** 「设为默认位置」 (2026-11-23): the user's default place for her, and its two clicks (keep where she stands now / clear). */
  defaultPlace?(): Promise<DefaultPlaceLook | null>;
  setDefaultPlace?(on: boolean): Promise<DefaultPlaceLook | null>;
  /** I-209 step 1: who is on stage, and one character brought out or sent back (src/unbound/company/panel-row.ts). */
  company?(): Promise<CompanyLook | null>;
  setCompany?(id: string, on: boolean): Promise<CompanyLook | null>;
  /** I-271: 「镜头」; no word asks whether it is there. */
  camera?(what?: string): Promise<boolean>;
  /** She goes back to the small window (the control window's button's own way). */
  back?(): Promise<void>;
}
/** The four rows, in the light's order; each has its source list. */
export const PANEL_ROWS: ReadonlyArray<readonly [SenseRow, SourceKind]> = [['microphone', 'microphone'], ['camera', 'camera'], ['screen', 'screen'], ['audio', 'systemAudio']];
export const PANEL_TEXT = Object.freeze({
  button: '感知和来源', title: '她的感知', on: '开着', off: '关着', close: '关上面板（Esc）', back: '回到小窗',
  outside: '你关掉的不会自己再打开，下次出来也先不开，直到你再打开。',
  watch: '和她一起看', turnOn: '打开', turnOff: '关掉',
  watchAgain: '重新接上',
  watchOutside: '这里关掉只停台词；不想让她看屏幕，关上面的「屏幕」。',
  watchBrought: '屏幕是跟着它打开的，关掉它，屏幕也一起关。',
  watchFollowing: '跟着上面开着', watchFollowStop: '想停，关掉上面的「屏幕」或「电脑的声音」。',
  watchSlow: '还没有回应，等一下再看。',
  place: '她出来的位置', placeSet: '已设', placeNone: '没设', placeButton: '设为默认位置', placeClear: '清除',
  placeNote: '把她拉到想要的位置再点；每次进全屏，她都从这里出来。',
  // the click always answers, in one plain line.
  placeKept: '已记下她现在站的位置。',
  placeSlow: '没有收到回应，请再点一次。',
  placeWhy: Object.freeze({
    'not-out': '她现在不在全屏里，没法记。',
    'no-height': '她的身高还没量出来，等一下再点。',
    'out-of-reach': '她离得比"只有脸"还近（或太远），这里记不了；把她往后放一点再点。',
    moving: '她正在走，等她站定再点。',
    'not-saved': '记不进文件，重启后会丢；请再点一次，还不行请反馈。',
  } as Readonly<Record<PlaceKeepRefusal, string>>),
  placeNotKept: '没记下来。',
});
const POLL_MS = 1500;
/** A call of the panel to the host that has not answered by now is given up on (the button works again; a late answer is ignored). */
export const PANEL_CALL_LIMIT_MS = 4000;
function limited<T>(call: Promise<T>, ms: number = PANEL_CALL_LIMIT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no answer')), ms);
    call.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

export class SensesPanel {
  private open = false;
  private expanded: SourceKind | null = null;
  private senses: SenseSwitchLook[] | null = null;
  /** The row being switched (the click's direction), and the rows whose click got no answer in time. */
  private readonly switching = new Map<SenseRow, { on: boolean }>();
  private readonly slow = new Set<SenseRow>();
  /** Counts the row clicks: a reading asked for before a click never paints over its answer. */
  private clicks = 0;
  /** After the × (or Esc in the page): where the keyboard goes. */
  onClosed: (() => void) | null = null;
  private watch: PanelWatchLook | null = null;
  /** The last click on 「和她一起看」 got no answer (said under it until the next reading). */
  private watchSlow = false;
  private place: DefaultPlaceLook | null = null;
  private company: CompanyLook | null = null;
  /** I-271: the camera can be set here (asked once per opening). */
  private camera = false;
  /** One in-flight flag for each kind of call, so one that never answers freezes only itself (and is given up on after PANEL_CALL_LIMIT_MS). */
  private readonly busy = { place: false, company: false, watch: false };
  /** The line under the place row after a click: kept, or why not (cleared when the panel closes). */
  private placeLine: { text: string; kept: boolean } | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private readonly choices: SourceChoices;
  private readonly stop: () => void;

  constructor(private readonly doc: Document, private readonly root: HTMLElement, private readonly button: HTMLElement, private readonly api: SensesPanelApi, choices?: SourceChoices) {
    this.choices = choices ?? createSourceChoices(api);
    this.stop = this.choices.onChange(() => { void this.drawList(); });
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', root.id);
    root.hidden = true;
    button.addEventListener('click', () => { void this.toggle(); });
  }

  get isOpen(): boolean { return this.open; }

  async toggle(): Promise<void> { if (this.open) await this.close(); else await this.show(); }

  /** Opens the panel (the box grows first, so the panel is never drawn cut off). */
  async show(): Promise<void> {
    if (this.open) return;
    this.open = true;
    this.button.setAttribute('aria-expanded', 'true');
    try { await this.api.panel(true); } catch { /* the box stays its size; the panel scrolls */ }
    if (!this.open) return; // closed while it was opening: nothing more of it (the same after every wait)
    this.root.hidden = false;
    this.camera = await (this.api.camera?.().catch(() => false) ?? false);
    if (!this.open) return;
    await this.refresh();
    if (!this.open) return;
    this.poll ??= setInterval(() => { void this.refresh(); }, POLL_MS);
    // On the ×, never on a switch: a key pressed just after opening (Space, Enter) must not turn a sense on or off.
    (this.root.querySelector('.senses-close') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** Closes the panel only; every sense and every source stays as it is. */
  async close(): Promise<void> {
    if (!this.open) return;
    this.open = false; this.expanded = null; this.placeLine = null; this.slow.clear();
    if (this.poll) { clearInterval(this.poll); this.poll = null; }
    this.root.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    try { await this.api.panel(false); } catch { /* the box shrinks with its next open */ }
  }

  dispose(): void { this.open = false; if (this.poll) clearInterval(this.poll); this.stop(); this.choices.dispose(); }

  /** Re-reads which senses are on (they can change while the panel is open) and redraws when something differs. */
  async refresh(): Promise<void> {
    const clicks = this.clicks;
    let next: SenseSwitchLook[] | null = null, watch: PanelWatchLook | null = null, place: DefaultPlaceLook | null = null;
    try { next = parseSenseSwitches(await this.api.senseSwitches()); } catch { next = null; }
    try { watch = (await this.api.watchTogether?.()) ?? null; } catch { watch = null; }
    try { place = (await this.api.defaultPlace?.()) ?? null; } catch { place = null; }
    let company: CompanyLook | null = null;
    try { company = (await this.api.company?.()) ?? null; } catch { company = null; }
    if (!this.open) return;
    if (clicks !== this.clicks) next = this.senses; // a click came in between: its own answer stands
    else if (next && this.slow.size && !this.switching.size) { this.slow.clear(); this.senses = null; } // it answers again
    if (this.watchSlow && !this.busy.watch) { this.watchSlow = false; this.watch = null; } // said long enough: it answers again
    if (this.root.children.length && JSON.stringify([next, watch, place, company]) === JSON.stringify([this.senses, this.watch, this.place, this.company])) return;
    this.senses = next; this.watch = watch; this.place = place; this.company = company;
    this.draw();
  }

  private draw(): void {
    const doc = this.doc, make = (tag: string, className: string, text = '') => { const node = doc.createElement(tag); node.className = className; if (text) node.textContent = text; return node; };
    const held = this.heldKey(), scrolled = this.root.scrollTop;
    const title = make('div', 'senses-head');
    const shut = make('button', 'senses-close', '×') as HTMLButtonElement;
    shut.type = 'button'; shut.dataset.key = 'close'; shut.title = uiText(PANEL_TEXT.close); shut.setAttribute('aria-label', shut.title);
    shut.addEventListener('click', () => { void this.close().then(() => this.onClosed?.()); });
    const ends = make('div', 'senses-ends');
    if (this.api.back) {
      const home = make('button', 'senses-pick senses-back', uiText(PANEL_TEXT.back)) as HTMLButtonElement;
      home.type = 'button'; home.dataset.key = 'back';
      home.addEventListener('click', () => { home.disabled = true; void this.api.back?.().catch(() => { home.disabled = false; }); });
      ends.append(home);
    }
    ends.append(shut);
    title.append(make('div', 'senses-title', uiText(PANEL_TEXT.title)), ends);
    const rows = make('div', 'senses-rows');
    for (const [sense, kind] of PANEL_ROWS) {
      const { row, line } = senseRow(make, sense, this.senses?.find(look => look.row === sense) ?? null, this.switching.get(sense) ?? null, this.slow.has(sense), this.expanded === kind, {
        toggle: on => { void this.switchSense(sense, on); },
        sources: () => { this.expanded = this.expanded === kind ? null : kind; this.draw(); void this.drawList(true); },
      });
      (row.querySelector('.senses-pick') as HTMLElement).dataset.kind = kind;
      const list = make('div', 'senses-list');
      list.dataset.kind = kind;
      list.hidden = this.expanded !== kind;
      rows.append(row, ...(line ? [line] : []), list);
    }
    this.root.replaceChildren(title, rows, make('p', 'senses-note', uiText(PANEL_TEXT.outside)), ...this.watchRow(make), ...(this.camera ? cameraRows(make, what => { void this.api.camera?.(what).catch(() => {}); }) : []), ...this.placeRow(make),
      ...(this.api.setCompany ? companyRows(make, this.company, (id, on) => { void this.setCompany(id, on); }) : []));
    this.root.scrollTop = scrolled;
    this.hold(held);
    void this.drawList(false, held);
  }

  /** The control the keyboard is on, by name: a redraw (a click's answer, the reading every moment) puts it back on the same one. */
  private heldKey(): string | null {
    const at = this.doc.activeElement as HTMLElement | null;
    if (!at || !this.root.contains(at)) return null;
    return at.dataset.key ?? (at.dataset.action ? `action:${at.dataset.action}` : at.dataset.sourceId !== undefined ? `source:${at.dataset.sourceId}` : null);
  }
  private hold(key: string | null): void {
    if (!key) return;
    const all = [...this.root.querySelectorAll<HTMLElement>('button')];
    all.find(node => node.dataset.key === key || `action:${node.dataset.action}` === key || `source:${node.dataset.sourceId}` === key)?.focus({ preventScroll: true });
  }

  /** One click on a sense's switch. The row says it is on its way, then shows what the host read; a call that never answers is given up on and said. */
  private async switchSense(row: SenseRow, on: boolean): Promise<void> {
    if (this.switching.has(row)) return;
    this.switching.set(row, { on }); this.slow.delete(row); this.clicks++;
    this.draw();
    try {
      const looks = parseSenseSwitches(await limited(this.api.setSense(row, on)));
      this.clicks++;
      if (looks) this.senses = looks; else this.slow.add(row);
    } catch { this.slow.add(row); }
    finally { this.switching.delete(row); }
    if (this.open) { this.draw(); void this.refresh(); }
  }

  /**
   * 「设为默认位置」: the button keeps where she stands now as the place she comes out at every time, and a
   * second one clears it. Her own walking never changes it. Nothing when the host cannot say.
   */
  private placeRow(make: (tag: string, className: string, text?: string) => HTMLElement): HTMLElement[] {
    const look = this.place;
    if (!look || !this.api.setDefaultPlace) return [];
    const row = make('div', 'senses-row senses-watch');
    row.dataset.sense = 'place';
    row.dataset.set = String(look.set);
    const button = (action: 'set' | 'clear', text: string, enabled: boolean) => {
      const node = make('button', 'senses-pick', uiText(text)) as HTMLButtonElement;
      node.type = 'button'; node.dataset.action = action; node.disabled = !enabled;
      node.addEventListener('click', () => { void this.setPlace(action === 'set'); });
      return node;
    };
    row.append(make('span', 'senses-name', uiText(PANEL_TEXT.place)), make('span', `senses-state ${look.set ? 'on' : 'off'}`, uiText(look.set ? PANEL_TEXT.placeSet : PANEL_TEXT.placeNone)),
      button('set', PANEL_TEXT.placeButton, look.here));
    const note = make('p', 'senses-reason', uiText(PANEL_TEXT.placeNote));
    const said = this.placeLine ? make('p', `senses-reason place-line${this.placeLine.kept ? '' : ' not-heard'}`, uiText(this.placeLine.text)) : null;
    if (said) { said.dataset.place = this.placeLine!.kept ? 'kept' : 'refused'; said.setAttribute('role', 'status'); }
    return [row, ...(look.set ? [button('clear', PANEL_TEXT.placeClear, true)] : []), ...(said ? [said] : []), note];
  }

  private async setCompany(id: string, on: boolean): Promise<void> {
    if (this.busy.company || !this.api.setCompany) return;
    this.busy.company = true;
    try { this.company = (await limited(this.api.setCompany(id, on))) ?? this.company; } catch { /* the rows stay as they were; the next refresh reads them again */ }
    finally { this.busy.company = false; }
    if (this.open) this.draw();
  }

  /** The click always answers: 已设 at once when it kept her, else one plain line why (the host's `refused`), and a call that never answers is given up on. */
  private async setPlace(on: boolean): Promise<void> {
    if (this.busy.place || !this.api.setDefaultPlace) return;
    this.busy.place = true;
    this.placeLine = null;
    try {
      const look = await limited(this.api.setDefaultPlace(on));
      if (look) {
        this.place = look;
        if (on) this.placeLine = look.refused ? { text: PANEL_TEXT.placeWhy[look.refused] ?? PANEL_TEXT.placeNotKept, kept: false } : { text: PANEL_TEXT.placeKept, kept: true };
      } else if (on) this.placeLine = { text: PANEL_TEXT.placeSlow, kept: false };
    } catch { if (on) this.placeLine = { text: PANEL_TEXT.placeSlow, kept: false }; } // nothing changed as far as the panel knows; the next refresh reads it again
    finally { this.busy.place = false; }
    if (this.open) { this.draw(); (this.root.querySelector(`[data-action="${on ? 'set' : 'clear'}"]`) as HTMLElement | null)?.focus({ preventScroll: true }); }
  }

  /**
   * 「和她一起看」: the eye button's look — pressed or not, the warm mark while she sees the screen
   * but the dialogue does not reach her — with a line that fits this button (shared/unbound/sense-switches.ts watchLine: why the words cannot
   * come, or what the click does), and its one click. Nothing when the host cannot say.
   */
  private watchRow(make: (tag: string, className: string, text?: string) => HTMLElement): HTMLElement[] {
    const look = this.watch;
    if (!look || !this.api.toggleWatchTogether) return [];
    const row = make('div', 'senses-row senses-watch');
    row.dataset.sense = 'watch';
    row.dataset.notHeard = String(look.notHeard);
    const follows = watchFollows(look), along = watchingAlong(look);
    const state = make('span', `senses-state ${along || look.on ? 'on' : 'off'}`, uiText(along ? PANEL_TEXT.watchFollowing : look.on ? PANEL_TEXT.on : PANEL_TEXT.off));
    // The words are on but do not come through: the one click takes them off and on again itself (electron/unbound/input-watch.ts).
    const lost = watchLost(look), screenOff = this.senses?.some(one => one.row === 'screen' && one.byYou) === true;
    const action = lost ? PANEL_TEXT.watchAgain : look.on ? PANEL_TEXT.turnOff : PANEL_TEXT.turnOn;
    const toggle = make('button', 'senses-pick', uiText(action)) as HTMLButtonElement;
    toggle.type = 'button';
    toggle.dataset.action = 'watch';
    toggle.setAttribute('aria-pressed', String(look.on));
    toggle.setAttribute('aria-label', `${uiText(PANEL_TEXT.watch)} · ${uiText(action)}`);
    toggle.addEventListener('click', () => { void this.toggleWatch(); });
    const name = make('span', 'senses-name', uiText(PANEL_TEXT.watch));
    if (look.notHeard) { const mark = make('span', 'senses-mark'); mark.setAttribute('aria-hidden', 'true'); name.append(mark); }
    row.append(name, state, ...(follows ? [] : [toggle]));
    const reason = make('p', `senses-reason${look.notHeard ? ' not-heard' : ''}`, uiText(this.watchSlow ? PANEL_TEXT.watchSlow : watchLine(look, screenOff)));
    reason.setAttribute('role', 'status');
    // What a second line says about stopping: nothing more when the line above already says it.
    const stop = along ? (look.hearing === 'hearing' ? null : PANEL_TEXT.watchFollowStop) : look.on && !lost ? (look.broughtScreen ? PANEL_TEXT.watchBrought : PANEL_TEXT.watchOutside) : null;
    return [row, reason, ...(stop ? [make('p', 'senses-reason', uiText(stop))] : [])];
  }

  private async toggleWatch(): Promise<void> {
    if (this.busy.watch || !this.api.toggleWatchTogether) return;
    this.busy.watch = true;
    try { const look = await limited(this.api.toggleWatchTogether()); if (look) this.watch = look; this.watchSlow = !look; }
    catch { this.watchSlow = true; } // the row stays as it was and says so; the next reading clears it
    finally { this.busy.watch = false; }
    if (!this.open) return;
    this.draw(); (this.root.querySelector('[data-action="watch"]') as HTMLElement | null)?.focus({ preventScroll: true });
    if (!this.watchSlow) void this.refresh(); // the screen and the sound have rows of their own
  }

  /** Fills the expanded sense's list (from the same choices as the companion toolbar). */
  private async drawList(focus = false, held: string | null = null): Promise<void> {
    const kind = this.expanded;
    if (!this.open || !kind) return;
    const host = this.root.querySelector<HTMLElement>(`.senses-list[data-kind="${kind}"]`);
    if (!host) return;
    let model;
    try { model = await this.choices.menu(kind); } catch { return; }
    if (this.expanded !== kind || !this.open) return;
    host.replaceChildren(renderSourceList(this.doc, model, id => { void this.choices.choose(kind, id).catch(() => {}); }));
    if (focus) focusChecked(host); else if (held?.startsWith('source:')) this.hold(held);
  }
}
