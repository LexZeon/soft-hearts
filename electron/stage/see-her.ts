// Can the user see her small window now, what a press should do about it, and what a recovery changed (docs/claude/2026-12-21-page-comes-back.md).
// "Shown" used to mean the saved switch only: with a dead page, a minimized window or a window on a display that went away, the tray said
// 「隐藏桌宠」 and the first press hid a window nobody could see. Pure functions; electron/wiring/stage-window-wiring.ts feeds them.
import type { RecoveryStep } from '../../shared/stage/recovery';
import type { Bounds } from './pet-view'; // no-pet-ok: the existing file names
import { onAnyDisplay } from './pet-restore'; // no-pet-ok: the existing file names

export interface SmallWindowFacts {
  visible: boolean;
  minimized: boolean;
  /** Her page and her stage are there as far as the host knows (electron/foundation/page-life/). */
  pageUp: boolean;
  opacity: number;
  bounds: Bounds;
  /** Every bit of her window is under other windows, as her page says (src/stage/page-hidden.ts). */
  covered?: boolean;
}
/** Fainter than this she cannot be made out. */
const FAINT = 0.2;

/** The user can see her small window: drawn by a living page, not hidden, minimized or wholly under other windows, its middle on a display. */
export function canBeSeen(facts: SmallWindowFacts, areas: readonly Bounds[]): boolean {
  return facts.pageUp && facts.visible && !facts.minimized && !facts.covered && facts.opacity > FAINT && onAnyDisplay(facts.bounds, areas);
}

/**
 * For whatever words itself by `canBeSeen` without a press (the tray): call the answer when something may have changed it; `changed` runs
 * only when it did (a window that moved off every display, a display that went away). `always`: a show or a hide, whose word is written
 * anyway; it still passes through here, or the answer kept from before it would swallow the next change (2026-12-22).
 */
export function whenSeenChanges(seen: () => boolean, changed: () => void): (always?: 'always') => void {
  let last: boolean | null = null;
  return always => { const now = seen(); if (always === 'always' || now !== last) { last = now; changed(); } };
}

/**
 * 显示/隐藏桌宠: hides her only when she can be seen; out on the full screen, or not to be seen, the press brings her. Closing her window
 * (`closing`) says hide, seen or not: behind another window it brought her to the front instead.
 */
export function togglePress(state: { out: boolean; wanted: boolean; seen: boolean; closing?: boolean }): 'show' | 'hide' {
  return !state.out && state.wanted && (state.seen || state.closing) ? 'hide' : 'show';
}

/** Which of the closed steps a recovery to `target` takes from these facts. */
export function recoverySteps(before: SmallWindowFacts & { out: boolean; onTop: boolean; reopened: boolean }, target: Bounds): RecoveryStep[] {
  const steps: RecoveryStep[] = [], { bounds } = before;
  if (before.reopened) steps.push('reopened');
  if (before.out) steps.push('home');
  else if (!before.visible || before.minimized) steps.push('shown');
  if (before.opacity < 1) steps.push('opaque');
  if (Math.abs(bounds.x + bounds.width / 2 - target.x - target.width / 2) > 2 || Math.abs(bounds.y + bounds.height / 2 - target.y - target.height / 2) > 2) steps.push('moved');
  if (Math.abs(bounds.width - target.width) > 2 || Math.abs(bounds.height - target.height) > 2) steps.push('resized');
  if (!before.onTop) steps.push('raised');
  return steps;
}

/** The display the user is looking at: the control window's while they are in it, else the one under the pointer. */
export function lookedAtDisplay<D>(control: { visible: boolean; minimized: boolean; focused: boolean; display: () => D } | null, pointer: () => D): D {
  return control && control.visible && !control.minimized && control.focused ? control.display() : pointer();
}
