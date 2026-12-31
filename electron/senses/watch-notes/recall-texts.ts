// I-049 step 2: the texts a keyword match shows, found by the id the keyword record is filed under. Listen notes are read from the
// listen core (memory); watch notes (descriptions and summaries) are held here per character, loaded once from disk and added as
// they are written. A local read: nothing is awaited on a turn. Gone notes (deleted, forgotten) find nothing. Whether her notes were read
// from the disk is its own fact: a table with one new note in it is not "all of them" (docs/claude/2026-12-27-promises.md, third round).

import type { RecallTextPort } from '../../memory';
import { watchNoteKeywordId, type WatchNote, type WatchNotesStore } from './store';

export class RecallTexts implements RecallTextPort {
  private readonly watch = new Map<string, Map<string, string>>();
  private readonly loading = new Map<string, Promise<void>>();
  /** The characters whose notes on the disk are all in `watch`. */
  private readonly read = new Set<string>();
  /** Notes that went for good (keyword ids): neither a read begun before nor a write that ends late brings one back. */
  private readonly out = new Set<string>();

  constructor(
    private readonly listen: { readNote(id: string): { gist: string; points: readonly string[]; characterId: string } | null },
    private readonly notes: Pick<WatchNotesStore, 'list'> & Partial<Pick<WatchNotesStore, 'opened'>>,
  ) {}

  /** The character's watch notes are loaded (once). Never throws. */
  ensure(characterId: string | null): Promise<void> {
    if (!characterId || this.read.has(characterId)) return Promise.resolve();
    let pending = this.loading.get(characterId);
    if (!pending) {
      const mine: Promise<void> = (this.notes.opened?.(characterId) ?? this.notes.list(characterId)).then(list => {
        if (!list || this.loading.get(characterId) !== mine) return; // could not be opened: read again at the next turn; or all of hers were forgotten meanwhile
        const map = this.watch.get(characterId) ?? new Map<string, string>();
        for (const note of list) { const id = watchNoteKeywordId(note.id); if (!map.has(id) && !this.out.has(id)) map.set(id, note.text); }
        this.watch.set(characterId, map); this.read.add(characterId);
      }).catch(() => undefined).finally(() => { if (this.loading.get(characterId) === mine) this.loading.delete(characterId); });
      this.loading.set(characterId, mine);
      pending = mine;
    }
    return pending;
  }

  added(characterId: string, note: Pick<WatchNote, 'id' | 'text'>): void {
    if (this.out.has(watchNoteKeywordId(note.id))) return;
    let map = this.watch.get(characterId);
    if (!map) { map = new Map(); this.watch.set(characterId, map); }
    map.set(watchNoteKeywordId(note.id), note.text);
  }
  /** Moves whenever watch notes were forgotten: a turn composed earlier asks `still` before it goes out. */
  epoch = 0;
  forget(characterId: string): void { this.watch.delete(characterId); this.read.delete(characterId); this.loading.delete(characterId); this.epoch++; }
  /** These went for good (a summary written from words that were somebody just talking); her other notes stay as they are. */
  gone(characterId: string, ids: readonly string[]): void {
    for (const id of ids.map(watchNoteKeywordId)) { this.out.add(id); this.watch.get(characterId)?.delete(id); }
    this.epoch++;
  }

  text(characterId: string, noteId: string, source: 'listen' | 'watch'): string | null {
    if (source === 'watch') return this.watch.get(characterId)?.get(noteId) ?? null;
    const note = this.listen.readNote(noteId);
    return note && note.characterId === characterId ? [note.gist, ...note.points].filter(Boolean).join('；') : null;
  }
}
