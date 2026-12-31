// Which heard pieces may leave memory (the file, a note, a summary, a line she says by herself), judged by when they were RECORDED, not by when the
// recognizer gave them back (docs/claude/2026-12-27-promises.md, second round).
//
// The kind of the sound (shared/senses/listen-kind.ts) is known late: it has to win for about 8 s before it is taken, and then it says since when. So a
// call that began during a show is still called a show for its first seconds. Two rules follow:
//  - a stretch once said to be talk stays talk: a piece recorded in it is talk whenever its words come;
//  - a piece that was put into a show or a song waits here ("loose") until the kind can no longer be taken back over it. Only then may it leave.

import type { ListenKind, ListenKindView } from '../../../shared/senses/listen-kind';
import type { ListenPiece, ListenSegment } from '../../../shared/senses/listen-together';
import { TakenLines } from '../../../shared/senses/listen-taken';
import { LISTEN_TAKEN_BACK_WITHIN_MS } from '../listen-kind-source';
import type { ListenFile } from './core-deps';

/** As long as the kind can still be taken back over a piece on the ordinary road: it goes by the kind's own numbers. */
export const SETTLE_MS = LISTEN_TAKEN_BACK_WITHIN_MS;
const KEEP_SPANS = 400;
/** A segment that ended waits this long for its last pieces before it is noted without them (the undecided words' own time, LISTEN_LIMITS.pendingMs). */
const LATE_MS = 90_000;

interface Span { from: number; kind: ListenKind }
export interface Talk { from: number; to: number }

interface Taken { segment: ListenSegment; pieces: ListenPiece[]; first: number; noted: boolean; whole: boolean }
/** What a segment had when it left the file (cleared, forgotten, one too many), without its words: a note or a summary may have been written from it. */
type Left = Pick<ListenSegment, 'id' | 'characterId' | 'startedAt' | 'notedUpTo'> & { pieces: Pick<ListenPiece, 'at' | 'end'>[] };
const KEEP_LEFT = 400;

export class KeptPieces {
  private spans: Span[] = [];
  private talks: Talk[] = [];
  private readAt = -Infinity;
  private revision: number | null = null;
  private known = false;
  private readonly loose = new Set<ListenPiece>();
  private readonly late = new Map<string, number>();
  private gone: Left[] = [];
  /** What was taken back in this run: a copy of it put away before is cleaned by this (shared/senses/listen-taken.ts). */
  readonly taken = new TakenLines();

  /** The kind could be read just now. When it cannot, nothing is decided: not "still a show". */
  get readable(): boolean { return this.known; }

  /**
   * One look at the kind (every second and at every piece). `fresh`: a view not seen before; null: it could not be read. Returns the stretch now known
   * to be talk, if this look says so: what was put into a show or a song in it has to come out (takeTalk).
   */
  read(view: ListenKindView | null, now: number, fresh: boolean): Talk | null {
    this.known = !!view;
    if (!view) return null;
    const lastRead = this.readAt, missed = this.revision !== null && view.revision > this.revision + 1;
    this.readAt = now; this.revision = view.revision;
    if (!fresh) return null;
    let since = Number.isFinite(view.since) && view.since > 0 ? Math.min(view.since, now) : now;
    const open = this.talks.at(-1), before = this.spans.at(-1);
    // Undecided right before it turned out to be talk: talk too (what waited outside a show is treated the same, ListenTogetherCore.place).
    if (view.kind === 'talk') for (const span of [...this.spans].reverse()) if (span.from < since) { if (span.kind !== 'unsure') break; since = span.from; }
    let talk: Talk | null = view.kind === 'talk' ? { from: since, to: Infinity } : null;
    if (missed && !(before?.kind === view.kind && before.from === since)) { // the kind changed more than once while nobody looked: what it was in between is not known, so it counts as talk
      const from = Math.min(lastRead - SETTLE_MS, since); this.talks.push({ from, to: Math.max(since, lastRead) });
      talk = { from, to: talk ? Infinity : Math.max(since, lastRead) };
    }
    if (open?.to === Infinity) { if (view.kind === 'talk') open.from = Math.min(open.from, since); else open.to = since > open.from ? since : now; }
    else if (view.kind === 'talk') this.talks.push({ from: since, to: Infinity });
    this.spans = this.spans.filter(span => span.from < since);
    this.spans.push({ from: since, kind: view.kind });
    if (this.spans.length > KEEP_SPANS) this.spans.shift();
    if (this.talks.length > KEEP_SPANS) this.talks.shift();
    return talk;
  }

  /** Recorded, wholly or partly, while somebody was just talking. */
  isTalk(piece: Pick<ListenPiece, 'at' | 'end'>): boolean {
    const end = Math.max(piece.end, piece.at + 1);
    return this.talks.some(talk => talk.from < end && talk.to > piece.at);
  }

