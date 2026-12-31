/**
 * The focus a page takes when it opens (src/wiring/settings-wiring.ts showControlLocation). Until somebody has touched this window the page
 * opened by itself, and the browser would mark that focus as if a key had brought it there: a red edge at the chat for somebody who only
 * looks. After the first click or key the browser tells the two apart by itself, so a page opened with the keyboard keeps its mark.
 */
export function focusOpened(target: Pick<HTMLElement, 'focus'>, touched = globalThis.navigator?.userActivation?.hasBeenActive ?? true): void {
  const how: FocusOptions & { focusVisible?: boolean } = touched ? { preventScroll: true } : { preventScroll: true, focusVisible: false };
  target.focus(how);
}
