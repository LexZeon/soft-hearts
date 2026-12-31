/**
 * I-308 sample 「每晚换一种睡姿」 (docs/claude/2026-12-24-sleepy-way.md): which way each of her characters sleeps tonight, kept in a small file of its
 * own (sleep-night.json), so that it stays the same all night, also after the app was closed and opened again.
 *
 * Drawn as she falls asleep for the first time that night, from her mood and character at that moment (shared/behaviors/going-to-bed/night.ts);
 * a new one only when she falls asleep on another night, never under her as she sleeps. It is an order, not one pose: a window tonight's pose does
 * not fit takes the next. With the switch off nothing is drawn, read or written, and the view is what it was.
 *
 * Her mood is only read, nothing is written back: sleep already does that (E up, C and N down as she sleeps, shared/mood/fatigue.ts); how she lies is
 * how it shows. The file holds no words and nothing of the user's: a broken one is simply begun again.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BED_POSES, bedNightOn, bedOrder, bedWeights, herMoodNow, isBedPose, nightOf, type BedPose, type FatigueView, type HerMoodSource, type Sleeperish } from '../../shared/mood';
import { deriveDispositions } from '../../shared/behaviors/reactions/dispositions';
import { createAtomicFileWriter } from '../foundation/atomic-file';

export interface TonightsBed { readonly night: string; readonly order: readonly BedPose[] }
/** Who she is, beyond her mood: the character numbers the user may have dragged, and her card's 睡相 (0 calm .. 100 restless). */
export type SleeperNow = (characterId: string, parameters: HerMoodSource['parameters']) => { who?: Sleeperish; habit?: number };
const DOWN: ReadonlySet<string> = new Set(['falling-asleep', 'asleep', 'micro-awake']);
const MOST = 128;
/** The card's 睡相 as -1..1, none: 0 (the stage reads it the same way, sleep-body/schedule.ts sleepHabitScale). */
const habitOf = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, (v - 50) / 50)) : 0;

const seeded = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; };
const orderValid = (v: unknown): v is BedPose[] => Array.isArray(v) && v.length === BED_POSES.length && v.every(isBedPose) && new Set(v).size === v.length;

export class SleepNight {
  private readonly file: string;
  private readonly rows = new Map<string, TonightsBed>();
  /** Down at the last look: she keeps the pose she fell asleep in past the hour a new night begins. */
  private readonly down = new Set<string>();
  /** The developer's test look (「测试：睡着了」): drawn, never kept. */
  private readonly looks = new Map<string, TonightsBed>();
  private queue: Promise<void> = Promise.resolve();
  who: SleeperNow = () => ({});
  constructor(directory: string, private readonly wallMs: () => number = Date.now, private readonly write = createAtomicFileWriter()) { this.file = path.join(directory, 'sleep-night.json'); }

  async load(): Promise<void> {
    try {
      const value = JSON.parse(await readFile(this.file, 'utf8')) as { version?: unknown; rows?: unknown };
      if (value?.version !== 1 || !Array.isArray(value.rows)) return;
      for (const row of value.rows.slice(0, MOST)) if (typeof row?.characterId === 'string' && /^\d{4}-\d\d-\d\d$/.test(row.night) && orderValid(row.order)) this.rows.set(row.characterId, Object.freeze({ night: row.night, order: Object.freeze([...row.order]) }));
    } catch { /* none yet, or broken: begun again */ }
  }

  /** The view with tonight's order in it (`bed`). `really`: her own sleep phase, not a test look. */
  on(fatigue: FatigueView | undefined, id: string, her: HerMoodSource, really: string | undefined): FatigueView | undefined {
    if (!fatigue || !bedNightOn()) return fatigue;
    const looksDown = DOWN.has(fatigue.phase), down = DOWN.has(really ?? fatigue.phase), kept = this.rows.get(id), tonight = nightOf(this.wallMs());
    let bed = kept;
    if (down && kept?.night !== tonight && !(kept && this.down.has(id))) { bed = this.draw(id, tonight, her, fatigue, kept?.order[0] ?? null); this.rows.delete(id); this.rows.set(id, bed); this.save(); }
    else if (looksDown && !down && kept?.night !== tonight) { bed = this.looks.get(id); if (bed?.night !== tonight) this.looks.set(id, bed = this.draw(id, tonight, her, fatigue, kept?.order[0] ?? null)); }
    if (down) this.down.add(id); else this.down.delete(id);
    // Before her first night there is no pose yet; that her nights have one is said all the same, so that her window makes it all ready while she is up.
    return Object.freeze({ ...fatigue, bed: bed?.order ?? BED_POSES });
  }

  private draw(id: string, night: string, her: HerMoodSource, fatigue: FatigueView, last: BedPose | null): TonightsBed {
    let own: ReturnType<SleeperNow> = {}, card: Sleeperish = {};
    try { card = deriveDispositions(her.parameters as never); } catch { /* the middle */ }
    try { own = this.who(id, her.parameters); } catch { /* her card's own */ }
    const weights = bedWeights(herMoodNow({ ...her, fatigue }), own.who ?? card, habitOf(own.habit), !!her.snapshot.hurt);
    return Object.freeze({ night, order: Object.freeze(bedOrder(weights, last, seeded(`${id} ${night}`))) });
  }

  private save(): void {
    const rows = [...this.rows].slice(-MOST).map(([characterId, row]) => ({ characterId, ...row })), data = JSON.stringify({ version: 1, rows });
    this.queue = this.queue.then(() => this.write(this.file, data)).catch(() => { /* kept in memory; the next night tries again */ });
  }
  /** What is being written is written. */
  flush(): Promise<void> { return this.queue; }
}