  hold(piece: ListenPiece): void { this.loose.add(piece); }
  /** Pieces nothing can be taken back over any more may leave from now on; true when there were some. */
  settle(): boolean {
    let some = false;
    for (const piece of this.loose) if (this.settled(piece)) { this.loose.delete(piece); some = true; }
    return some;
  }
  private settled(piece: ListenPiece): boolean {
    const end = Math.max(piece.end, piece.at + 1), at = this.spans.filter(span => span.from < end).length - 1, kind = this.spans[at]?.kind ?? 'unsure';
    if (this.spans.slice(at + 1).some(span => span.kind !== 'unsure')) return true; // that stretch is over, and what came after it is decided
    return this.known && kind !== 'unsure' && this.readAt - piece.end >= SETTLE_MS;
  }

  /** The segment with only the pieces that may leave. */
  of(segment: ListenSegment): ListenSegment {
    return segment.pieces.some(piece => this.loose.has(piece)) ? { ...segment, pieces: segment.pieces.filter(piece => !this.loose.has(piece)) } : segment;
  }
  /** Listening ended before these could be decided: they are not kept. */
  dropLoose(segments: readonly ListenSegment[]): void {
    if (this.loose.size) for (const segment of segments) this.drop(segment);
    this.loose.clear();
  }
  private drop(segment: ListenSegment): void { const kept = this.of(segment).pieces; for (const piece of segment.pieces) this.loose.delete(piece); segment.pieces = kept; }

  /** The segment ended: true when its last note has to wait for pieces still undecided (`due` gives it back). */
  waits(segment: ListenSegment, now: number): boolean { if (this.of(segment) === segment) return false; this.late.set(segment.id, now); return true; }
  /** The ended segments whose last pieces are decided now, or were not for too long (those pieces go). */
  due(segments: readonly ListenSegment[], now: number): ListenSegment[] {
    const out: ListenSegment[] = [];
    for (const [id, at] of this.late) {
      const segment = segments.find(s => s.id === id);
      if (segment && this.of(segment) !== segment) { if (now >= at && now - at < LATE_MS) continue; this.drop(segment); }
      this.late.delete(id); if (segment) out.push(segment);
    }
    return out;
  }
  /**
   * That stretch was somebody talking (known only now, or missed): the words put into a show or a song in it come out, and with them a note already made
   * from some of them (only when the kind was taken back over more than its own few seconds; before that they were nowhere) and a segment that was nothing else.
   */
  takeTalk(file: ListenFile, talk: Talk): Taken[] {
    const out: Taken[] = [];
    for (const segment of [...file.segments]) {
      const pieces = segment.pieces.filter(piece => piece.end > talk.from && piece.at < talk.to);
      if (!pieces.length) continue;
      segment.pieces = segment.pieces.filter(piece => !pieces.includes(piece));
      segment.lastHeardAt = Math.max(segment.startedAt, Math.min(segment.lastHeardAt, Math.max(talk.from, ...segment.pieces.map(piece => piece.end))));
      for (const piece of pieces) this.loose.delete(piece);
      const first = Math.min(...pieces.map(piece => piece.end)), noted = segment.notedUpTo >= first;
      if (noted) { file.notes = file.notes.filter(note => note.segmentId !== segment.id); segment.notedUpTo = segment.startedAt - 1; }
      const whole = !segment.pieces.length && talk.from <= segment.startedAt && talk.to > segment.startedAt;
      if (whole) file.segments = file.segments.filter(s => s !== segment);
      out.push({ segment, pieces, first, noted, whole });
    }
    for (const one of this.gone) {
      const pieces = one.pieces.filter(piece => piece.end > talk.from && piece.at < talk.to), first = Math.min(...pieces.map(piece => piece.end)), noted = one.notedUpTo >= first;
      if (!pieces.length) continue;
      one.pieces = one.pieces.filter(piece => !pieces.includes(piece));
      if (noted) file.notes = file.notes.filter(note => note.segmentId !== one.id);
      out.push({ segment: { ...one, pieces: [] } as unknown as ListenSegment, pieces: pieces.map(piece => ({ ...piece, text: '', language: null })), first, noted, whole: false }); // no words: they are gone from here
    }
    for (const one of out) this.taken.add(one.segment.characterId, one.pieces.map(piece => piece.at), one.noted ? `ln-${one.segment.id}` : null, this.readAt);
    return out;
  }
  /** These segments leave the file now (their words may be in the recycle bin, a note or a summary written from them may stay). */
  leave(segments: readonly ListenSegment[]): void {
    for (const { id, characterId, startedAt, notedUpTo, pieces } of segments) if (pieces.length) this.gone.push({ id, characterId, startedAt, notedUpTo, pieces: pieces.map(({ at, end }) => ({ at, end })) });
    this.gone = this.gone.slice(-KEEP_LEFT);
  }
  forget(): void { this.loose.clear(); this.late.clear(); }
}
