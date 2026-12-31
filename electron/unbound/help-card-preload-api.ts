/**
 * I-117 over the full screen: the whole API the help card's own window gets (`window.helpCard`). Three things: the card (or that it is gone), one of
 * its two answers, and "this card is drawn, this tall". No Node, no paths, no general invoke.
 */
export const HELP_CARD_CHANNELS = Object.freeze({ show: 'help-card:show', answer: 'help-card:answer', drawn: 'help-card:drawn' } as const);

export interface HelpCardIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (event: unknown, view: unknown, language?: unknown) => void): unknown;
}
export interface HelpCardApi {
  /** The host shows a card or says it is gone. `language` is the interface language ('' when it did not say). */
  onCard(callback: (view: unknown, language: string) => void): void;
  answer(value: { id: string; answer: 'safe' | 'close' }): Promise<unknown>;
  drawn(value: { id: string; height: number }): Promise<unknown>;
}
export const HELP_CARD_API_KEYS = Object.freeze(['onCard', 'answer', 'drawn'] as const);

const cardId = (value: unknown): string => { if (typeof value !== 'string' || !/^card-\d{1,9}$/u.test(value)) throw new TypeError('not a card id'); return value; };

export function createHelpCardApi(ipc: HelpCardIpc): HelpCardApi {
  const api: HelpCardApi = {
    onCard: callback => {
      if (typeof callback !== 'function') throw new TypeError('callback must be a function');
      ipc.on(HELP_CARD_CHANNELS.show, (_event, view, language) => callback(view, typeof language === 'string' ? language.slice(0, 16) : ''));
    },
    answer: async value => {
      if (value?.answer !== 'safe' && value?.answer !== 'close') throw new TypeError('answer is safe or close');
      return ipc.invoke(HELP_CARD_CHANNELS.answer, { id: cardId(value.id), answer: value.answer });
    },
    drawn: async value => {
      if (typeof value?.height !== 'number' || !Number.isFinite(value.height)) throw new TypeError('height is a number');
      return ipc.invoke(HELP_CARD_CHANNELS.drawn, { id: cardId(value.id), height: Math.max(0, Math.min(4_000, Math.round(value.height))) });
    },
  };
  return Object.freeze(api);
}
