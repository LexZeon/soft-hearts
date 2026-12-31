/**
 * Who is really on the stage (docs/claude/2026-12-26-read2-models.md). settings.model is only the file the user picked: the file can be broken,
 * moved or not a model at all, and then nobody, or the one from before, stands there. Her window's page says what each load came to
 * (src/stage/stage-work.ts), the host keeps it (electron/stage/model-trial.ts), and everything that says "loaded" says it by this.
 */
export interface MissingPictures { /** How many of the model's own picture files could not be read. */ count: number; /** The first few file names (never a folder). */ names: string[] }
export interface ModelShown {
  /** The model that was asked for (settings.model.url). */
  asked: string;
  /** The model that stands there now: the same one, the one from before, or '' (nobody). */
  on: string;
  missing?: MissingPictures;
}
/** What a load the user asked for came to. */
export type ModelLoadOutcome =
  | { state: 'shown'; name: string; missing?: MissingPictures }
  /** `kept`: the name of the model that is there instead, put back in the settings; null: nobody is. */
  | { state: 'failed'; name: string; kept: string | null }
  /** Another model was chosen meanwhile: nothing to say about this one. */
  | { state: 'replaced' }
  /** Not known yet (a big model, or her window is away): the load goes on, and its card follows once she stands there. */
  | { state: 'waiting'; name: string };
/** What is known about the model in the settings: she stands there with it, it could not be loaded (`other`: someone is there instead), or nothing yet. */
export type ModelStageView = { state: 'shown' | 'unknown' } | { state: 'failed'; name: string; other: boolean };

export const MISSING_NAMES_MAX = 3;
const NAME_MAX = 120;
/** A file name out of an address or a path: no folder, readable. */
export function fileNameOnly(value: string): string {
  let name = value.split(/[?#]/)[0].split(/[\\/]/).pop() ?? '';
  try { name = decodeURIComponent(name); } catch { /* it had a % of its own */ }
  return (name.split(/[\\/]/).pop() ?? '').slice(0, NAME_MAX);
}

/** What a page sent, or null when it is not one. */
export function readModelShown(value: unknown): ModelShown | null {
  const { asked, on, missing } = (value ?? {}) as Partial<ModelShown>;
  if (typeof asked !== 'string' || typeof on !== 'string' || !asked || asked.length > 4096 || on.length > 4096) return null;
  const count = missing?.count;
  if (!Number.isInteger(count) || count! <= 0 || !Array.isArray(missing!.names)) return { asked, on };
  return { asked, on, missing: { count: count!, names: missing!.names.filter(name => typeof name === 'string').slice(0, MISSING_NAMES_MAX).map(fileNameOnly).filter(Boolean) } };
}
