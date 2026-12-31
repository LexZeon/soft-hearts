// 她的一天 (I-287 step 1i, docs/claude/2026-12-10-i287-step1i-switch-page-model.md): "重新开始" for one of her files that cannot be read. Never on its own:
// only when the user clicks it on the page, and only through the bin (electron/memory/recycle/her-day-items-wiring.ts takes the file as it is first, byte for byte,
// then this runs; finding it back puts those bytes back). What it does to each file:
//  - days (damaged or too large): the file goes, her days start empty; the world page in its own file is not touched.
//  - world (damaged or too large): the file goes, she has no page; the next quiet moment writes one from her card (world-writer.ts), the user's own items
//    and list went with the old file and come back only by finding it back.
//  - ledger (too large, or the disk refused to read it): the file goes and her time bar starts again. The time it knew is not known any more, and the
//    rule for that is the one for every ledger: what it does not know is a hole (timeline.ts reads the time before its first record as unknown;
//    what she wrote in her days stays as it was written). A damaged ledger is not offered: it already reads as empty and the next write replaces it
//    (store.ts; only times are in it, no words of hers or yours), so her day does not stop for it.
//  - settings (damaged or too large): the file is written fresh with her day OFF, from now: while the file could not be read she was off, and it is
//    the user who turns her back on (then the whole stretch is a hole, from what her ledger last knew).
// A newer app's file is never started over (refused 'newer': update the app instead). Refused 'off' while the shared gate is closed (master switch,
// 「允许记录」): a fresh switch file would be a write. Her own switch being off does not refuse it (it is how the user mends a switch file).
import type { HerDayCore } from './core';
import { refused, type Saved } from './outcomes';
import type { HerDayFileKind } from './store';

const validId = (id: unknown): id is string => typeof id === 'string' && id.trim() !== '' && id.length <= 256 && !id.includes('\0');

/** Starts one of her unreadable files over (see above). `unchanged`: the file reads fine now (nothing to start over). */
export function startOver(core: HerDayCore, characterId: string, kind: HerDayFileKind): Promise<Saved<HerDayFileKind>> {
  return core.exclusive(async () => {
    if (!core.enabled()) return refused('off');
    if (!validId(characterId) || !core.options.characterExists(characterId)) return refused('no-card');
    const outcome = await core.store.startOver(characterId, kind, Math.floor(core.now()));
    if (outcome === 'off' || outcome === 'newer' || outcome === 'unchanged' || outcome === 'blocked') return refused(outcome);
    return { ok: true, value: kind, stored: outcome === 'stored' };
  });
}
