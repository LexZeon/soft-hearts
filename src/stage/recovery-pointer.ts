// The companion's page could not build its stage (no WebGL): the ordinary pointer wiring never ran, and with click-through on every click went past
// 「重试」 to the window behind. Here the page's own buttons take the mouse again; the missing stage claims no pixel, and the saved
// click-through choice stays as it is. Gone with the page.
import { installPetPointerPassthrough } from './pointer-passthrough'; // no-pet-ok: existing name

export function recoveryPointer(view: Window, stageRoot: HTMLElement | null, request: (receive: boolean) => Promise<boolean>): void {
  const { document } = view;
  const pointer = installPetPointerPassthrough({ // no-pet-ok: existing name
    document, stageRoot: stageRoot ?? document.createElement('div'), probe: async () => null,
    enabled: () => !document.hidden, holds: () => false, request,
  });
  view.addEventListener('pagehide', () => pointer.dispose(), { once: true });
}
