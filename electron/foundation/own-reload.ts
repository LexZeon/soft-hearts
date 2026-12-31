/**
 * Is this navigation the page loading itself again? `location.reload()` reaches will-navigate like any other navigation, and by then the
 * page's beforeunload has already taken her and the panels apart: refusing it leaves an empty window. The exact same address only.
 * docs/claude/2026-12-25-review-quit.md
 */
export function isOwnReload(target: string, current: string): boolean { return current !== '' && target === current; }
