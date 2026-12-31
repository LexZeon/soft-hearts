// I-144 回收站 (electron/memory/recycle-wiring.ts): what of the listen-together file goes into the bin and comes back to its places.
// Pure changes to the file core.ts holds; the core saves and tells the window afterwards.

import type { ListenNote, ListenSegment } from '../../../shared/senses/listen-together';
import { putListed, takeListed, type ListedPart } from '../../foundation/keyed-part';
import { listenMarks, type TakenLines } from '../../../shared/senses/listen-taken';
import type { ListenFile } from './core';

/** One character's part of the file (copyCharacter) and one note (copyNote). */
export interface ListenCharacterPart { segments: ListedPart<ListenSegment> | null; notes: ListedPart<ListenNote> | null; marks: string[] }
export interface ListenNotePart { item: { at: number; value: ListenNote }; marked: boolean }

const bad = () => new Error('回收站里这一项的数据不完整，原文件已保留。');
const ended = (s: ListenSegment): ListenSegment => s.endedAt === null ? { ...s, endedAt: s.lastHeardAt, notedUpTo: s.lastHeardAt } : s;

/** Without what turned out to be somebody just talking after the copy was made (`taken`). */
const still = (part: ListedPart<ListenSegment>, taken: TakenLines) => ({ items: part.items.flatMap(({ at, value }) => { const left = taken.segment(value); return left ? [{ at, value: left }] : []; }) });

/**
 * What stood in the file all along (it could not be opened at the start) goes in front of what was heard and written since. A note deleted since stays
 * deleted, and what turned out since to be somebody just talking stays out.
 */
export function mergeFile(file: ListenFile, disk: ListenFile, taken: TakenLines): void {
  const here = new Set(file.notes.map(n => n.id)), marks = [...new Set([...disk.deletedNotes, ...file.deletedNotes])].filter(mark => !here.has(mark)), segments = new Set(file.segments.map(s => s.id)), notes = new Set([...here, ...marks]);
  file.segments = [...still({ items: disk.segments.map((value, at) => ({ at, value })) }, taken).items.map(item => ended(item.value)).filter(s => !segments.has(s.id)), ...file.segments];
  file.notes = [...disk.notes.filter(n => !notes.has(n.id) && !taken.note(n)), ...file.notes];
  file.deletedNotes = marks.slice(-5_000);
}

/** Puts the raw segments copied before 「清空原文」 back at their places (one that is here again is left as it is). An open segment comes back ended. */
export function putRaw(file: ListenFile, part: ListedPart<ListenSegment>, taken: TakenLines): number {
  if (!part || !Array.isArray(part.items) || part.items.some(item => !item?.value || typeof item.value.id !== 'string' || typeof item.value.characterId !== 'string' || !Array.isArray(item.value.pieces)))
    throw bad();
  const items = still(part, taken).items.filter(item => !file.segments.some(s => s.id === item.value.id)).map(item => ({ at: item.at, value: ended(item.value) }));
  if (items.length) file.segments = putListed(file.segments, { items });
  return items.length;
}

/** This character's segments and notes (each with its place), and the deleted-marks a forget would add that are not there yet; null when none. */
export function copyCharacter(file: ListenFile, characterId: string): ListenCharacterPart | null {
  const segments = takeListed(file.segments, s => s.characterId === characterId), notes = takeListed(file.notes, n => n.characterId === characterId);
  if (!segments && !notes) return null;
  return { segments, notes, marks: listenMarks((segments?.items ?? []).map(i => i.value), (notes?.items ?? []).map(i => i.value)).filter(mark => !file.deletedNotes.includes(mark)) };
}
/** Puts what copyCharacter copied back (the marks the forget added go again). */
export function putCharacter(file: ListenFile, characterId: string, part: ListenCharacterPart, taken: TakenLines): void {
  if (!part || typeof part !== 'object' || !Array.isArray(part.marks)) throw bad();
  if ([part.segments, part.notes].some(list => list && (!Array.isArray(list.items) || list.items.some(item => item?.value?.characterId !== characterId)))) throw bad();
  const marks = new Set(part.marks);
  file.deletedNotes = file.deletedNotes.filter(mark => !marks.has(mark));
  if (part.segments) file.segments = putListed(file.segments, still(part.segments, taken), (a, b) => a.id === b.id);
  if (part.notes) file.notes = putListed(file.notes, { items: part.notes.items.filter(item => !taken.note(item.value)) }, (a, b) => a.id === b.id);
}
/** One of her notes the user is about to delete, with its place; null when there is none. */
export function copyNote(file: ListenFile, characterId: string, id: string): ListenNotePart | null {
  const at = file.notes.findIndex(n => n.id === id && n.characterId === characterId);
  return at < 0 ? null : { item: { at, value: structuredClone(file.notes[at]!) }, marked: file.deletedNotes.includes(id) };
}
/** Puts a note copyNote copied back at its place (it may be written again). False when it is there already. */
export function putNote(file: ListenFile, characterId: string, part: ListenNotePart, taken: TakenLines): boolean {
  const note = part?.item?.value;
  if (!note || note.characterId !== characterId || typeof note.id !== 'string' || !Number.isInteger(part.item.at)) throw bad();
  if (taken.note(note)) throw new Error('回收站里没有这一项（可能已经找回或到期清理了）。');
  if (file.notes.some(n => n.id === note.id)) return false;
  if (!part.marked) file.deletedNotes = file.deletedNotes.filter(mark => mark !== note.id);
  file.notes = putListed(file.notes, { items: [part.item] });
  return true;
}
