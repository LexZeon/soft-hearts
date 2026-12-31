/**
 * Unbound v1 step 2: the small input box's page (electron/unbound/input-window.ts). One line, Enter sends, Esc closes. It talks to
 * the host only through window.unboundInput (electron/unbound/input-preload-api.ts); text only through .value / textContent.
 */
import type { UnboundInputApi } from '../../electron/unbound/input-preload-api';
import { enterSends } from '../../shared/unbound/typing';
import { isUiLanguage } from '../../shared/foundation/ui-languages';
import { setUiLanguage, uiText } from '../foundation/ui-language';
import { PANEL_TEXT, SensesPanel } from './input-senses';
import { fillMarked, pastedIn, watchPastes } from '../foundation/pasted-words';
import type { PastedMarks } from '../../shared/foundation/pasted-marks';
import { BoxLine, openedHint, type ReturnedLine } from './input-line';

const api = (window as unknown as { unboundInput?: UnboundInputApi }).unboundInput;
const field = document.getElementById('line') as HTMLInputElement;
const hint = document.getElementById('hint') as HTMLDivElement;
const callButton = document.getElementById('call') as HTMLButtonElement;
const sensesButton = document.getElementById('senses') as HTMLButtonElement;
// I-190: the senses panel (src/unbound/input-senses.ts): the button beside the line or a right click on her opens it.
const panelRoot = document.getElementById('panel') as HTMLElement | null;
const panel = api && typeof api.senseSwitches === 'function' && sensesButton && panelRoot ? new SensesPanel(document, panelRoot, sensesButton, { ...api, ...(typeof api.back === 'function' ? { back: () => api.back() } : {}) }) : null;
if (!panel && sensesButton) sensesButton.hidden = true;
if (panel) panel.onClosed = () => field.focus(); // the × puts the keyboard where Esc does
const boxLine = new BoxLine();
/** This window goes with the full screen: the host is told what is half typed at every change, and hands it to the small window then. */
// Said once what changed it has run through (a microtask), so the order of the statements around a `tell` never decides what is said.
function tell(): void { queueMicrotask(() => void api?.half?.(boxLine.halfLines({ text: field.value, pasted: pastedIn(field, field.value) }))?.catch(() => {})); }
watchPastes(field); // I-316: what is pasted here is not the user's own words for a setting's card
let sending = false;
/** What the latest press that has no answer yet asked for (true: call, false: hang up; null: none), and its number. */
let asking: boolean | null = null;
let press = 0;
let callOn = false;

