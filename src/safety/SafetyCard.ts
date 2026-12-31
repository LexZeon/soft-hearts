// I-117 the safety card, in the companion window and the control window: the app's own card outside her role (clearly not her speech
// bubble), shown only when the host saw a clear danger sign. One quiet sentence, the region's help line first and large, the other
// regions folded below, and two buttons: 「我现在安全」 (it stays away for the rest of the night) and 「关闭」. It never blocks the chat
// and is not modal. Everything shown is app text (shared/safety/crisis-lines.ts); nothing of the user's is in it.
// Since 2026-12-26 it comes up by itself once a night (shared/safety/state.ts), so it can also be looked at in the settings: 「看看这张卡」 (CardInSettings.ts).
// Also: the 「所在地区（求助信息用）」 select of 隐私与设置 (its "automatic" option names the region the time zone suggests).
import { CRISIS_REGION_NAMES, crisisCardModel, crisisRegionPreference, resolveCrisisRegion, systemCrisisRegion, type CrisisCardEntry, type CrisisRegion, type CrisisRegionPreference } from '../../shared/safety/crisis-lines';
import { readSafetyCardView, type SafetyCardAnswer, type SafetyCardView } from '../../shared/safety/card';
import { currentUiLanguage, uiText } from '../foundation/ui-language';
import { focusBack } from '../foundation/focus-back';
import { keepAboveComposer, tellCardHeight } from './card-room';
import { mountCardInSettings } from './CardInSettings';

export interface SafetyCardPorts {
  changed(callback: (view: SafetyCardView) => void): () => void;
  get(): Promise<SafetyCardView>;
  answer(answer: SafetyCardAnswer): Promise<SafetyCardView>;
  /** The card with this id has been drawn in this window (she is told of it only once it could be seen). */
  drawn?(id: string, node: HTMLElement): void;
}

const language = (): 'zh' | 'en' => currentUiLanguage() === 'en' ? 'en' : 'zh';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function entryNode(doc: Document, entry: CrisisCardEntry, primary: boolean): HTMLElement {
  const box = el(doc, 'div', primary ? 'safety-card-line is-primary' : 'safety-card-line');
  box.append(el(doc, 'span', 'safety-card-region', entry.regionName));
  if (entry.number) {
    const head = el(doc, 'div', 'safety-card-head');
    head.append(el(doc, 'strong', 'safety-card-number', entry.number), el(doc, 'span', 'safety-card-name', entry.name ?? ''));
    box.append(head);
  } else box.append(el(doc, 'strong', 'safety-card-number is-generic', entry.emergency));
  box.append(el(doc, 'p', 'safety-card-how', entry.how));
  if (entry.number) box.append(el(doc, 'p', 'safety-card-emergency', entry.emergency));
  return box;
}

/** The card's content for a region (pure DOM; tests read it). `answer` null: only to be looked at, without the two buttons. */
export function renderSafetyCard(doc: Document, region: CrisisRegion, answer: ((kind: 'safe' | 'close') => void) | null): HTMLElement {
  const model = crisisCardModel(region, language());
  const root = el(doc, 'section', 'safety-card');
  root.dataset.safetyCard = region;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', model.title);
  const body = el(doc, 'div', 'safety-card-body'); // what scrolls when the card is too tall; the two buttons are outside it
  body.append(el(doc, 'p', 'safety-card-title', model.title), el(doc, 'p', 'safety-card-sentence', model.sentence), entryNode(doc, model.primary, true));
  root.append(body);
  if (model.others.length) {
    const more = el(doc, 'details', 'safety-card-others');
    more.append(el(doc, 'summary', '', model.othersLabel), ...model.others.map(entry => entryNode(doc, entry, false)));
    body.append(more);
  }
  if (!answer) return root;
  const actions = el(doc, 'div', 'safety-card-actions');
  const safe = el(doc, 'button', 'safety-card-safe', model.safe); safe.type = 'button'; safe.dataset.safetyCardAnswer = 'safe';
  const close = el(doc, 'button', 'safety-card-close subtle', model.close); close.type = 'button'; close.dataset.safetyCardAnswer = 'close';
  safe.onclick = () => answer('safe');
  close.onclick = () => answer('close');
  actions.append(safe, close);
  root.append(actions);
  return root;
}

