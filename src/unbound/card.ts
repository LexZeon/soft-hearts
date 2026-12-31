/**
 * I-159 C: the card beside her (electron/unbound/card-window.ts). The very same card the control window's chat shows (src/brain/
 * ChatSettingCard.ts renders it; text only through textContent), with a tap going to the host through window.unboundCard
 * (electron/unbound/card-preload-api.ts) and nowhere else. The host decides what is live; this page only draws and forwards.
 */
import type { UnboundCardApi } from '../../electron/unbound/card-preload-api';
import { ChatSettingCards } from '../brain';
import { TakeMeThereOffers } from '../initiative';
import { isUiLanguage } from '../../shared/foundation/ui-languages';
import { setUiLanguage } from '../foundation/ui-language';

const api = (window as unknown as { unboundCard?: UnboundCardApi }).unboundCard;
const container = document.getElementById('cards') as HTMLDivElement;
const cards = new ChatSettingCards({
  choose: request => (api ? api.choose(request) as Promise<never> : Promise.resolve(null)),
  container: () => container,
  settledLifetimeMs: 4_000, // the host hides the window a little after (electron/unbound/card-surface.ts CARD_SETTLED_MS)
});
// 「带我去」 beside her: the same button as in the chat. The host opens the destination it offered; the page only says "this one was tapped".
const places = new TakeMeThereOffers({
  go: async request => !!api && await api.choose({ proposalId: request.offerId, choiceId: 'go' }) === true,
  container: () => container,
});
// What is on the window now, for the host to cut the window to it: told after each card, and when a box leaves or changes size.
const tellDrawn = () => void api?.drawn({ rects: [...container.querySelectorAll('.chat-setting-card, .take-me-there__button')].map(node => {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
}) });
const sizes = new ResizeObserver(tellDrawn);
sizes.observe(container);
new MutationObserver(() => { for (const node of container.querySelectorAll('.chat-setting-card, .take-me-there__button')) sizes.observe(node); tellDrawn(); })
  .observe(container, { childList: true, subtree: true, characterData: true });
api?.onCard((card, language, near) => {
  if (isUiLanguage(language)) { setUiLanguage(language); document.documentElement.lang = language; }
  container.dataset.near = near;
  // One thing beside her at a time: whichever the host sent last (electron/unbound/card-surface.ts decides).
  if ((card as { kind?: unknown } | null)?.kind === 'take-me-there') { cards.clear(); places.present(card); } else { places.clear(); cards.present(card); }
  tellDrawn(); // the same card sent again changes nothing on the page, and the window may be whole again
});
