// The heard lines and the notes that had to be taken back in this run (they were somebody just talking, known only later: electron/senses/listen-together/
// kept-pieces.ts), so that a copy put away before that was known (the recycle bin, electron/memory/recycle/listen-taken.ts) loses them too and what comes back never
// has them. Times and ids only, no words; memory only. Pure.
import type { ListenNote, ListenSegment } from './listen-together';

const KEEP = 20_000;

/** The deleted-marks that go with these segments and notes (a forget leaves them, putting back takes them away), in one fixed order: what is compared by them later must be able to be equal. */
export function listenMarks(segments: readonly Pick<ListenSegment, 'id'>[], notes: readonly Pick<ListenNote, 'id' | 'segmentId'>[]): string[] {
  return [...new Set([...notes.map(note => note.id), ...[...segments.map(one => one.id), ...notes.map(note => note.segmentId)].map(id => `ln-${id}`)])];
}

export class TakenLines {
  private readonly lines = new Map<string, Set<number>>();
  private readonly notes = new Map<string, number>();
  private readonly watched = new Set<string>();

  add(characterId: string, ats: readonly number[], noteId: string | null, now: number): void {
    const mine = this.lines.get(characterId) ?? new Set<number>(); this.lines.set(characterId, mine);
    for (const at of ats) { mine.add(at); if (mine.size > KEEP) mine.delete(mine.values().next().value!); }
    if (noteId) this.notes.set(noteId, now);
  }
  /** Summaries of what was watched that were written from them (electron/senses/watch-notes/session.ts takeHeard). */
  addWatched(ids: readonly string[]): void { for (const id of ids) this.watched.add(id); }

  /** The segment without the lines taken back: itself when it has none, null when it had nothing else. */
  segment(segment: ListenSegment): ListenSegment | null {
    const mine = this.lines.get(segment.characterId);
    if (!mine || !Array.isArray(segment.pieces) || !segment.pieces.some(piece => mine.has(piece.at))) return segment;
    const pieces = segment.pieces.filter(piece => !mine.has(piece.at));
    return pieces.length ? { ...segment, pieces } : null;
  }
  /** A note written from them. One written again since, from what was left, is another one. */
  note(note: Pick<ListenNote, 'id' | 'updatedAt'>): boolean { return (this.notes.get(note.id) ?? -Infinity) >= note.updatedAt; }
  noteId(id: string): boolean { return this.notes.has(id); }
  watch(id: string): boolean { return this.watched.has(id); }
}
