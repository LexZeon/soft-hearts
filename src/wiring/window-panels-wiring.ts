// no-pet-ok-file: names the existing element ids of the small window (pet-camera-panel), which keep their old names
// Renderer wiring, small window only: I-259 steps 4 to 6 (slim panels, the hint above the bar, the narrow strip; docs/claude/2026-11-28-i259-round2.md).
// The rules are in src/stage/window-controls/ (panels.ts, hint-above.ts, narrow-fold.ts); this joins them to the page: the body class the
// stylesheet keys on, one look at the open panels after every change (hidden / aria-expanded / open), the camera panel's long words folded
// once it has been built, the hint's height measured, the strip laid out again when the window's width or a sense changes.
// Nothing here runs on import: mountWindowControls calls these when the step's switch is on.
import type { PetUI } from '../stage/PetUI';
import { PanelShell, foldCameraTexts } from '../stage/window-controls/panels';
import { paintHintOffset, type HintDom } from '../stage/window-controls/hint-above';
import { FOLDABLE, NarrowFold } from '../stage/window-controls/narrow-fold';
import { LOOK_KEYS, NarrowBar } from '../stage/window-controls/narrow-bar';

/** Step 5: the hint above the bar. The stylesheet does the placing; this measures how much room the hint takes so a panel rises above it. */
export function mountHintAbove(): void {
  const body = document.body;
  body.classList.add('ub-hint');
  const measure = () => { paintHintOffset(document as unknown as HintDom, body); };
  const chat = document.querySelector('.pet-chat');
  const level = document.getElementById('pet-voice-state'); // round 3: the voice level line joins the hint's row (voice-chat-wiring.ts finds it by id, so moving it changes nothing for it)
  if (chat && level && level.parentElement !== chat) chat.append(level);
  if (chat && typeof MutationObserver === 'function') new MutationObserver(measure).observe(chat, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  window.addEventListener('resize', measure);
  measure();
}

/**
 * Step 6: a strip too narrow for its keys folds the less important ones into 「更多」; the talk bar (round 3, narrow-bar.ts) keeps its box usable
 * in the same pass: look keys fold the same way, the phone and send keys shrink, the placeholder gets a shorter wording (`words` runs after).
 */
export function mountNarrowFold(ports: { moreOpen(): boolean; words?(): void }): NarrowFold {
  const body = document.body;
  body.classList.add('ub-narrow');
  const bar = new NarrowBar({ doc: document, barWidth: () => document.querySelector('.pet-chat')?.getBoundingClientRect().width || 0 });
  const fold = new NarrowFold({ doc: document, viewport: () => document.documentElement?.clientWidth || window.innerWidth || 0, moreOpen: ports.moreOpen, after: () => { bar.layout(); ports.words?.(); } });
  const again = () => { fold.layout(); };
  window.addEventListener('resize', again);
  if (typeof MutationObserver === 'function') {
    const watching = new Set<Element>();
    const watch = () => { // the look keys are made by the senses wiring, maybe after this runs: watch each one as soon as it is there
      for (const key of LOOK_KEYS) { const element = document.getElementById(key.id); if (element && !watching.has(element)) { watching.add(element); observer.observe(element, { attributes: true, attributeFilter: ['hidden'] }); } }
    };
    const observer = new MutationObserver(() => { watch(); again(); });
    for (const entry of FOLDABLE) { const element = document.getElementById(entry.id); if (element) observer.observe(element, { attributes: true, attributeFilter: ['aria-pressed'] }); }
    const form = document.getElementById('chat-form');
    if (form) observer.observe(form, { childList: true }); // a look key being added to the bar
    watch();
  }
  fold.layout();
  return fold;
}

export function mountSlimPanels(ui: Pick<PetUI, 'openPanels' | 'closePanels'>, ports: { closeMore(): void }): PanelShell {
  document.body.classList.add('ub-panels');
  const shell = new PanelShell({ open: () => ui.openPanels(), close: keys => ui.closePanels(keys), opened: ports.closeMore });
  const look = () => {
    shell.settle();
    const camera = document.getElementById('pet-camera-panel');
    if (camera) foldCameraTexts(camera);
  };
  if (typeof MutationObserver === 'function') new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'aria-expanded', 'open'] });
  look();
  return shell;
}
