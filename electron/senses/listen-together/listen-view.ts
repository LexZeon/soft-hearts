// What the control window shows of the listen-together file (counts and her notes, never the words). Pure.
import { noteView, type ListenNote, type ListenTogetherView } from '../../../shared/senses/listen-together';
import type { ListenFile } from './core-deps';

export function listenView(file: ListenFile, hers: readonly ListenNote[], lately: boolean, limit: number): ListenTogetherView {
  const segments = file.segments, notes = [...hers].sort((a, b) => b.endedAt - a.endedAt);
  return { raw: { segments: segments.length, characters: segments.reduce((sum, s) => sum + s.pieces.reduce((n, p) => n + p.text.length, 0), 0),
    oldestAt: segments.length ? Math.min(...segments.map(s => s.startedAt)) : null, ...(lately ? { lately: true as const } : {}) }, notes: notes.slice(0, limit).map(noteView), total: notes.length };
}
