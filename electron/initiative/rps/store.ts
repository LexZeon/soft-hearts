import { makeFolder } from '../../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import { RPS_RECORD_LIMITS, readRpsGameRecord, type RpsGameRecord } from '../../../shared/initiative/rps-memory';
import { RPS_MOMENT_CLASSES, RPS_VOICE_MAX, type RpsMomentClass } from '../../../shared/initiative/rps-voice';
import { putKeyed, takeKeyed, type KeyedPart } from '../../foundation/keyed-part';
import { removeUnreadable } from '../../foundation/unreadable-file';
import { UnreadableSidecar } from '../../foundation/unreadable-sidecar';
import { t } from '../../../shared/foundation/ui-language';

/**
 * G1 猜拳, `<profile>/rps.json`: her own pacing (when she last invited, when they last played, how much she said in
 * games today), a few lines she herself said in games (per card text and kind of moment, for the days the model cannot
 * be asked; never anything the user wrote) and, per character, the finished matches as counts only (hands and results,
 * no text). Matches are added only while the user profile's "允许记录" is on (how-we-work 做事方式 3: remembering the
 * user follows the profile switch); they are kept 30 days, at most 60 per character.
 * A file that is there and cannot be used is never taken for an empty one (2026-12-25-readings-held.md): a damaged one is copied aside before
 * the first write over it; one that cannot be opened (held by another program) is read again before anything is written, and what this run has joins it.
 */
