// 关掉不等于删掉: the picture a new sticker takes the place of goes into the recycle
// bin, and comes back into its place from there (what is there by then goes into a new entry first). Kept whole in the entry (the PNG as base64).
// Named -wiring like her-day-items-wiring.ts: it takes its types from the bin's wiring. No Electron import.
import type { SavedSticker, StickerKeep } from '../../cards';
import type { RecycleHost, RecycleStores } from '../recycle-wiring';
import type { ItemRestore, ItemTake } from './items-wiring';

const stickerTake = (sticker: SavedSticker, png: Uint8Array, label: string): ItemTake => ({ kind: 'sticker', characterId: sticker.binding.characterId, count: 1,
  label, data: { kind: 'sticker', sticker, png: Buffer.from(png).toString('base64') } });

/** The sticker store's keeper: the replaced picture goes through the bin (`recycled`: RecycleHost.recycled, which refuses while the bin is not ready). */
export function stickerKeeper(recycled: (take: () => ItemTake, remove: () => Promise<void>) => Promise<void>): StickerKeep {
  return (replaced, png, commit) => recycled(() => stickerTake(replaced, png, '换下来的一张表情贴图'), commit);
}

export const STICKER_ITEM_RESTORERS: { readonly sticker: ItemRestore } = {
  sticker: async (summary, data, context) => {
    const stickers = (context.stores as RecycleStores).stickers;
    if (!stickers?.restore) throw new Error('角色贴图还没准备好，回收站里还留着，稍后再试。');
    if (typeof data.png !== 'string') throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    let replaced: Awaited<ReturnType<RecycleHost['restore']>>['replaced'] = null;
    await stickers.restore(data.sticker, Buffer.from(data.png, 'base64'), async (current, png) => {
      replaced = await context.keep({ ...stickerTake(current, png, '找回时换下来的表情贴图'), characterId: summary.characterId });
    });
    return replaced;
  },
};
