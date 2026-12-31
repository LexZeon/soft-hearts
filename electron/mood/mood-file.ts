/**
 * mood-state.json: every character's card numbers and mood, written whole. What was written always reads back (shared/foundation/mood-saved.ts). A
 * character's part that cannot be read costs only that character: she begins again from her card, the others go on, and the file as it was is
 * copied beside itself before the first write over it. A file that is no mood file at all (cut in half, a newer version's) is left alone.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { flushFile } from '../foundation/atomic-file';
import { lastWrites, replaceAtOnce } from '../foundation/at-once';
import { UnreadableSidecar } from '../foundation/unreadable-sidecar';
import { createMoodState, restoreMoodState, serializeMoodState, type MoodParameters, type MoodState } from '../../shared/foundation/mood';
import { savedMoodParameters } from '../../shared/foundation/mood-saved';
import { sinceSaved } from './mood-clock';

export interface MoodProfile { parameters: MoodParameters; state: MoodState }
export const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Throws for what is no mood file. `lost`: something of somebody could not be read, so the file is worth keeping. `restarted`: whose mood began again. */
export function readMoodProfiles(raw: unknown, now: number): { profiles: Map<string, MoodProfile>; lost: boolean; restarted: Set<string> } {
  if (!object(raw) || raw.version !== 1 || !Array.isArray(raw.profiles)) throw new Error('Invalid mood profiles');
  const profiles = new Map<string, MoodProfile>(), restarted = new Set<string>();
  let lost = false;
  for (const row of raw.profiles) {
    if (!object(row) || !validId(row.characterId) || profiles.has(row.characterId)) { lost = true; continue; } // nobody's, or somebody's second one
    const { parameters, whole } = savedMoodParameters(row.parameters), saved = object(row.state) ? row.state.updatedAt : undefined;
    lost ||= !whole;
    let state: MoodState;
    try { state = sinceSaved(at => restoreMoodState(row.state, at, parameters), saved, now); }
    catch { state = createMoodState(now, parameters); lost = true; restarted.add(row.characterId); }
    profiles.set(row.characterId, { parameters, state });
  }
  return { profiles, lost, restarted };
}

export const moodFileText = (profiles: ReadonlyMap<string, MoodProfile>): string =>
  JSON.stringify({ version: 1, profiles: [...profiles].map(([characterId, p]) => ({ characterId, parameters: p.parameters, state: serializeMoodState(p.state) })) });

/** mood-state.json as MoodHost uses it. */
export class MoodFile {
  private readonly aside: UnreadableSidecar;
  private queue: Promise<void> = Promise.resolve();
  private restarted: ReadonlySet<string> = new Set();
  constructor(private readonly file: string) { this.aside = new UnreadableSidecar(file); }

  /** Null: there is none yet. Throws when it cannot be used; it must not be written over then. */
  async read(now: () => number): Promise<Map<string, MoodProfile> | null> {
    let text: string;
    try { text = await readFile(this.file, 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    const { profiles, lost, restarted } = readMoodProfiles(JSON.parse(text), now());
    this.restarted = restarted;
    if (lost) this.aside.owe(); else this.aside.clear();
    return profiles;
  }

  /** For her view: her own part could not be read at this start, and her mood began again (said on the control window's mood page). */
  viewOf(characterId: string): { startedOver?: true } { return this.restarted.has(characterId) ? { startedOver: true } : {}; }

  /** One write after the other, each of what there is now. Rejects when it did not reach the disk. */
  write(profiles: ReadonlyMap<string, MoodProfile>): Promise<void> {
    const text = moodFileText(profiles), run = async () => { await this.aside.keep(); await writeMoodFile(this.file, text); };
    return this.queue = this.queue.then(run, run);
  }
}

export function writeMoodFile(file: string, text: string): Promise<void> {
  const temp = file + '.tmp';
  let moving = false;
  return lastWrites.run(async () => {
    await writeFile(temp, text, { encoding: 'utf8', mode: 0o600 });
    await flushFile(temp); // L-02: at most once a second (scheduleSave), off the main thread
    if (lastWrites.ending) return;
    moving = true;
    await rename(temp, file);
  }, () => replaceAtOnce(file, text, { temporary: temp, moving })); // Windows is ending the session: written at once
}
