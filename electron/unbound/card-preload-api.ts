/**
 * I-159 C: the whole API the card beside her gets (`window.unboundCard`). Three things only: one tap on a button of the card it was
 * shown, "here is a card (or its update)", and where its boxes are drawn (numbers only). No Node, no paths, no general invoke.
 */
export const UNBOUND_CARD_CHANNELS = Object.freeze({
  choose: 'unbound:card-choose',
  show: 'unbound:card-show',
  drawn: 'unbound:card-drawn',
} as const);

export interface UnboundCardIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, listener: (event: unknown, card: unknown, language?: unknown) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, card: unknown, language?: unknown, near?: unknown) => void): unknown;
}
export interface UnboundCardApi {
  /** A tap: the host answers with the card's new state (or null: nothing live to tap). */
  choose(request: { proposalId: string; choiceId: string }): Promise<unknown>;
  /** The host shows a card or updates it. `language` is the interface language ('' when it did not say); `near` the end of the window next to her. */
  onCard(callback: (card: unknown, language: string, near: 'start' | 'center' | 'end') => void): () => void;
  /** The boxes now drawn, in this window's pixels: the rest of the window passes clicks through. */
  drawn(report: { rects: { x: number; y: number; width: number; height: number }[] }): Promise<unknown>;
}
export const UNBOUND_CARD_API_KEYS = Object.freeze(['choose', 'drawn', 'onCard'] as const);

export function createUnboundCardApi(ipc: UnboundCardIpc): UnboundCardApi {
  const api: UnboundCardApi = {
    choose: request => {
      const raw = request as { proposalId?: unknown; choiceId?: unknown } | null;
      if (!raw || typeof raw.proposalId !== 'string' || typeof raw.choiceId !== 'string') return Promise.reject(new TypeError('choose takes a proposal id and a choice id'));
      return ipc.invoke(UNBOUND_CARD_CHANNELS.choose, { proposalId: raw.proposalId.slice(0, 120), choiceId: raw.choiceId.slice(0, 20) });
    },
    onCard: callback => {
      if (typeof callback !== 'function') throw new TypeError('callback must be a function');
      const listener = (_event: unknown, card: unknown, language?: unknown, near?: unknown) => callback(card, typeof language === 'string' ? language.slice(0, 16) : '', near === 'end' || near === 'center' ? near : 'start');
      ipc.on(UNBOUND_CARD_CHANNELS.show, listener);
      return () => { ipc.removeListener(UNBOUND_CARD_CHANNELS.show, listener); };
    },
    drawn: report => {
      const rects = (report as { rects?: unknown } | null)?.rects;
      if (!Array.isArray(rects)) return Promise.reject(new TypeError('drawn takes a list of boxes'));
      return ipc.invoke(UNBOUND_CARD_CHANNELS.drawn, { rects: rects.slice(0, 4).map(r => ({ x: Number(r?.x), y: Number(r?.y), width: Number(r?.width), height: Number(r?.height) })) });
    },
  };
  return Object.freeze(api);
}