interface Stored {
  version: 1;
  invites: { at: number; date: string }[];
  lastGameAt: number | null;
  /** Today's game lines: model calls made and lines she said (live or remembered). */
  voice: { date: string; calls: number; said: number } | null;
  /** Her own earlier lines: card key → kind of moment → newest last. */
  lines: Record<string, Partial<Record<RpsMomentClass, string[]>>>;
  characters: Record<string, { games: RpsGameRecord[] }>;
}
const empty = (): Stored => ({ version: 1, invites: [], lastGameAt: null, voice: null, lines: {}, characters: {} });
/** Per kind of moment, per card; cards kept. */
export const RPS_REMEMBERED = Object.freeze({ perClass: 4, cards: 8 });
const validCardKey = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{16,64}$/u.test(value);
const validLine = (value: unknown): value is string => typeof value === 'string' && value.trim() === value && value.length > 0
  && Array.from(value).length <= RPS_VOICE_MAX + 4 && !/[\u0000-\u001f<>{}\[\]`\\|]/u.test(value);
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/u.test(value);
const validDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value);

/** What the file had when it opened at last, and what this run noted before that. */
function joined(file: Stored, run: Stored): Stored {
  const voice = !file.voice || !run.voice || file.voice.date !== run.voice.date ? run.voice ?? file.voice
    : { date: run.voice.date, calls: file.voice.calls + run.voice.calls, said: file.voice.said + run.voice.said };
  const lines = { ...file.lines };
  for (const [key, table] of Object.entries(run.lines)) {
    const kept = { ...lines[key] };
    for (const kind of RPS_MOMENT_CLASSES) if (table[kind]) kept[kind] = [...new Set([...(kept[kind] ?? []), ...table[kind]!])].slice(-RPS_REMEMBERED.perClass);
    delete lines[key]; lines[key] = kept;
  }
  for (const old of Object.keys(lines).slice(0, -RPS_REMEMBERED.cards)) delete lines[old];
  const characters = { ...file.characters };
  for (const [id, row] of Object.entries(run.characters)) characters[id] = { games: [...(characters[id]?.games ?? []), ...row.games].slice(-RPS_RECORD_LIMITS.games) };
  return { version: 1, invites: [...file.invites, ...run.invites].slice(-16), lastGameAt: run.lastGameAt ?? file.lastGameAt, voice, lines, characters };
}

export class RpsStore {
  private data: Stored = empty();
  /** 'held': there, and not opened. */
  private loaded: 'no' | 'ready' | 'held' = 'no';
  private aside: UnreadableSidecar | null = null;
  private queue: Promise<void> = Promise.resolve();
  private unsaved = false;
  constructor(private readonly options: { file: () => string | null; now?: () => number; write?: AtomicFileWriter }) {}

  private now(): number { return (this.options.now ?? Date.now)(); }

  async load(): Promise<void> {
    const file = this.options.file();
    if (!file) { this.loaded = 'ready'; return; }
    let text: string;
    try { text = await readFile(file, 'utf8'); }
    catch (error) { this.loaded = (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'ready' : 'held'; return; } // missing: a first launch
    this.loaded = 'ready';
    try {
      const raw = JSON.parse(text) as Partial<Stored>;
      if (!raw || typeof raw !== 'object' || raw.version !== 1) throw new Error('Invalid rps file');
      const data = empty();
      data.invites = (Array.isArray(raw.invites) ? raw.invites : []).filter(row => row && Number.isSafeInteger(row.at) && validDate(row.date)).slice(-16);
      data.lastGameAt = Number.isSafeInteger(raw.lastGameAt) ? raw.lastGameAt! : null;
      const voice = raw.voice;
      data.voice = voice && validDate(voice.date) && [voice.calls, voice.said].every(n => Number.isSafeInteger(n) && n >= 0) ? { date: voice.date, calls: voice.calls, said: voice.said } : null;
      for (const [key, table] of Object.entries(raw.lines ?? {}).slice(-RPS_REMEMBERED.cards)) {
        if (!validCardKey(key) || !table || typeof table !== 'object') continue;
        const kept: Partial<Record<RpsMomentClass, string[]>> = {};
        for (const kind of RPS_MOMENT_CLASSES) {
          const list = (table as Record<string, unknown>)[kind];
          if (Array.isArray(list)) { const clean = list.filter(validLine).slice(-RPS_REMEMBERED.perClass); if (clean.length) kept[kind] = clean; }
        }
        data.lines[key] = kept;
      }
      for (const [id, row] of Object.entries(raw.characters ?? {})) {
        if (!validId(id) || !row || !Array.isArray(row.games)) continue;
        data.characters[id] = { games: row.games.map(readRpsGameRecord).filter((game): game is RpsGameRecord => game !== null) };
      }
      this.data = data;
    } catch { this.data = empty(); this.aside = new UnreadableSidecar(file); this.aside.owe(); }
  }

  invites(): readonly { at: number; date: string }[] { return this.data.invites.map(row => ({ ...row })); }
  lastGameAt(): number | null { return this.data.lastGameAt; }
  noteInvite(at: number, date: string): void { this.data.invites = [...this.data.invites, { at, date }].slice(-16); this.save(); }
  /** The computer's clock was set: how long since she asked and since they played stays as it was. The matches kept are dated as they were played. */
  clockMoved(by: number): void {
    if (!this.data.invites.length && this.data.lastGameAt === null) return;
    this.data.invites = this.data.invites.map(row => ({ ...row, at: Math.max(0, row.at + by) }));
    if (this.data.lastGameAt !== null) this.data.lastGameAt = Math.max(0, this.data.lastGameAt + by);
    this.save();
  }
  /** Today's model calls for game lines, and the lines she said in games today. */
  voiceOn(date: string): { calls: number; said: number } { return this.data.voice?.date === date ? { calls: this.data.voice.calls, said: this.data.voice.said } : { calls: 0, said: 0 }; }
  noteVoiceCall(date: string): void { const today = this.voiceOn(date); this.data.voice = { date, calls: today.calls + 1, said: today.said }; this.save(); }
  noteSaid(date: string): void { const today = this.voiceOn(date); this.data.voice = { date, calls: today.calls, said: today.said + 1 }; this.save(); }

  /** Lines she said before at this kind of moment, on this card text (oldest first). */
  remembered(cardKey: string, kind: RpsMomentClass): string[] { return [...(this.data.lines[cardKey]?.[kind] ?? [])]; }
  /** Keeps one of her live lines (newest last, a few per kind, a few cards). */
  remember(cardKey: string, kind: RpsMomentClass, text: string): void {
    if (!validCardKey(cardKey) || !RPS_MOMENT_CLASSES.includes(kind) || !validLine(text)) return;
    const table = this.data.lines[cardKey] ?? {}, list = (table[kind] ?? []).filter(line => line !== text);
    table[kind] = [...list, text].slice(-RPS_REMEMBERED.perClass);
    delete this.data.lines[cardKey];
    this.data.lines[cardKey] = table; // Newest card last.
    const keys = Object.keys(this.data.lines);
    for (const old of keys.slice(0, Math.max(0, keys.length - RPS_REMEMBERED.cards))) delete this.data.lines[old];
    this.save();
  }

  /** Finished matches of this character, oldest first (empty while nothing was recorded). */
  games(characterId: string): RpsGameRecord[] {
    const cutoff = this.now() - RPS_RECORD_LIMITS.keepMs;
    return (this.data.characters[characterId]?.games ?? []).filter(game => game.at >= cutoff).map(game => structuredClone(game));
  }

  /** A match ended: her pacing always; the hands only when `record` (the profile's "允许记录"). */
  finish(characterId: string, game: RpsGameRecord, record: boolean): void {
    this.data.lastGameAt = game.at;
    if (record && validId(characterId) && game.rounds.length) {
      const cutoff = this.now() - RPS_RECORD_LIMITS.keepMs;
      const games = [...(this.data.characters[characterId]?.games ?? []), structuredClone(game)].filter(row => row.at >= cutoff).slice(-RPS_RECORD_LIMITS.games);
      this.data.characters[characterId] = { games };
    }
    this.save();
  }

  /** "允许记录" went off: nothing goes (docs/claude/2026-12-25-off-is-not-delete.md); a match under way now is not counted, also when it is on again before it ends. */
  putAway(): void { this.offs++; }
  /** The user chose to delete what was recorded: every character's match counts go. Her own pacing stays. */
  forgetAll(): void { this.offs++; if (this.loaded === 'held') this.allToForget = true; this.drop(Object.keys(this.data.characters)); }
  /**
   * Privacy (C1 follow-up): the user cleared her diary, so this character's match counts go too (they are what she remembers about how the user
   * plays). Her own pacing stays.
   */
  forget(characterId: string): boolean {
    this.forgotten.set(characterId, (this.forgotten.get(characterId) ?? 0) + 1);
    if (this.loaded === 'held') this.toForget.add(characterId);
    return this.drop([characterId]);
  }
  private drop(characterIds: readonly string[]): boolean {
    const had = characterIds.some(id => Object.hasOwn(this.data.characters, id)), damaged = this.aside !== null, held = this.loaded === 'held';
    for (const id of characterIds) delete this.data.characters[id];
    // A file that could not be used, and a copy of one, may hold her counts too, and nobody can tell them apart: it goes; what this run has is written.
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
    if ((this.loaded as string) === 'held') throw new Error('The match counts file cannot be opened.');
  }

  /** I-144 回收站: this character's match counts (a copy, with its place in the file), or null. Nothing changes. */
  recycleCopy(characterId: string): KeyedPart | null { return takeKeyed(this.data.characters as Record<string, unknown>, characterId); }
  /** I-144 回收站: puts what recycleCopy copied back at its place (the file then reads as before). */
  recycleRestore(characterId: string, part: KeyedPart): void {
    if (!validId(characterId) || !part || typeof part !== 'object' || !part.value || typeof part.value !== 'object') throw new Error('回收站里这一项的数据不完整，原文件已保留。');
    if (this.loaded === 'held') { this.save(); throw new Error(t('猜拳记录的文件现在打不开，回收站里还留着这一项，稍后再试。')); } // opened first, put back at the next try
    this.data.characters = putKeyed(this.data.characters as Record<string, unknown>, characterId, part) as typeof this.data.characters;
    this.save();
  }

  /** I-144 回收站: taken out of memory and of the file, and nothing else (a restore that did not reach the file, a clear that may still be refused). Not a `forget`: what the file itself has while it is held stays. */
  recycleTakeOut(characterId: string): void {
    if (this.loaded === 'held' || !Object.hasOwn(this.data.characters, characterId)) return;
    delete this.data.characters[characterId];
    this.save();
  }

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
  /** The file could not be opened at the start: what this run has joins what it holds. Throws while it still cannot be, so nothing is written over it. */
  private async openAgain(): Promise<void> {
    const mine = this.data;
    await this.load();
    if (this.loaded !== 'ready') throw new Error('Still not opened');
    const file = this.data === mine ? empty() : this.data; // gone meanwhile: nothing to join
    if (this.allToForget) file.characters = {};
    for (const characterId of this.toForget) delete file.characters[characterId];
    if ((this.toForget.size || this.allToForget) && this.aside) { (this.aside as UnreadableSidecar).clear(); this.aside = null; }
    this.toForget.clear(); this.allToForget = false;
    this.data = joined(file, mine);
  }
  /** Everything written; what could not be written (the file was held) is tried once more. */
  async flush(): Promise<void> { await this.queue; if (this.unsaved) { this.save(); await this.queue; } }
  /** After every write before it: whether what is held here is in the file (the last write went through, and the file is one we write). The bin asks before it says something is back. */
  async saved(): Promise<boolean> { await this.queue; return this.loaded === 'ready' && !this.unsaved; }
}
