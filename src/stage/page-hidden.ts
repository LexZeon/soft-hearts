// The companion page tells the host when it is hidden: other windows covering all of her window make it so, which the host cannot see
// (docs/claude/2026-12-22-tray-when-covered.md). Said once at the start (a reloaded page too) and at every change.

export interface HiddenDocument { visibilityState: string; addEventListener(name: 'visibilitychange', listener: () => void): void }

export function tellPageHidden(doc: HiddenDocument, tell: (hidden: boolean) => Promise<unknown>): void {
  const say = () => void tell(doc.visibilityState === 'hidden').catch(() => undefined); // an unheard word leaves the press as it was before
  doc.addEventListener('visibilitychange', say);
  say();
}
