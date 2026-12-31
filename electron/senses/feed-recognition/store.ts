import { makeFolder } from '../../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { removeUnreadable } from '../../foundation/unreadable-file';
import { UnreadableSidecar } from '../../foundation/unreadable-sidecar';
import { t } from '../../../shared/foundation/ui-language';
import { FED_LIST_MAX, noteFed, readFedItem, type FedItem, type FeedVerdict } from '../../../shared/senses/feed-recognition';
import { putKeyed, takeKeyed, type KeyedPart } from '../../foundation/keyed-part';

/**
 * I-019, `<profile>/feed-recognition.json`: the switch "喂食时让她认出是什么" (default on: the user decided on 2026-11-03 that
 * the first feed does not ask) and, per character, what the user fed her: name, kind, how many times, the last time. Never a
 * picture, a file name or her words. Kinds are added only while the user profile's "允许记录" is on (how-we-work 做事方式 3:
 * remembering the user follows the profile switch), and go with the diary's clear like the 猜拳 counts (electron/initiative/rps/store.ts).
 *
 * A file that is there and cannot be read: the switch is off until the user chooses again (it sends a picture out, and it may have been turned off:
 * docs/claude/2026-12-25-privacy-promises.md). A damaged one is copied aside before the first write over it; one that cannot be opened (held by
 * another program) is read again before anything is written, so nothing in it is lost.
 */
interface Stored {
  version: 1;
  recognize: boolean;
  characters: Record<string, { fed: FedItem[] }>;
}
const empty = (): Stored => ({ version: 1, recognize: true, characters: {} });
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/u.test(value);

/** What the file had when it opened at last, and what this run was fed before that (its counts began at nothing). */
function joinFed(file: readonly FedItem[], run: readonly FedItem[]): FedItem[] {
  const again = run.map(item => ({ ...item, count: item.count + (file.find(old => old.name === item.name)?.count ?? 0) }));
  return [...file.filter(old => !again.some(item => item.name === old.name)), ...again].slice(-FED_LIST_MAX);
}

