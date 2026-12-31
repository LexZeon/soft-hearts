/**
 * I-117 over the full screen (electron/unbound/help-card-window.ts): the very same help card the two windows show (src/safety/SafetyCard.ts), in a
 * window of its own. It says when it is drawn and how tall it is, and passes on the two answers; the host decides everything else.
 */
import type { HelpCardApi } from '../../electron/unbound/help-card-preload-api';
import { SafetyCard } from '../safety';
import { isUiLanguage } from '../../shared/foundation/ui-languages';
import type { SafetyCardView } from '../../shared/safety';
import { setUiLanguage } from '../foundation/ui-language';

const api = (window as unknown as { helpCard?: HelpCardApi }).helpCard;
if (api) {
  let sizes: ResizeObserver | null = null;
  new SafetyCard(document, {
    changed: callback => {
      api.onCard((view, language) => {
        if (isUiLanguage(language)) { setUiLanguage(language); document.documentElement.lang = language; }
        callback(view as SafetyCardView);
      });
      return () => {};
    },
    get: () => new Promise(() => {}), // the host sends the card once the page has loaded
    answer: value => api.answer(value) as Promise<SafetyCardView>,
    drawn: (id, node) => {
      // The height of the whole card, also while the window is shorter and its middle scrolls; 20: the margin around it, where its shadow is; 1: the part of a pixel the whole numbers drop (else a scrollbar).
      const body = node.querySelector('.safety-card-body')!;
      // Answered, the card is taken out of the page, which counts as a change of size: nothing to tell any more, the window goes with it (T-2054).
      const tell = () => { if (node.isConnected) void api.drawn({ id, height: node.offsetHeight + body.scrollHeight - body.clientHeight + 21 }).catch(() => {}); };
      sizes?.disconnect();
      sizes = new ResizeObserver(tell); // tells at once, and again when the other regions are unfolded (which may leave the card's own size as it is)
      for (const part of [node, ...body.children]) sizes.observe(part);
    },
  }, 'help');
}