/**
 * What a screen reader says when the card comes up: its title, its sentence, the first line's number. A live region put into the page together
 * with its text is mostly not read, so an empty one stands in the page from the start and is filled (2026-12-26). It takes no focus.
 */
function spoken(region: CrisisRegion): string {
  const model = crisisCardModel(region, language()), first = model.primary;
  return [model.title, model.sentence, first.regionName, first.name, first.number ?? first.emergency].filter(Boolean).join(' ');
}

export class SafetyCard {
  private readonly voice: HTMLElement;
  private node: HTMLElement | null = null;
  private view: SafetyCardView | null = null;
  private unfit: (() => void) | null = null;
  private readonly off: (() => void) | null;

  constructor(private readonly doc: Document, private readonly ports: SafetyCardPorts, private readonly kind: 'pet' | 'controls' | 'help') {
    this.voice = el(doc, 'div', 'safety-card-voice');
    this.voice.setAttribute('role', 'status');
    this.voice.setAttribute('aria-live', 'polite');
    doc.body.append(this.voice);
    let off: (() => void) | null = null;
    try { off = ports.changed(view => this.show(view)); } catch { off = null; }
    this.off = off;
    void ports.get().then(view => this.show(view), () => {});
  }

  dispose(): void { this.off?.(); this.drop(); this.voice.remove(); }

  private drop(): void {
    const back = focusBack(this.node, this.doc.getElementById('chat-input'));
    this.unfit?.(); this.unfit = null; this.node?.remove(); this.node = null;
    back();
  }

  private show(value: unknown): void {
    const view = readSafetyCardView(value);
    if (!view) return;
    // An older card closing never closes a newer one on screen.
    if (!view.open && this.view && view.id !== this.view.id) return;
    this.view = view;
    const held = this.node?.contains(this.doc.activeElement) ? (this.doc.activeElement as HTMLElement).dataset.safetyCardAnswer : undefined;
    this.drop();
    if (!view.open) { this.voice.textContent = ''; return; }
    const id = view.id;
    const node = renderSafetyCard(this.doc, view.region, kind => {
      if (this.node === node) { this.drop(); this.voice.textContent = ''; } else node.remove();
      void this.ports.answer({ id, answer: kind }).catch(() => {});
    });
    node.classList.add(this.kind === 'help' ? 'in-help' : this.kind === 'pet' ? 'in-pet' : 'in-controls');
    this.doc.body.append(node);
    this.node = node;
    if (held) node.querySelector<HTMLElement>(`[data-safety-card-answer="${held}"]`)?.focus({ preventScroll: true });
    if (this.kind === 'controls') this.unfit = keepAboveComposer(this.doc, node);
    if (this.kind === 'pet') this.unfit = tellCardHeight(this.doc, node); // no-pet-ok: the card's existing window kind
    this.voice.textContent = spoken(view.region);
    // Two frames: the first draws it, the second comes once that one is out. A window that is not drawn has no frames.
    const frame = this.doc.defaultView?.requestAnimationFrame.bind(this.doc.defaultView);
    frame?.(() => frame(() => { if (this.node === node) { try { this.ports.drawn?.(id, node); } catch { /* the card is up all the same */ } } }));
  }
}

/** 隐私与设置 「所在地区（求助信息用）」: names the guessed region on the automatic option and saves a change. */
export function mountCrisisRegionSelect(select: HTMLSelectElement, ports: { set(value: CrisisRegionPreference): void; guess?: () => CrisisRegion }): void {
  const guess = (ports.guess ?? systemCrisisRegion)();
  const auto = [...select.options].find(option => option.value === 'auto');
  if (auto) auto.textContent = uiText('自动（按系统时区猜：{0}）', CRISIS_REGION_NAMES[guess][language()]);
  select.addEventListener('change', () => ports.set(crisisRegionPreference(select.value)));
  mountCardInSettings(select, () => resolveCrisisRegion(select.value, () => guess), renderSafetyCard);
}
