// What an entry of the recycle bin keeps of the heard words, once some of them turn out to have been somebody just talking (a call, a meeting: known only later,
// docs/claude/2026-12-27-promises.md, third round). They leave the entry on the disk, not only what comes back from it: the raw words of 「清空原文」, a listen note
// written from them, a summary of what was watched, those notes' keywords, in entries of their own and in a deleted character's (with the entries she carries).
// What is the show's own stays. Pure: the bin reads and writes (electron/memory/memory-recycle-bin.ts clean).

import { listenMarks, type ListenNote, type ListenSegment, type TakenLines } from '../../../shared/senses';
import type { ListedPart } from '../../foundation/keyed-part';

/** `data`: what may stay; `empty`: nothing is left of it, the entry itself can go; `count` / `label`: what the entry says it holds now. */
export interface CleanedEntry { data: unknown; empty?: true; count?: number; label?: string }
/** The kinds of entry heard words can be in. */
export const HEARD_ENTRIES: readonly string[] = ['listen-raw', 'listen-note', 'chat', 'character'];
/** The rows of a deleted character's entry they can be in. */
export const HEARD_ROWS: readonly string[] = ['listen-together', 'watch-notes', 'memory-keywords', 'recycle-bin'];
export const listenRawLabel = (segments: number) => `一起听攒着的原文 ${segments} 段`;

type Json = Record<string, any>;
const watchKeyword = 'watch:'; // electron/senses/watch-notes/store.ts watchNoteKeywordId

function segments(part: ListedPart<ListenSegment> | null | undefined, taken: TakenLines): ListedPart<ListenSegment> | null | undefined {
  if (!Array.isArray(part?.items)) return part;
  const items = part!.items.flatMap(item => { const left = taken.segment(item.value); return left === item.value ? [item] : left ? [{ ...item, value: left }] : []; });
  return items.length === part!.items.length && items.every((item, n) => item === part!.items[n]) ? part : items.length ? { ...part, items } : null;
}
function kept<T>(list: readonly T[], keep: (item: T) => boolean): readonly T[] { return list.every(keep) ? list : list.filter(keep); }
/** The captured files (base64) of a row, each JSON list of them without what has to go. */
function files(row: Json, field: string, keep: (item: Json) => boolean): Json {
  const all = row?.value?.files; if (!all || typeof all !== 'object') return row;
  let changed = false;
  const next = Object.fromEntries(Object.entries(all as Record<string, string>).map(([name, bytes]) => {
    let file: Json; try { file = JSON.parse(Buffer.from(bytes, 'base64').toString('utf8')); } catch { return [name, bytes]; }
    if (!Array.isArray(file?.[field])) return [name, bytes];
    const left = kept(file[field] as Json[], keep);
    if (left === file[field]) return [name, bytes];
    changed = true; return [name, Buffer.from(JSON.stringify({ ...file, [field]: left })).toString('base64')];
  }));
  return changed ? { ...row, value: { ...row.value, files: next } } : row;
}

/** The entry's data without them; null when it has none of them. */
export function withoutTaken(part: string, data: unknown, taken: TakenLines): CleanedEntry | null {
  const value = data as Json | null;
  if (!value || typeof value !== 'object') return null;
  if (part === 'listen-raw') {
    const left = segments(value.part, taken);
    if (left === value.part) return null;
    const items = left?.items ?? [];
    return { data: { ...value, part: { ...value.part, items } }, count: items.length, label: listenRawLabel(items.length), ...(items.length ? {} : { empty: true }) };
  }
  if (part === 'listen-note') return value.part?.item?.value && taken.note(value.part.item.value as ListenNote) ? { data: { kind: value.kind }, empty: true } : null;
  if (part === 'chat') {
    if (!Array.isArray(value.watch)) return null;
    const watch = kept(value.watch as Json[], note => !taken.watch(String(note?.id)));
    return watch === value.watch ? null : { data: { ...value, watch }, ...(watch.length || (value.records as unknown[] | undefined)?.length || value.extras || value.beats ? {} : { empty: true }) };
  }
  if (part !== 'character' || !value.rows || typeof value.rows !== 'object') return null;
  const rows = { ...value.rows } as Record<string, Json>, set = (id: string, row: Json | null) => { if (row) rows[id] = row; else delete rows[id]; };
  const listen = rows['listen-together']?.value as Json | undefined;
  if (listen) {
    const raw = segments(listen.segments, taken), notes = Array.isArray(listen.notes?.items) ? kept(listen.notes.items as { value: ListenNote }[], item => !taken.note(item.value)) : null;
    if (raw !== listen.segments || (notes && notes !== listen.notes.items)) {
      const left = notes?.length ? { ...listen.notes, items: notes } : null;
      // The marks of what goes, go too: finding her back compares with what the store then writes down itself (one-step.ts sameHeld).
      const had = Array.isArray(listen.marks) ? listen.marks as string[] : [], marks = listenMarks((raw?.items ?? []).map(item => item.value), (notes ?? []).map(item => item.value)).filter(mark => had.includes(mark));
      set('listen-together', raw || left ? { ...rows['listen-together'], value: { ...listen, segments: raw ?? null, notes: left, marks } } : null);
    }
  }
  if (rows['watch-notes']) rows['watch-notes'] = files(rows['watch-notes'], 'notes', note => !taken.watch(String(note?.id)));
  if (rows['memory-keywords']) {
    const written = new Set(((rows['listen-together']?.value as Json | undefined)?.notes?.items as { value: ListenNote }[] | undefined ?? []).map(item => item.value.id)); // a note written again from what was left keeps its own
    rows['memory-keywords'] = files(rows['memory-keywords'], 'records', record => { const id = String(record?.noteId); return id.startsWith(watchKeyword) ? !taken.watch(id.slice(watchKeyword.length)) : !taken.noteId(id) || written.has(id); });
  }
  const carried = rows['recycle-bin']?.value?.entries;
  if (Array.isArray(carried)) {
    const entries = carried.flatMap((one: Json) => { const left = withoutTakenRaw(one?.raw, taken); return left === undefined ? [one] : left ? [{ ...one, raw: left }] : []; });
    if (entries.length !== carried.length || entries.some((one, n) => one !== carried[n])) set('recycle-bin', entries.length ? { ...rows['recycle-bin'], value: { ...rows['recycle-bin']!.value, entries } } : null);
  }
  const same = Object.keys(rows).length === Object.keys(value.rows).length && Object.keys(rows).every(id => rows[id] === value.rows[id]);
  return same ? null : { data: { ...value, rows } };
}

/** An earlier entry a deleted character carries (its two files as base64), written as the bin writes it: undefined: nothing of it goes, null: all of it. */
function withoutTakenRaw(raw: { meta?: unknown; data?: unknown } | undefined, taken: TakenLines): { meta: string; data: string } | null | undefined {
  try {
    const read = (text: unknown) => JSON.parse(Buffer.from(String(text), 'base64').toString('utf8')) as Json, meta = read(raw?.meta), file = read(raw?.data);
    const left = withoutTaken(String(meta.part), file.data, taken);
    if (!left) return undefined;
    if (left.empty) return null;
    const write = (value: Json) => Buffer.from(JSON.stringify(value)).toString('base64');
    return { meta: write({ ...meta, count: left.count ?? meta.count, label: left.label ?? meta.label }), data: write({ ...file, data: left.data }) };
  } catch { return undefined; } // it does not read: finding her back says so (memory-recycle-bin.ts carried)
}
