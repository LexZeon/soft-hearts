// The real controls page (src/settings/layout.ts renderControls), imported instead of cut out of the source text,
// so a new field or helper in the layout never breaks a test that only wants the page's HTML.
// CSS imports are stubbed the same way as tests/helpers/i259-small-window.ts.
import { registerHooks } from 'node:module';

registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });
const { renderControls } = await import('../../src/settings/layout');

/** The full HTML of the real controls page, in whatever interface language is set right now (setUiLanguage from shared/foundation/ui-language). */
export function renderControlsHtml(): string {
  const app = { innerHTML: '' };
  renderControls(app as unknown as HTMLElement);
  return app.innerHTML;
}
