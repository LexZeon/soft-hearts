// I-144b: 「清除她记得的歌」 (the control window) and the agent channel's clear_song_memory go through the bin. No Electron import.
import type { RecycleHost, RecycleStores } from '../recycle-wiring';
import { takeSongs } from './items-wiring';

/**
 * Same shape as the channel's song bridge. The undo it offers finds the entry back; once the entry was found back or its time was over it says
 * so (the bin's own words) instead of ending as if it had put something back (docs/claude/2026-12-25-bin-left.md, 1).
 */
export function songsThroughBin(recycle: () => RecycleHost | null, stores: () => RecycleStores, characterId: () => string):
  { count(): Promise<number>; clear(): Promise<{ count: number; restore(): Promise<void> }> } {
  return {
    count: async () => { const songs = stores().songs, id = characterId(); return songs && id ? songs.count(id) : 0; },
    clear: async () => {
      const host = recycle(), s = stores(), songs = s.songs, id = characterId();
      if (!host || !songs || !id) throw new Error('回收站还没准备好，她记得的歌没有清除，稍后再试。');
      let entryId: string | null = null;
      const outcome = await host.recycled(() => takeSongs(s, id), () => songs.clear(id), result => result.count > 0, entry => { entryId = entry.id; });
      return { count: outcome.count, restore: async () => { await host.restore(entryId); } };
    },
  };
}
