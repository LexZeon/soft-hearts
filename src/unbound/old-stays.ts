/**
 * Another model (another character, or the same one made again) is prepared while the one on screen stays; it leaves only when the next is
 * ready (docs/claude/2026-12-24-swap-keeps-her.md). One rule for both windows (window-mode/window-stage.ts, main.ts). There is no next one
 * (its file cannot be read): she stays (docs/claude/2026-12-24-review-c632-swap.md), nobody is left alone with an empty screen.
 */
export const OLD_STAYS_AT_MOST_MS = 12_000; // the same wait her first motions get (window-stage.ts SHOW_ANYWAY_MS)

/**
 * Runs `prepare` with the old one still shown, then fades her out once (`fadeOut`, waited `fadeMs`) before the answer comes back.
 * Too long (`OLD_STAYS_AT_MOST_MS`): she fades while the preparing goes on. Failed: the error is thrown and she is not faded; the caller
 * shows her again (after the long wait she may have left already). Overtaken (`current` false): the newer load has her; nothing is faded.
 */
export async function whileOldStays<T>(fadeOut: () => void, fadeMs: number, current: () => boolean, prepare: () => Promise<T>): Promise<T> {
  let gone: Promise<void> | null = null;
  const leave = () => gone ??= current() ? (fadeOut(), new Promise<void>(resolve => { setTimeout(resolve, fadeMs); })) : Promise.resolve();
  const tooLong = setTimeout(() => { void leave(); }, OLD_STAYS_AT_MOST_MS);
  try { const next = await prepare(); await leave(); return next; }
  finally { clearTimeout(tooLong); }
}
