// I-026: the developer part of 「模型与动作」 (track coverage, track comparison, and the buttons under each motion
// pack) is put away behind one line. Nothing is removed: the line opens it, and whether it was opened is remembered in this window's
// local storage. The buttons under each pack are hidden by src/settings/readable.css while this line is closed.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: { '开发者工具：结构覆盖与轨道比较': 'Developer tools: track coverage and comparison', '（正在按轨道筛选）': ' (a track filter is on)' },
  'zh-CN': {},
});

export const DEV_TOOLS_KEY = 'soft-hearts.motion-dev-tools.v1';

interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; }

/** The window's local storage, or nothing (a test, a storage that throws): then the line simply starts closed. */
function windowStore(): Store | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

const title = (filtering: boolean): string => uiText('开发者工具：结构覆盖与轨道比较') + (filtering ? uiText('（正在按轨道筛选）') : '');

/** A track filter stays in force while the line is closed, so the line says so: otherwise the shorter lists have no visible reason. */
export function markFiltering(details: HTMLElement | null, filtering: boolean): void {
  const summary = details?.firstElementChild;
  if (summary) summary.textContent = title(filtering);
}

export function developerTools(content: HTMLElement, store: Store | null = windowStore()): HTMLElement {
  const details = document.createElement('details');
  details.className = 'motion-dev-tools';
  try { details.open = store?.getItem(DEV_TOOLS_KEY) === 'open'; } catch { details.open = false; }
  details.ontoggle = () => { try { store?.setItem(DEV_TOOLS_KEY, details.open ? 'open' : 'closed'); } catch { /* not remembered */ } };
  const summary = document.createElement('summary');
  summary.textContent = title(false);
  details.append(summary, content);
  return details;
}
