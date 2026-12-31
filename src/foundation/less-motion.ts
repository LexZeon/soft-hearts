// The system's 「减少动态效果」 (prefers-reduced-motion), asked where it is needed: the same answer in the small window and in full screen, which are
// two pages. The browser keeps the answer current, so a change in the system settings counts from the next frame. False where there is no page.
let asked: { readonly matches: boolean } | null = null;
export function lessMotionAsked(): boolean {
  if (!asked && typeof matchMedia === 'function') asked = matchMedia('(prefers-reduced-motion: reduce)');
  return asked?.matches === true;
}
