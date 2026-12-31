// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// Renderer wiring, small window only: I-259 interface B 「上看下说」, the small window's one interface (docs/claude/2026-11-28-i259-round1.md;
// the old interface and its switches are gone, docs/claude/2026-11-30-old-window-ui-removed.md).
// The logic is in src/stage/window-controls/ (registry, bottom bar, senses strip, 「更多」 panel, folding); this only joins it to the page.
// Nothing here runs on import (tests/renderer-golden.test.mjs): mountPetWindow calls mountWindowControls().
import '../stage/window-controls/window-controls.css';
import '../stage/window-controls/window-panels.css';
import '../stage/window-controls/window-switches.css';
import { uiText } from '../foundation/ui-language';
import { t } from '../../shared/foundation/ui-language';
import { VOICE_CALL_TEXT } from '../../shared/voice/voice-call';
import type { PetUI } from '../stage/PetUI';
import { mountBottomBar, type CallBarState } from '../stage/window-controls/bottom-bar';
import { SHORTER_BAR_WORDS } from '../stage/window-controls/texts';
import { FoldAll, unfoldOnClickingHer } from '../stage/window-controls/fold-all';
import { MoreMenu, escapeClosesMore } from '../stage/window-controls/more-menu';
import { focusBack } from '../foundation/focus-back';
import { escapeClosesPanel, type PanelShell } from '../stage/window-controls/panels';
import type { NarrowFold } from '../stage/window-controls/narrow-fold';
import { mountHintAbove, mountNarrowFold, mountSlimPanels } from './window-panels-wiring';
import { followSenseButtons } from '../stage/window-controls/senses-strip';
import { windowUiStorage } from '../../shared/stage';

let bottom: ReturnType<typeof mountBottomBar> | null = null;
let fold: FoldAll | null = null;
let more: MoreMenu | null = null;
let panels: PanelShell | null = null;
let narrow: NarrowFold | null = null;
let callOpen = false; // I-298: a voice call is open (the dot that stays while folded)

/** Called by the call button's owner whenever the call's state changes (the status goes into the talk box). */
export function callBarState(state: CallBarState, anyCallOpen: boolean = state.inCall): void { bottom?.call(state); callOpen = anyCallOpen; fold?.setInCall(callOpen); } // the bar follows the call this window holds; the folded dot follows any call (I-298 follow-up)

/** The room (px) the talk box has for its words: its width minus its padding; unknown (a page that cannot measure) counts as plenty. */
function talkRoom(): number {
  const input = document.getElementById('chat-input');
  if (!input || !(input.clientWidth > 0) || typeof getComputedStyle !== 'function') return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(input);
  return input.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
}

export function mountWindowControls(ui: PetUI): void {
  const body = document.body;
  const byId = (id: string) => document.getElementById(id)!;
  bottom = mountBottomBar(
    { bar: document.querySelector('.pet-chat')!, input: byId('chat-input') as HTMLTextAreaElement, form: byId('chat-form') },
    () => ({ base: uiText('和她说话…'), first: uiText('在这里和她说话'), waiting: uiText(VOICE_CALL_TEXT.connecting), speaker: uiText(VOICE_CALL_TEXT.speaker), locked: uiText(VOICE_CALL_TEXT.locked), listening: uiText(VOICE_CALL_TEXT.listening), her: uiText(VOICE_CALL_TEXT.herTurn),
      shorter: Object.fromEntries(Object.entries(SHORTER_BAR_WORDS).map(([kind, words]) => [kind, words.map(word => uiText(word))])) }),
    windowUiStorage(), talkRoom); // the placeholder takes the longest wording that fits the box
  // Said from anywhere counts (the control window, a call), not only from this box: after that the bar no longer stays over her feet.
  window.desktop?.onChatStarted?.(chat => { if (!chat.readoutControl) bottom?.sent(); });
  window.desktop?.onVoiceConversation?.(event => { if (event.type === 'row') bottom?.sent(); });
  followSenseButtons(document);
  mountHintAbove();
  const button = byId('ub-more');
  more = new MoreMenu({ panel: byId('ub-more-panel'), button }, { opened: () => { ui.bar.visibility.hold(true, 'more'); panels?.closePanels(); }, closing: () => focusBack(byId('ub-more-panel'), button), closed: () => { ui.bar.visibility.hold(false, 'more'); narrow?.moreClosed(); } });
  button.onclick = () => more?.toggle();
  window.addEventListener('keydown', event => { if (panels && escapeClosesPanel(panels, event)) return; if (more) escapeClosesMore(more, event); }, true); // a slim panel first, then 「更多」
  panels = mountSlimPanels(ui, { closeMore: () => more?.close() });
  narrow = mountNarrowFold({ moreOpen: () => more?.isOpen === true, words: () => bottom?.refresh() });
  fold = new FoldAll({
    closePanels: () => ui.closePanels(), closeMore: () => more?.close(),
    paint: folded => body.classList.toggle('ub-folded', folded),
    paintCallDot: shown => body.classList.toggle('ub-call-dot-on', shown),
    focusTalk: () => (document.getElementById('chat-input') as HTMLTextAreaElement | null)?.focus({ preventScroll: true }),
  });
  byId('ub-fold-all').onclick = () => fold?.fold();
  byId('ub-call-dot').onclick = () => fold?.unfold(); // I-298
  fold.setInCall(callOpen);
  unfoldOnClickingHer(document, fold);
}
