/**
 * I-259 (docs/claude/2026-11-28-i259-round1.md): the development switches of the small window's new interface B 「上看下说」.
 * One per step, default off; with all of them off the small window is exactly what it was. They live in the control window's
 * developer section (src/settings/window-ui-panel.ts, shown only in a development build) and are stored in this profile's page storage
 * (localStorage, like the personal-feel strength: src/unbound/window-mode/window-style.ts), which the small window reads once, when it draws
 * itself. A change applies at the next start of the app: a step changes how the page is built, and a reload of the small window from inside the
 * page is cancelled in this app (found 2026-11-28 in the real window: navigation starts and stops without committing), so nothing reloads it.
 *
 * Order and what depends on what (a switch whose earlier step is off does nothing, and the panel says so):
 *   registry  : step 0, the controls are drawn from one table (src/stage/window-controls/registry.ts); the look does not change
 *   bottomBar : step 1, phone / talk box / send or stop on one line, the status inside the talk box   (needs registry)
 *   senseBar  : step 2, camera, screen, watch together, listen at the top right with an "on" dot       (needs registry)
 *   moreMenu  : step 3, 「更多」 panel and 「收起这排按钮」                                              (needs senseBar)
 *   slimPanels: step 4, the camera, screen-sharing, listen-together, profile and full-reply panels rise from above the talk bar,
 *               at most a third of the window high, Esc closes the open one, one at a time           (needs moreMenu)
 *   hintAbove : step 5, the call's hint sits just above the talk bar on a solid dark background        (needs bottomBar)
 *   narrowFold: step 6, a strip too narrow for its keys folds the less important ones into 「更多」      (needs moreMenu)
 * Anything unreadable (private storage, a broken value) reads as all off. Never throws.
 */
export const WINDOW_UI_KEY = 'soft-hearts.window-ui.v1';

export type WindowUiStep = 'registry' | 'bottomBar' | 'senseBar' | 'moreMenu' | 'slimPanels' | 'hintAbove' | 'narrowFold';
export type WindowUiSwitches = Readonly<Record<WindowUiStep, boolean>>;

export const WINDOW_UI_STEPS: readonly WindowUiStep[] = Object.freeze(['registry', 'bottomBar', 'senseBar', 'moreMenu', 'slimPanels', 'hintAbove', 'narrowFold'] as const);
/** The step that must be on first (null: none). */
export const WINDOW_UI_NEEDS: Readonly<Record<WindowUiStep, WindowUiStep | null>> = Object.freeze({
  registry: null, bottomBar: 'registry', senseBar: 'registry', moreMenu: 'senseBar', slimPanels: 'moreMenu', hintAbove: 'bottomBar', narrowFold: 'moreMenu',
});
export const WINDOW_UI_ALL_OFF: WindowUiSwitches = Object.freeze({ registry: false, bottomBar: false, senseBar: false, moreMenu: false, slimPanels: false, hintAbove: false, narrowFold: false });

/** The part of Storage this needs (tests pass a Map-backed one). */
export type WindowUiStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** What was ticked, as stored (`{"senseBar":true}`), before the dependencies are applied. */
export function parseWindowUi(raw: unknown): WindowUiSwitches {
  if (typeof raw !== 'string' || raw.length > 400) return WINDOW_UI_ALL_OFF;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object') return WINDOW_UI_ALL_OFF;
    const record = value as Record<string, unknown>;
    return Object.freeze(Object.fromEntries(WINDOW_UI_STEPS.map(step => [step, record[step] === true])) as Record<WindowUiStep, boolean>);
  } catch { return WINDOW_UI_ALL_OFF; }
}

/** What actually applies: a step counts only while the step it needs counts. */
export function effectiveWindowUi(chosen: WindowUiSwitches): WindowUiSwitches {
  const result: Record<WindowUiStep, boolean> = { ...WINDOW_UI_ALL_OFF };
  for (const step of WINDOW_UI_STEPS) {
    const needs = WINDOW_UI_NEEDS[step];
    result[step] = chosen[step] && (needs === null || result[needs]);
  }
  return Object.freeze(result);
}

export function readWindowUi(storage: WindowUiStorage | null | undefined): WindowUiSwitches {
  try { return parseWindowUi(storage?.getItem(WINDOW_UI_KEY) ?? null); } catch { return WINDOW_UI_ALL_OFF; }
}

/** The page's own storage, or null where it cannot be had. */
export function windowUiStorage(): WindowUiStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Saves what was ticked; false when the storage refused (the panel then shows what is really stored). */
export function writeWindowUi(storage: WindowUiStorage | null | undefined, chosen: WindowUiSwitches): boolean {
  if (!storage) return false;
  try { storage.setItem(WINDOW_UI_KEY, JSON.stringify(chosen)); return true; } catch { return false; }
}
