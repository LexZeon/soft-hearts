/**
 * The full-screen page's interface language (2026-12-22, docs/claude/2026-12-22-control-window-leftovers.md). The page was never told it,
 * so the game buttons and her picture card stayed Chinese in the English interface. The host puts the running language in the page's
 * address (electron/unbound/window.ts) and this module sets it as it is imported, before the page builds its buttons. The language of a
 * running app does not change: a new choice counts from the next start, out here as in every other window.
 */
import { isUiLanguage } from '../../shared/foundation/ui-languages';
import { setPageLanguage, uiText } from '../foundation/ui-language';

export function takePageLanguage(search: string, root: { lang: string } | null): void {
  const language = new URLSearchParams(search).get('lang');
  if (!isUiLanguage(language)) return;
  setPageLanguage(language);
  if (root) root.lang = language;
}

/** The line the host shows when she could not come out. */
export function notAppeared(error: unknown): string {
  return uiText('她没能出现：{0}', uiText(error instanceof Error ? error.message : String(error))).slice(0, 300);
}

takePageLanguage(typeof location === 'undefined' ? '' : location.search, typeof document === 'undefined' ? null : document.documentElement);
