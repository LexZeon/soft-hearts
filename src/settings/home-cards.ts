// I-264 part B: the cards of the home page's 「常用」 list. A card is one entry here: a name, one line of state, one control. Each control works
// through the control that already exists (it clicks the same checkbox, sets the same select and fires its change), so a card never has a
// setting of its own and nothing here changes what a control does. Adding a card: docs/ui/adding-to-the-panel.md.
import { editionHas, type LackableFeature } from '../../shared/foundation/edition.mjs';
import type { TakenIn } from '../../shared/senses';
import { uiText } from '../foundation/ui-language';

export interface HomeContext {
  readonly doc: Document;
  /** Opens a section of the control window (by registry id). */
  open(sectionId: string, target?: string): void;
  herName(): string;
  /** The voice she really speaks with now (her instrument, a paid voice, the system voice), or null when it is not known yet. */
  herVoice?(): string | null;
  /** What is on now (shared/senses/what-is-on.ts), the line that says it (src/senses/what-is-on-words.ts), and all that is listened to turned off, whichever window opened it. */
  readonly senses: { on(): readonly TakenIn[]; line(): string; soundOff(): void };
}
export interface HomeCardView { readonly element: HTMLElement; refresh(): void }
export interface HomeCard {
  readonly id: string;
  readonly order: number;
  /** Chinese source. */
  readonly title: string;
  readonly needs?: LackableFeature;
  /** False leaves the card out (a setting this build does not have yet). */
  available?(doc: Document): boolean;
  build(context: HomeContext): HomeCardView;
}


const element = <K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (doc: Document, label: string, onClick: () => void, className = 'subtle'): HTMLButtonElement => {
  const node = element(doc, 'button', `home-card-button ${className}`, label);
  node.type = 'button'; node.addEventListener('click', onClick);
  return node;
};
const input = (doc: Document, id: string) => doc.getElementById(id) as HTMLInputElement | null;

function shell(doc: Document, title: string, id: string) {
  const root = element(doc, 'article', 'home-card');
  root.dataset.homeCard = id;
  const heading = element(doc, 'h3', 'home-card-title', uiText(title));
  const line = element(doc, 'p', 'home-card-line');
  line.setAttribute('aria-live', 'polite');
  const controls = element(doc, 'div', 'home-card-controls');
  root.append(heading, line, controls);
  return { root, line, controls };
}

/**
 * How the card turns each sense off: the existing switch of this window, clicked, and (`sound`) what is listened to through no switch of this window
 * (「和她一起听」 and 「和她一起看」 are in the small window). Over every sense there is: a new one does not compile without its way off.
 */
const WAYS_OFF: Readonly<Record<TakenIn, { readonly box?: string; readonly sound?: true }>> = {
  microphone: { box: 'runtime-voice', sound: true }, screen: { box: 'runtime-screen' }, cameraImages: { box: 'runtime-camera-images' }, cameraPose: { box: 'runtime-camera' }, systemAudio: { sound: true },
};

/** A card whose control is the choices of one existing select: its buttons set that select and fire its change, so the select's own handler does the work. */
function selectCard(context: HomeContext, id: string, title: string, selectId: string): HomeCardView {
  const { root, line, controls } = shell(context.doc, title, id);
  const select = () => context.doc.getElementById(selectId) as HTMLSelectElement | null;
  const group = element(context.doc, 'div', 'home-segment');
  group.setAttribute('role', 'group'); group.setAttribute('aria-label', uiText(title));
  controls.append(group);
  const view: HomeCardView = { element: root, refresh: () => {
    const current = select();
    if (!current) return;
    // The choices are the select's own, so a new choice added there shows up here without a change in this file.
    if (group.children.length !== current.options.length) {
      group.replaceChildren(...[...current.options].map(option => {
        const choice = element(context.doc, 'button', 'home-segment-button', option.textContent ?? option.value);
        choice.type = 'button'; choice.dataset.value = option.value;
        choice.addEventListener('click', () => { const target = select(); if (!target) return; target.value = option.value; target.dispatchEvent(new Event('change', { bubbles: true })); view.refresh(); });
        return choice;
      }));
    }
    for (const choice of group.querySelectorAll<HTMLButtonElement>('button')) { const pressed = choice.dataset.value === current.value; choice.setAttribute('aria-pressed', String(pressed)); choice.classList.toggle('active', pressed); }
    line.textContent = current.selectedOptions[0]?.textContent ?? '';
  } };
  return view;
}

export const HOME_CARDS: readonly HomeCard[] = Object.freeze([
  {
    id: 'her', order: 10, title: '她',
    build(context) {
      const { root, line, controls } = shell(context.doc, '她', 'her');
      controls.append(button(context.doc, uiText('换个角色'), () => context.open('her-characters')), button(context.doc, uiText('换声音'), () => context.open('her-voice')));
      const voice = () => { const real = context.herVoice?.(); if (real) return real; const select = context.doc.getElementById('voice-select') as HTMLSelectElement | null; return select?.selectedOptions[0]?.textContent?.trim() || uiText('现在没有选定声音'); };
      return { element: root, refresh: () => { line.textContent = `${context.herName()} · ${voice()}`; } };
    },
  },
  {
    id: 'senses', order: 20, title: '感知',
    build(context) {
      const { root, line, controls } = shell(context.doc, '感知', 'senses');
      const off = button(context.doc, uiText('这些全关'), () => {
        const ways = context.senses.on().map(kind => WAYS_OFF[kind]);
        for (const way of ways) { const box = way.box ? input(context.doc, way.box) : null; if (box?.checked) box.click(); }
        if (ways.some(way => way.sound)) context.senses.soundOff();
        view.refresh();
      }, 'subtle home-card-off');
      controls.append(off, button(context.doc, uiText('管理'), () => context.open('senses')));
      const view: HomeCardView = { element: root, refresh: () => {
        const on = context.senses.on();
        line.textContent = context.senses.line(); off.disabled = !on.length;
      } };
      return view;
    },
  },
  {
    id: 'proactive', order: 30, title: '主动找你说话',
    available: doc => !!doc.getElementById('proactive-talk'),
    build: context => selectCard(context, 'proactive', '主动找你说话', 'proactive-talk'),
  },
  {
    // The appearance choice (follow the system / light / dark, src/settings/theme-setting.ts) is a select made after the page starts; the card is there when its place is.
    id: 'appearance', order: 40, title: '外观',
    available: doc => !!doc.getElementById('theme-setting'),
    build: context => selectCard(context, 'appearance', '外观', 'theme-choice'),
  },
]);

export const cardsFor = (doc: Document): readonly HomeCard[] =>
  HOME_CARDS.filter(card => (!card.needs || editionHas(card.needs)) && (card.available?.(doc) ?? true)).map((card, index) => ({ card, index }))
    .sort((a, b) => a.card.order - b.card.order || a.index - b.index).map(item => item.card);
