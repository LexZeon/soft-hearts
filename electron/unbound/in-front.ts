/**
 * What stays in front of her in full screen (the help card's own window, ./help-card-window.ts; docs/claude/2026-12-26-help-card-in-front.md).
 * Windows on top of everything stand in the order they last came up. So each time one of hers comes up (she goes out, a full-screen game comes
 * to the front, another one joins her) this comes up after it; otherwise she stands before the numbers.
 */
let inFront: (() => void) | null = null;
export function keepInFrontOfHer(comeUp: () => void): void { inFront = comeUp; }
export function herWindowCameUp(): void { try { inFront?.(); } catch (error) { console.error(error); } }
