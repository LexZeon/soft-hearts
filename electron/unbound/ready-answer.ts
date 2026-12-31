/**
 * Her page's ready report, taken by the host (moved out of electron/unbound/host.ts, 2026-12-25). It says she loaded and how tall and how wide she is.
 * Not waited for: another model stands on her screen, only her measures change. Waited for (her entry): her start becomes her exact place; when, with her
 * real measures and whoever else came out while she loaded, she would stand before or behind somebody (company/side-by-side.ts), the answer carries
 * where she stands instead. Nothing of her is shown yet: the page stands her there and reports once more, and only then her window opens (a page that
 * does not answer again holds nothing up: `againMs`).
 */
import type { UnboundReady } from '../../shared/unbound/scene';
import type { Placement } from '../../shared/unbound/world';
import type { HerPlace } from './her-place';

export const READY_AGAIN_MS = 1_500;
export interface ReadyLinks {
  /** The report could not be used for the scene she was sent: the next scene goes out whatever it says. */
  forget(): void;
  /** Her placement changed: her world and her scene follow. */
  placed(at: Placement): void;
}
export function takeReady(ready: UnboundReady, wait: { resolve(value: UnboundReady): void } | null, her: HerPlace, links: ReadyLinks, againMs = READY_AGAIN_MS): Placement | undefined {
  if (!wait) { her.changed(ready); if (!ready.ok) links.forget(); return undefined; }
  her.measured(ready);
  if (her.ready(ready.modelHeightM)) links.placed({ ...her.placement! });
  if (!ready.ok || !her.moved) { wait.resolve(ready); return undefined; }
  setTimeout(() => wait.resolve(ready), againMs).unref?.();
  return { ...her.moved };
}