export class FeedRecognitionStore {
  private data: Stored = empty();
  /** 'held': there, and not opened. */
  private loaded: 'no' | 'ready' | 'held' = 'no';
  private aside: UnreadableSidecar | null = null;
  /** The user's choice of this run, which wins over what a file opened later says. */
  private chosen: boolean | null = null;
  /** The file could not be opened at the start: off for this run unless chosen, also once it opens (the page was told off). */
  private offThisRun = false;
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly options: { file: () => string | null; write?: AtomicFileWriter }) {}

  async load(): Promise<void> {
    const file = this.options.file();
    if (!file) { this.loaded = 'ready'; return; }
    let text: string;
    try { text = await readFile(file, 'utf8'); }
    catch (error) {
      const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT'; // a first launch: the default, on
      this.loaded = missing ? 'ready' : 'held';
      if (!missing) this.offThisRun = true;
      return;
    }
    this.loaded = 'ready';
    try {
      const raw = JSON.parse(text) as Partial<Stored>;
      if (!raw || typeof raw !== 'object' || raw.version !== 1) throw new Error('Invalid feed-recognition file');
      const data = empty();
      data.recognize = this.chosen ?? (raw.recognize === undefined || raw.recognize === true);
      for (const [id, row] of Object.entries(raw.characters ?? {})) {
        if (!validId(id) || !row || !Array.isArray(row.fed)) continue;
        data.characters[id] = { fed: row.fed.map(readFedItem).filter((item): item is FedItem => item !== null).slice(-FED_LIST_MAX) };
      }
      this.data = data;
    } catch {
      this.data = { ...empty(), recognize: this.chosen ?? false };
      this.aside = new UnreadableSidecar(file); this.aside.owe();
    }
  }

  get recognize(): boolean { return this.data.recognize && !(this.offThisRun && this.chosen === null); }
  setRecognize(value: boolean): void {
    if (typeof value !== 'boolean') throw new Error('认图开关不正确。');
    this.chosen = value;
    if (this.loaded !== 'held' && this.data.recognize === value) return; // held: what the file says is not known, so the choice is written
    this.data.recognize = value; this.save();
  }

  /** What the user fed this character, oldest first (empty while nothing was recorded). */
  fed(characterId: string): FedItem[] { return (this.data.characters[characterId]?.fed ?? []).map(item => ({ ...item })); }
  /** The newest kind fed, for the "此刻" line. */
  last(characterId: string): FedItem | null {
    const list = this.data.characters[characterId]?.fed ?? [];
    return list.length ? { ...list.reduce((a, b) => (b.lastAt >= a.lastAt ? b : a)) } : null;
  }
  /** One recognized food: counted only when `record` (the profile's "允许记录"). Returns how many times before this one. */
  note(characterId: string, verdict: FeedVerdict, at: number, record: boolean): number {
    if (!verdict.edible || !validId(characterId)) return 0;
    const list = this.data.characters[characterId]?.fed ?? [];
    const before = list.find(item => item.name === verdict.name)?.count ?? 0;
    if (!record) return before;
    this.data.characters[characterId] = { fed: noteFed(list, verdict, at) };
    this.save();
    return before;
  }

  /** "允许记录" went off: nothing goes (docs/claude/2026-12-25-off-is-not-delete.md); a bite under way now is not kept, also when it is on again before she knows it. */
  putAway(): void { this.offs++; }
  /** The user chose to delete what was recorded: every character's list goes (the switch stays). */
  forgetAll(): void { this.offs++; if (this.loaded === 'held') this.allToForget = true; this.drop(Object.keys(this.data.characters)); }
  /** Privacy: the diary was cleared, so this character's list goes too (the switch stays). */
  forget(characterId: string): boolean {
    this.forgotten.set(characterId, (this.forgotten.get(characterId) ?? 0) + 1);
    if (this.loaded === 'held') this.toForget.add(characterId);
    return this.drop([characterId]);
  }
  private drop(characterIds: readonly string[]): boolean {
    const had = characterIds.some(id => Object.hasOwn(this.data.characters, id)), damaged = this.aside !== null, held = this.loaded === 'held';
    for (const id of characterIds) delete this.data.characters[id];
    // A file that could not be used, and a copy of one, may hold her list too, and nobody can tell it apart: it goes; what this run has is written.
    this.aside?.clear(); this.aside = null;
    if (had || damaged || held) this.save();
    const file = this.options.file();
    if (file) this.queue = this.queue.then(() => removeUnreadable(file)).catch(() => {});
    return had || damaged || held;
  }

  /** Asked to go while the file could not be opened: taken out once it is. */
  private readonly toForget = new Set<string>();
  private allToForget = false;
  private readonly forgotten = new Map<string, number>();
  /** How many times the switch was turned off in this run. */
  private offs = 0;
  /** How many times this character's was forgotten or put away (the diary cleared, the switch turned off): what began before one is not counted after it. */
  clears(characterId: string): number { return (this.forgotten.get(characterId) ?? 0) + this.offs; }

  /** For the bin, before it copies: what the file holds of hers must be known. Throws while it still cannot be opened, so nothing is deleted on an empty copy. */
  async opened(): Promise<void> {
    if (this.loaded !== 'held') return;
    this.save(); await this.queue;
    if ((this.loaded as string) === 'held') throw new Error('The feeding file cannot be opened.');
  }

  /** I-144 回收站: this character's list of what she was fed (a copy, with its place in the file), or null. Nothing changes. */
  recycleCopy(characterId: string): KeyedPart | null { return takeKeyed(this.data.characters as Record<string, unknown>, characterId); }
  /** I-144 回收站: puts what recycleCopy copied back at its place (the file then reads as before). */
  recycleRestore(characterId: string, part: KeyedPart): void {
    if (!validId(characterId) || !part || typeof part !== 'object' || !part.value || typeof part.value !== 'object') throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    if (this.loaded === 'held') { this.save(); throw new Error(t('喂食记录的文件现在打不开，回收站里还留着这一项，稍后再试。')); } // what it holds of hers is not known: opened first, put back at the next try
    this.data.characters = putKeyed(this.data.characters as Record<string, unknown>, characterId, part) as typeof this.data.characters;
    this.save();
  }

  /** I-144 回收站: a restore that did not reach the file is taken out of memory again. Not a `forget`: nothing the file itself has goes. */
  recycleTakeOut(characterId: string): void {
    if (this.loaded === 'held' || !Object.hasOwn(this.data.characters, characterId)) return;
    delete this.data.characters[characterId];
    this.save();
  }

  private unsaved = false;
  private save(): void {
    const file = this.options.file();
    if (!file || this.loaded === 'no') return;
    this.unsaved = true;
    this.queue = this.queue.then(async () => {
      if (this.loaded === 'held') await this.openAgain();
      const text = JSON.stringify(this.data);
      await makeFolder(path.dirname(file));
      await this.aside?.keep();
      await (this.options.write ?? atomicWriteFile)(file, text);
      this.unsaved = text !== JSON.stringify(this.data);
    }).catch(() => {});
  }
  /** The file could not be opened at the start: what it holds joins what this run has. Throws while it still cannot be, so nothing is written over it. */
  private async openAgain(): Promise<void> {
    const mine = this.data.characters; // what is noted while it is being read lands here too
    await this.load();
    if (this.loaded !== 'ready') throw new Error('Still not opened');
    if (this.allToForget && this.data.characters !== mine) this.data.characters = {};
    for (const characterId of this.toForget) delete this.data.characters[characterId];
    if ((this.toForget.size || this.allToForget) && this.aside) { (this.aside as UnreadableSidecar).clear(); this.aside = null; }
    this.toForget.clear(); this.allToForget = false;
    if (this.data.characters === mine) return; // gone meanwhile: nothing to join
    for (const [id, row] of Object.entries(mine)) this.data.characters[id] = { fed: joinFed(this.data.characters[id]?.fed ?? [], row.fed) };
  }
  /** Everything written; what could not be written (the file was held) is tried once more. */
  async flush(): Promise<void> { await this.queue; if (this.unsaved) { this.save(); await this.queue; } }
  /** After every write before it: whether what is held here is in the file (the last write went through, and the file is one we write). The bin asks before it says something is back. */
  async saved(): Promise<boolean> { await this.queue; return this.loaded === 'ready' && !this.unsaved; }
}
