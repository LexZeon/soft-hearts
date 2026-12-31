// I-082: when each point of a note was heard. A point the rewrite kept word for word keeps its stamp; any other gets the middle of the sound this
// rewrite read (`window`), or of the whole segment.
import type { ListenNote, ListenNoteBody, ListenSegment } from '../../../shared/senses/listen-together';

export function notePointTimes(content: ListenNoteBody, segment: ListenSegment, existing: ListenNote | undefined, now: number, window?: { from: number; to: number }): number[] {
  const upTo = window ? Math.max(window.to, segment.startedAt) : Math.max(segment.lastHeardAt, now);
  const middle = Math.round((Math.max(window?.from ?? segment.startedAt, segment.startedAt) + upTo) / 2);
  return content.points.map(point => {
    const at = existing ? existing.points.indexOf(point) : -1;
    return at >= 0 && existing ? existing.pointTimes?.[at] ?? Math.round((existing.startedAt + existing.endedAt) / 2) : middle;
  });
}
