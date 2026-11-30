// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// Renderer wiring, small window only: I-259 interface B 「上看下说」 (docs/claude/2026-11-28-i259-round1.md). Four development switches, one per
// step (shared/stage/window-ui-switches.ts); with all of them off nothing here does anything and the small window is what it was.
// The logic is in src/stage/window-controls/ (registry, bottom bar, senses strip, 「更多」 panel, folding); this only joins it to the page.
// Nothing here runs on import (tests/renderer-golden.test.mjs): mountPetWindow calls windowUiNow() and mountWindowControls().
import '../stage/window-controls/window-controls.css';
import '../stage/window-controls/window-panels.css';
import { uiText } from '../foundation/ui-language';
import { t } from '../../shared/foundation/ui-language';
import { VOICE_CALL_TEXT } from '../../shared/voice/voice-call';
import type { PetUI } from '../stage/PetUI';
import { mountBottomBar, type CallBarState } from '../stage/window-controls/bottom-bar';
import { SHORTER_BAR_WORDS } from '../stage/window-controls/texts';
import { FoldAll, unfoldOnClickingHer } from '../stage/window-controls/fold-all';
import { MoreMenu, escapeClosesMore } from '../stage/window-controls/more-menu';
import { escapeClosesPanel, type PanelShell } from '../stage/window-controls/panels';
import type { NarrowFold } from '../stage/window-controls/narrow-fold';
import { mountHintAbove, mountNarrowFold, mountSlimPanels } from './window-panels-wiring';
import { followSenseButtons } from '../stage/window-controls/senses-strip';
import { effectiveWindowUi, readWindowUi, windowUiStorage, type WindowUiSwitches } from '../../shared/stage';

let current: WindowUiSwitches | null = null;
let bottom: ReturnType<typeof mountBottomBar> | null = null;
let fold: FoldAll | null = null;
let more: MoreMenu | null = null;
let panels: PanelShell | null = null;
let narrow: NarrowFold | null = null;

/** What applies to this page: read once, when the page is drawn (a change applies at the next start of the app). */
export function windowUiNow(): WindowUiSwitches { return current ??= effectiveWindowUi(readWindowUi(windowUiStorage())); }

/** Called by the call button's owner whenever the call's state changes (step 1: the status goes into the talk box). */
export function callBarState(state: CallBarState): void { bottom?.call(state); }
/** Step 1: while the talk bar is the new one, 「等待麦克风就绪…」 goes into the talk box instead of a line of its own. */
export function foldCallWaiting(): boolean { return windowUiNow().bottomBar; }

/** The room (px) the talk box has for its words: its width minus its padding; unknown (a page that cannot measure) counts as plenty. */
function talkRoom(): number {
  const input = document.getElementById('chat-input');
  if (!input || !(input.clientWidth > 0) || typeof getComputedStyle !== 'function') return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(input);
  return input.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
}

export function mountWindowControls(ui: PetUI, switches: WindowUiSwitches = windowUiNow()): void {
  const body = document.body;
  if (!switches.registry) return;
  const byId = (id: string) => document.getElementById(id)!;
  if (switches.bottomBar) {
    bottom = mountBottomBar(
      { bar: document.querySelector('.pet-chat')!, input: byId('chat-input') as HTMLTextAreaElement, form: byId('chat-form') },
      () => ({ base: uiText('和她说话…'), first: uiText('在这里和她说话'), waiting: t('voice.capture.waiting'), listening: uiText(VOICE_CALL_TEXT.listening), her: uiText(VOICE_CALL_TEXT.herTurn),
        shorter: Object.fromEntries(Object.entries(SHORTER_BAR_WORDS).map(([kind, words]) => [kind, words.map(word => uiText(word))])) }),
      windowUiStorage(), switches.narrowFold ? talkRoom : undefined); // round 3: with the narrow switch the placeholder takes the longest wording that fits
  }
  if (switches.senseBar) {
    body.classList.add('ub-sense');
    followSenseButtons(document, { more: switches.moreMenu });
  }
  if (switches.hintAbove && switches.bottomBar) mountHintAbove(); // step 5
  if (!switches.moreMenu) return;
  body.classList.add('ub-more');
  const button = byId('ub-more');
  more = new MoreMenu({ panel: byId('ub-more-panel'), button }, { opened: () => { ui.bar.visibility.hold(true); panels?.closePanels(); }, closed: () => { ui.bar.visibility.hold(false); narrow?.moreClosed(); } });
  button.onclick = () => more?.toggle();
  window.addEventListener('keydown', event => { if (panels && escapeClosesPanel(panels, event)) return; if (more) escapeClosesMore(more, event); }, true); // a slim panel first, then 「更多」
  if (switches.slimPanels) panels = mountSlimPanels(ui, { closeMore: () => more?.close() }); // step 4
  if (switches.narrowFold) narrow = mountNarrowFold({ moreOpen: () => more?.isOpen === true, words: () => bottom?.refresh() }); // step 6
  fold = new FoldAll({
    closePanels: () => ui.closePanels(), closeMore: () => more?.close(),
    paint: folded => body.classList.toggle('ub-folded', folded),
    focusTalk: () => (document.getElementById('chat-input') as HTMLTextAreaElement | null)?.focus({ preventScroll: true }),
  });
  byId('ub-fold-all').onclick = () => fold?.fold();
  unfoldOnClickingHer(document, fold);
}
