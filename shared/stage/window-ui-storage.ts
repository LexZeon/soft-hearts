/**
 * The small window's page storage. I-259 / I-264 part C: the small window's interface B 「上看下说」 is the default and only interface,
 * and nothing chooses it any more (owner; the old interface is kept by git:
 * tag ui-before-rewrite-2026-11-29). The seven development switches that used to pick the steps are gone (docs/claude/2026-11-30-old-window-ui-removed.md).
 *
 * A profile that saved the old developer section's values (the page-storage key 'soft-hearts.window-ui.v1', probably "all off") keeps them where
 * they are: nothing reads, writes or clears that key any more, so it can never turn the new interface off.
 *
 * What stays here is the page's own storage, which other small-window settings still use (the talk bar's 「第一次用」 marker).
 */

/** The part of Storage the small window's settings need. */
export type WindowUiStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The page's own storage, or null where it cannot be had. Never throws. */
export function windowUiStorage(): WindowUiStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