/** The box's own words follow the interface language (the host says which one with every open; nothing else is sent in). */
function applyCopy(language?: string, to?: string): void {
  if (isUiLanguage(language)) setUiLanguage(language);
  document.title = uiText('soft hearts · 对她说');
  field.placeholder = to ? uiText('对{0}说点什么…', to) : uiText('对她说点什么…'); // I-209 step 3: with several on stage, whose box it is
  hint.dataset.default = uiText('Enter 发送 · Esc 关闭');
  showCall(callOn);
  if (panel) { sensesButton.title = uiText(PANEL_TEXT.button); sensesButton.setAttribute('aria-label', sensesButton.title); }
  document.documentElement.lang = isUiLanguage(language) ? language : document.documentElement.lang;
}
/** 「打电话」 / 「挂断」: the label follows whether a call is on or being connected (the host says, with every open and every change). */
function showCall(on: boolean): void {
  if (asking && callOn && !on) asking = null; // ended elsewhere while it connected: the button follows the host
  callOn = on;
  drawCall();
}
function drawCall(): void {
  const live = asking ?? callOn;
  callButton.textContent = uiText(live ? '挂断' : '打电话');
  callButton.classList.toggle('on', live);
  callButton.setAttribute('aria-pressed', String(live));
}
applyCopy();
/** A line that came back, in a box that turned to someone else meanwhile: say whom it was written to (Enter sends to whom the box is for). */
let forWhom = '';
function opened(language?: string, refill?: ReturnedLine, to?: string, who?: string): void { applyCopy(language, to); field.blur?.(); show(boxLine.opened(field.value, refill, to, who, pastedIn(field, field.value)), boxLine.pasted); const meant = boxLine.meantFor(to), before = forWhom; forWhom = !meant ? '' : refill?.moved && to ? uiText('这句原本是说给{0}的，现在是跟{1}说。再按一次回车发出去。', meant, to) : uiText('这句原本是说给{0}的', meant); hint.textContent = openedHint(hint.textContent ?? '', before, forWhom, refill?.hint ? uiText(refill.hint) : '', boxLine.holds); void panel?.close(); field.focus(); tell(); } // 2026-11-22: a line that did not go out comes back with its hint
/** What the field holds now, the caret at its end. */
function show(text: string, pasted?: PastedMarks): void { fillMarked(field, { text, pasted }); field.setSelectionRange?.(text.length, text.length); }
api?.onOpen(opened);
api?.onCast?.((main, ids) => { if (boxLine.cast(main, ids)) field.value = ''; tell(); });
api?.onPanelOpen?.(() => { void panel?.show(); });
api?.onCallState(showCall);
// The button never takes the keyboard from the line (mouse down is not allowed to move focus; the line is focused again after the click).
callButton.addEventListener('mousedown', event => event.preventDefault());
callButton.addEventListener('keydown', event => { if (event.repeat && event.key === 'Enter') event.preventDefault(); }); // Enter held down is one press
// The second click of a double click is the same press (the system's own double-click time).
callButton.addEventListener('click', event => { if (!((event?.detail ?? 0) > 1)) void toggleCall(); });
window.addEventListener('focus', () => { if (!panel?.isOpen) field.focus(); });
// Esc closes the panel first (focus back on the line), then the box.
window.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !panel?.isOpen || event.defaultPrevented) return;
  event.preventDefault(); event.stopPropagation(); void panel.close().then(() => field.focus());
}, true);
let typedAt = -1e9; // 2026-11-23: tell the host a key went in (no text), at most every 300 ms: her kiss / hug gate reads "typing now" from it
field.addEventListener('input', () => { const empty = !field.value; if (empty) boxLine.letGo(); else boxLine.edited(field.value); hint.textContent = boxLine.holds ? forWhom : ''; tell(); const now = performance.now(); if (empty || now - typedAt >= 300) { typedAt = now; void api?.typed?.(empty).catch(() => {}); } });
field.addEventListener('keydown', event => {
  if (event.key === 'Escape') { if (event.isComposing) return; event.preventDefault(); const stays = boxLine.escape({ text: field.value, pasted: pastedIn(field, field.value) }); show(stays.text, stays.pasted); hint.textContent = ''; tell(); void api?.cancel().catch(() => {}); return; }
  if (enterSends(event)) { event.preventDefault(); void send(); }
});

async function toggleCall(): Promise<void> {
  if (asking === false || !api) return; // the hang-up is on its way
  const wanted = !(asking ?? callOn), mine = ++press; // while it connects, the same button hangs up
  asking = wanted; drawCall();
  try {
    const result = await api.call(wanted);
    if (mine !== press) return; // pressed again since: this answer is old
    asking = null; showCall(result?.on === true);
    hint.textContent = result?.ok ? '' : result?.hint ? uiText(result.hint) : '';
  } catch { if (mine === press) hint.textContent = uiText('电话没打成，再试一次。'); }
  finally { if (mine === press) { asking = null; drawCall(); } field.focus(); }
}

async function send(): Promise<void> {
  const text = field.value;
  if (sending || !text.trim() || !api) return;
  sending = true;
  const at = boxLine.handed(text), pasted = pastedIn(field, text);
  hint.textContent = uiText('发送中…'); // 2026-11-23: a quiet "on its way" until the host says it went (or, never twice, that it did not)
  tell(); // handed on: no longer half typed
  try {
    const result = await api.submit(text, pasted);
    if (boxLine.opens !== at) return; // the box opened again since, with a line that came back
    if (result?.ok || (result && !result.hint)) {
      // Remove only the submitted prefix. A replacement typed during the handoff is a new draft.
      const rest = boxLine.remaining({ text: field.value, pasted: pastedIn(field, field.value) });
      show(rest.text, rest.pasted);
      hint.textContent = ''; return;
    } // gone, or the host opens the box again with it (typing.ts refill)
    boxLine.dropped();
    hint.textContent = result?.hint ? uiText(result.hint) : ''; // the host's few fixed lines are keys of the English copy; anything else stays as it is
  } catch { boxLine.dropped(); hint.textContent = uiText('没能发出去，再试一次。'); }
  finally { tell(); boxLine.settled(); sending = false; field.focus(); }
}
