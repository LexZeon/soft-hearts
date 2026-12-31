// How one character talks in each of five moods, read off her card once (docs/claude/2026-12-23-moods-in-words.md): the same mood comes out of
// a chatterbox and of a cold tongue in different ways, and in the blind test only these notes made that clear. One tool-less call with the
// chat model per card text, a while after a turn that wanted them, never while she is answering; kept in mood-word-notes.json by the hash of the card's
// compiled text, so an unchanged card never costs a second call. Only the card goes out (as in every chat turn): no chat, diary or profile.
// Anything not exactly what was asked for is dropped, and without notes mood-words.ts says the general lines.
import { makeFolder } from '../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { MOOD_WAYS, type MoodWayNotes } from './mood-words';
import { MOOD_NOTES_VERSION as VERSION, moodNotesKey } from '../foundation/card-cache-keys';
import { stepQueue, type HeldFile } from '../foundation/held-file';
export { moodNotesKey };

export const MOOD_NOTES_SYSTEM = '你读一张角色卡，想清楚这个角色在不同心情里说话会变成什么样。只输出要的 JSON。';
export const moodNotesPrompt = (persona: string): string => `下面是一张角色卡。

${persona}

她的心情变了的时候，她不会报出来，可是熟悉她的人听得出来。请写出这个角色在下面五种心情里说话会变成什么样，每种一句，30 到 60 个字：
close（比平时更亲近）、light（比平时轻快、高兴）、worried（心里放不下对方刚说的事）、sleepy（困了）、bored（自己闲了一阵，正好有人来说话；不是对方来晚了，她没有不高兴）。

只写说话的样子：先说什么，句子比平时长还是短，在哪里停，留意到什么，平时的习惯里哪一样多了、哪一样没了。要写得只有这个角色才会这样，五种互相听得出不同。变的是说话的样子，不是话的多少：一次说的话和她平时差不多长。写的是这时候的倾向，不是固定的开场白，天天听也不会听出套路。
不写台词，不写表情动作，不给她编经历，也不写要记得或知道什么事才做得到的。用“你”来称呼她。
输出一个 JSON：{"close":"…","light":"…","worried":"…","sleepy":"…","bored":"…"}`;

