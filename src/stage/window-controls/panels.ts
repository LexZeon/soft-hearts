// no-pet-ok-file: names the existing element ids and class names of the small window (pet-camera-panel, camera-sharing-text, ...), which keep their old names
/**
 * I-259 step 4 (docs/claude/2026-11-28-i259-round2.md): slim panels. The camera, screen-sharing options, listen-together, profile and
 * full-reply panels (the ones in SLIM_PANELS) rise from just above the talk bar, at most a third of the window high (the stylesheet,
 * window-controls.css, `body.ub-panels`), and this file decides the rest:
 *   - one panel at a time: the one that opened last stays, the older ones close (settleOpen);
 *   - Esc closes the open panel and nothing else: sharing, reading aloud and a call go on (I-028), the key is used up only when a panel was
 *     open (escapeClosesPanel);
 *   - the camera panel's long explanations fold behind 「长说明 ▸」: they are hidden by a class, never deleted or reworded (foldCameraTexts).
 * Closing is `PetPopups.close`: it only hides a panel, it never switches anything.
 */
import { registerUiMessages } from '../../../shared/foundation/ui-language';
import { uiText } from '../../foundation/ui-language';
import { CAMERA_BOTH_HINT, CAMERA_GROUP_HINT } from '../../senses';
import { CAMERA_LOCK_TEXT } from '../../../shared/foundation/camera-lock-text';
import type { PetPopupKey } from '../pet-popups';

/** The panels that follow the slim rules, in the order of PET_POPUPS: the five panels and the ▾ lists of sources (screen, window, microphone). The developer mood panel and the problem details are not part of the new interface. */
export const SLIM_PANELS: readonly PetPopupKey[] = Object.freeze(['system-audio', 'user-profile', 'reply-reader', 'screen-sharing-options', 'camera-sharing', 'source-menu'] as const);
/** The tallest a slim panel may be: a third of the window (one rule in the stylesheet, `max-height: 33.3vh`; a test reads both). */
export const SLIM_MAX_HEIGHT_VH = 33.3;

registerUiMessages({
  en: {
    '长说明 ▸': 'Long notes ▸',
    '长说明 ▾': 'Long notes ▾',
    '开着时她想看才看': 'On: she looks only when she wants to',
    '只在本机算': 'Worked out on this computer only',
  },
  'zh-CN': {},
});

/**
 * Of the panels open now (`openNow`, any order), which to close so only one stays. `order` is what was open at the last look, oldest first;
 * a panel that just opened goes to the end, so the newest wins. Returns the new order and the keys to close.
 */
export function settleOpen(order: readonly PetPopupKey[], openNow: readonly PetPopupKey[], scope: readonly PetPopupKey[] = SLIM_PANELS): { order: PetPopupKey[]; close: PetPopupKey[]; fresh: boolean } {
  const open = scope.filter(key => openNow.includes(key));
  const fresh = open.filter(key => !order.includes(key));
  const next = [...order.filter(key => open.includes(key)), ...fresh];
  const keep = next[next.length - 1];
  return { order: keep === undefined ? [] : [keep], close: next.filter(key => key !== keep), fresh: fresh.length > 0 };
}

export interface PanelShellPorts {
  /** The popups open now (PetUI.openPanels). */
  open(): readonly PetPopupKey[];
  /** Closes these (PetUI.closePanels): only hides them. */
  close(keys: readonly PetPopupKey[]): unknown;
  /** A slim panel has just opened: the 「更多」 panel gives way (one panel at a time, 「更多」 counts). */
  opened?(): void;
}

export class PanelShell {
  private order: PetPopupKey[] = [];
  constructor(private readonly ports: PanelShellPorts) {}
  /** Looks at what is open and closes all but the newest slim panel; returns what it closed. */
  settle(): PetPopupKey[] {
    const result = settleOpen(this.order, this.ports.open());
    this.order = result.order;
    if (result.close.length) this.ports.close(result.close);
    if (result.fresh) this.ports.opened?.();
    return result.close;
  }
  /** The 「更多」 panel opened: the open slim panel gives way. */
  closePanels(): boolean {
    const open = SLIM_PANELS.filter(key => this.ports.open().includes(key));
    if (open.length) this.ports.close(open);
    this.order = [];
    return open.length > 0;
  }
  /** Esc: closes the open slim panel (all of them, though only one is open); true when there was one. */
  escape(): boolean { return this.closePanels(); }
}

/** An Esc keydown: when a slim panel was open it is closed and the key is used up (nothing else reacts to it); otherwise the key goes on. */
export function escapeClosesPanel(shell: Pick<PanelShell, 'escape'>, event: Pick<KeyboardEvent, 'key' | 'preventDefault' | 'stopImmediatePropagation'>): boolean {
  if (event.key !== 'Escape' || !shell.escape()) return false;
  event.preventDefault(); event.stopImmediatePropagation();
  return true;
}

/** The two switches' short lines under their titles (the long words stay behind 「长说明 ▸」). */
export const CAMERA_SHORT: Readonly<Record<string, string>> = Object.freeze({ cameraImages: '开着时她想看才看', cameraLocal: '只在本机算' });

/** The long explanations of the camera panel hide behind this button; true once the panel was tidied (it is built the first time it opens). */
export function foldCameraTexts(root: HTMLElement): boolean {
  if (root.dataset.ubFold === '1') {
    // Closed with the long notes open: the next time it opens they are folded again.
    if (root.hidden && root.classList.contains('ub-long-open')) root.querySelector<HTMLElement>('.ub-long-toggle')?.click();
    return true;
  }
  const texts = [...root.querySelectorAll<HTMLElement>('.camera-sharing-text')];
  if (!texts.length) return false;
  const doc = root.ownerDocument;
  for (const text of texts) {
    const key = text.parentElement?.querySelector<HTMLInputElement>('input')?.dataset.cameraSwitch ?? '';
    const short = doc.createElement('span');
    short.className = 'ub-short'; short.textContent = uiText(CAMERA_SHORT[key] ?? '');
    if (short.textContent) text.querySelector('strong')?.after(short);
    text.querySelector('small')?.classList.add('ub-long');
  }
  const long = new Set([uiText(CAMERA_GROUP_HINT), uiText(CAMERA_BOTH_HINT), uiText(CAMERA_LOCK_TEXT)]);
  for (const hint of root.querySelectorAll<HTMLElement>('p.camera-sharing-hint')) if (long.has(hint.textContent ?? '')) hint.classList.add('ub-long');
  const toggle = doc.createElement('button');
  toggle.type = 'button'; toggle.className = 'ub-long-toggle'; toggle.setAttribute('aria-expanded', 'false');
  const paint = () => { const open = root.classList.contains('ub-long-open'); toggle.textContent = uiText(open ? '长说明 ▾' : '长说明 ▸'); toggle.setAttribute('aria-expanded', String(open)); };
  toggle.onclick = () => { root.classList.toggle('ub-long-open'); paint(); };
  paint();
  const sources = root.querySelector('.camera-sharing-sources');
  if (sources) sources.before(toggle); else root.append(toggle);
  root.dataset.ubFold = '1';
  return true;
}
