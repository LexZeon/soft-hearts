// 她的一天 (I-287 step 1, the page): tells the open control window when her day changed, so the page shows the new thing without being asked again. It reads what the
// host already holds in memory (herDayPage writes nothing and reads no disk) and sends the page only when something the page shows is different; the time bar
// is looked at once a minute, not every second. The clock ticks it (electron/wiring/memory-her-day-wiring.ts); nothing runs while no window is open on it.
import type { HerDayPageView } from '../../../shared/memory/her-day/page-view';

export interface PageWatchOptions {
  /** The control window is open and in view: nothing is read or sent otherwise. */
  visible(): boolean;
  /** The character the page follows (the one shown), or null. */
  characterId(): string | null;
  read(characterId: string): HerDayPageView;
  send(view: HerDayPageView): void;
  now?(): number;
}

/** What makes two views "the same page": everything but the exact end of the time bar (the bar is compared by its blocks, and checked once a minute). */
export function pageFingerprint(view: HerDayPageView, now: number): string {
  const page = view.page;
  return JSON.stringify([view.shown, view.limits, view.shown ? Math.floor(now / 60_000) : 0, page && { ...page, today: { date: page.today.date, blocks: page.today.blocks.map(b => [b.id, b.kind]), holes: page.today.holes.length } }]);
}

export function createPageWatch(options: PageWatchOptions): { tick(): void } {
  const now = options.now ?? Date.now;
  let last: string | null = null;
  return {
    tick(): void {
      try {
        if (!options.visible()) { last = null; return; }
        const id = options.characterId();
        if (id === null) return;
        const view = options.read(id), print = pageFingerprint(view, now());
        if (print === last) return;
        last = print;
        options.send(view);
      } catch { /* a page that cannot be read is not sent; the clock goes on */ }
    },
  };
}