const FORBIDDEN = /[\u0000-\u001f\u007f<>`{}[\]\\]|https?:/u;
/** Exactly the five moods, one plain sentence or two each; throws otherwise. */
export function readMoodNotes(value: unknown): MoodWayNotes {
  const input = value as Record<string, unknown> | null;
  if (!input || typeof input !== 'object' || Object.keys(input).sort().join() !== [...MOOD_WAYS].sort().join()) throw new Error('格式不对。');
  return Object.fromEntries(MOOD_WAYS.map(way => {
    const text = typeof input[way] === 'string' ? input[way].trim() : '';
    if ([...text].length < 8 || [...text].length > 160 || FORBIDDEN.test(text)) throw new Error('内容不对。');
    return [way, /[。！？.!?]$/u.test(text) ? text : `${text}。`];
  })) as unknown as MoodWayNotes;
}
export function parseMoodNotes(raw: string): MoodWayNotes {
  if (raw.length > 6_000) throw new Error('太长。');
  return readMoodNotes(JSON.parse(raw.trim().replace(/^```(?:json)?\s*/u, '').replace(/\s*```$/u, '')));
}

export const MOOD_NOTES_LIMITS = Object.freeze({ delayMs: 30_000, /** The same card after a try that gave nothing. */ retryMs: 6 * 3_600_000, perDay: 4, cards: 24, timeoutMs: 90_000 });

export interface MoodNotesPorts {
  directory(): string;
  /** One tool-less call with the chat model; its whole answer. */
  ask(prompt: string, system: string, signal: AbortSignal): Promise<string>;
  /** She is answering right now. */
  busy(): boolean;
  now?: () => number;
  /** Runs `run` after a while; an unref'd timer by default. */
  later?: (run: () => void, ms: number) => void;
  write?: AtomicFileWriter;
}

export class MoodWordNotes implements HeldFile {
  private readonly queued = stepQueue();
  /** Cards whose character was deleted and that nothing has asked for since: what was scheduled or is being written for them is dropped. */
  private readonly gone = new Set<string>();
  private readonly cards = new Map<string, { at: number; notes: MoodWayNotes }>();
  private tries: { at: number; key: string }[] = [];
  private waiting = false;
  private loading: Promise<void> | null = null;
  constructor(private readonly ports: MoodNotesPorts) {}

  /** This card's notes, or null: then they are written in the background for the turns after (never thrown, never waited for). */
  want(persona: string): MoodWayNotes | null {
    this.gone.delete(moodNotesKey(persona)); // a card in use again
    const kept = this.cards.get(moodNotesKey(persona));
    if (kept) return kept.notes;
    if (!this.waiting && persona.trim()) {
      this.waiting = true;
      const later = this.ports.later ?? ((run, ms) => { setTimeout(run, ms).unref?.(); });
      later(() => { void this.make(persona).catch(() => {}).finally(() => { this.waiting = false; }); }, MOOD_NOTES_LIMITS.delayMs);
    }
    return null;
  }

  /** The kept sets, once (the app calls it at start, so the first turn already has them); a missing or damaged file is nothing kept yet, and every set is checked again. */
  load(): Promise<void> {
    return this.loading ??= (async () => {
      let stored: { version?: unknown; cards?: Record<string, { at: number; notes: unknown }>; tries?: unknown };
      let text: string;
      try { text = await readFile(this.file(), 'utf8'); }
      catch (error) { this.shut = (error as NodeJS.ErrnoException)?.code !== 'ENOENT'; if (this.shut) this.loading = null; return; } // held: read again at the next chance
      this.shut = false;
      try { stored = JSON.parse(text); } catch { return; }
      if (stored?.version !== 1) return;
      for (const [key, entry] of Object.entries(stored.cards ?? {})) {
        try { if (/^[0-9a-f]{32}$/u.test(key) && Number.isFinite(entry.at)) this.cards.set(key, { at: entry.at, notes: readMoodNotes(entry.notes) }); } catch { /* Dropped. */ }
      }
      if (Array.isArray(stored.tries)) this.tries = stored.tries.filter(item => Number.isFinite(item?.at) && typeof item?.key === 'string').slice(-16);
    })();
  }

  private file(): string { return path.join(this.ports.directory(), 'mood-word-notes.json'); }
  /** There, and not opened: what it has is not known, so no new notes are asked for and nothing is written over it. */
  private shut = false;

  private async make(persona: string): Promise<void> {
    await this.load();
    if (this.shut) return;
    const key = moodNotesKey(persona), now = this.ports.now ?? Date.now, at = now(), day = this.tries.filter(item => at - item.at < 86_400_000);
    if (this.gone.has(key) || this.cards.has(key) || this.ports.busy() || day.length >= MOOD_NOTES_LIMITS.perDay
      || day.some(item => item.key === key && at - item.at < MOOD_NOTES_LIMITS.retryMs)) return;
    this.tries = [...day, { at, key }];
    await this.save(); // before the call: a crash in the middle is not tried again in a loop
    if (this.gone.has(key)) return;
    const notes = parseMoodNotes(await this.ports.ask(moodNotesPrompt(persona), MOOD_NOTES_SYSTEM, AbortSignal.timeout(MOOD_NOTES_LIMITS.timeoutMs)));
    if (this.gone.has(key)) return;
    this.cards.set(key, { at: now(), notes });
    for (const [old] of [...this.cards].sort((a, b) => a[1].at - b[1].at).slice(0, Math.max(0, this.cards.size - MOOD_NOTES_LIMITS.cards))) this.cards.delete(old);
    await this.save();
  }

  private save(): Promise<void> {
    return this.queued(async () => {
      try {
        await makeFolder(this.ports.directory());
        await (this.ports.write ?? atomicWriteFile)(this.file(), JSON.stringify({ version: 1, cards: Object.fromEntries(this.cards), tries: this.tries }));
      } catch { /* A cache that cannot be written is only a cache. */ }
    });
  }

  /** Deleting a character (foundation/held-file.ts): her card's notes leave the file and come back with her. */
  async hold<T>(run: () => Promise<T>): Promise<T> { await this.load(); return this.queued(run); }
  held(key: string, value: unknown): void {
    const entry = value as { at?: number; notes?: unknown } | undefined;
    if (!entry) { this.cards.delete(key); return; }
    this.gone.delete(key);
    try { if (Number.isFinite(entry.at)) this.cards.set(key, { at: entry.at!, notes: readMoodNotes(entry.notes) }); } catch { /* Dropped, as load() does. */ }
  }
  leaving(key: string): void { this.gone.add(key); }
}
