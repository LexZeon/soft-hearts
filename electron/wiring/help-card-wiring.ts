// The help card where the user can see it (I-117, docs/claude/2026-12-26-read-1-safety.md): which windows are on the screen, and the card's own
// window over everything while she is out in full screen or neither ordinary window is up (electron/unbound/help-card-window.ts). Wired by
// electron/wiring/safety-wiring.ts; nothing is made before a card needs it. No module-level side effects.
import { screen, type BrowserWindow } from 'electron';
import type { SafetyCardView } from '../../shared/safety';
import { cardCanBeSeen, helpWindowWanted, type CardPlace } from '../safety/card-on-screen';
import { HelpCardSurface } from '../unbound/help-card-surface';
import { HelpCardWindow } from '../unbound/help-card-window';
import type { UnboundPageSource } from '../unbound/window';
import { screenRoom } from '../unbound/card-room';
import { drawnPart, ROOM_MARGIN } from '../../shared/unbound/card-room';
import type { Rect } from '../../shared/unbound/world';
import { onUnboundModeChanged, unbound, unboundStage } from './unbound-wiring';

export interface HelpCardWiring {
  needs: { readonly controls: BrowserWindow | null; readonly pet: BrowserWindow | null; readonly page: UnboundPageSource }; // no-pet-ok: the companion window's name in the wiring
  answer(value: unknown): unknown;
  drawn(windowId: number, id: string): void;
  view(): SafetyCardView;
}

export function wireHelpCardWindow(wiring: HelpCardWiring): { show(view: SafetyCardView): void; onScreen(windowId: number): boolean } {
  let made: { surface: HelpCardSurface; window: HelpCardWindow } | null = null;
  const out = () => !!unbound && unbound.state !== 'normal';
  const place = (win: BrowserWindow | null, help = false): CardPlace | null => !win || win.isDestroyed() ? null
    : { kind: help ? 'help' : win.isAlwaysOnTop() ? 'main' : 'coverable', visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() };
  const main = () => [wiring.needs.controls, wiring.needs.pet]; // no-pet-ok: as above
  const make = () => {
    const window: HelpCardWindow = new HelpCardWindow({ page: () => wiring.needs.page, answer: wiring.answer,
      drawn: (windowId, id, height) => { if (surface.drawn(id, height)) wiring.drawn(windowId, id); } });
    const surface: HelpCardSurface = new HelpCardSurface({ view: window, area: () => (out() ? unbound?.windowRect() : null) ?? screen.getPrimaryDisplay().workArea,
      askHead: async () => out() ? await unbound?.askHead() ?? null : null, tellCard: stands });
    return { surface, window };
  };
  // T-1991: the help card stands where it is; the other cards and everybody on stage are told so (card: relative to the area it stands on).
  const stands = (card: Rect | null) => {
    const area = card && ((out() ? unbound?.windowRect() : null) ?? screen.getPrimaryDisplay().workArea);
    const there = card && area ? { ...card, x: card.x + area.x, y: card.y + area.y } : null;
    unboundStage()?.helpCard(there);
    screenRoom.stands('help', there && drawnPart(there, ROOM_MARGIN.help));
  };
  function show(view: SafetyCardView): void {
    const wanted = helpWindowWanted(view.open, out(), main().map(win => place(win)).filter((item): item is CardPlace => item !== null));
    if (!wanted && !made) return;
    void (made ??= make()).surface.set(view, wanted).catch(error => console.error('Help card window', error));
  }
  const tell = (view: SafetyCardView) => { try { show(view); } catch (error) { console.error('Help card window', error); } };
  onUnboundModeChanged(() => { if (wiring.view().open || made) tell(wiring.view()); }); // she goes out while the card is up, or comes back
  return {
    show: tell,
    onScreen: windowId => {
      const help = made?.window.window ?? null;
      if (help && help.webContents.id === windowId) return cardCanBeSeen(place(help, true), out());
      const win = main().find(item => item && !item.isDestroyed() && item.webContents.id === windowId) ?? null;
      return cardCanBeSeen(place(win), out());
    },
  };
}
