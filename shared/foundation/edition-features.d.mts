export type LackableFeature = 'tasks' | 'assistant';
export interface EditionModels {
  /** The model her chat uses when nothing was chosen. */
  readonly chat: string;
  /** How that model is shown ("Opus"). */
  readonly chatLabel: string;
  /** The small-call tier: one-off quick judgements. */
  readonly small: string;
  /** The small-call tier for a quick judgement that carries a picture. */
  readonly picture: string;
  /** The other choices the settings page offers, model name -> label, in order. */
  readonly choices: Readonly<Record<string, string>>;
  /** I-246 shared pieces: which of these model names take pictures (empty: none). */
  readonly pictures: readonly string[];
}
export function modelTakesPictures(models: EditionModels, model: string): boolean;
export const LACKABLE: Readonly<Record<LackableFeature, { readonly group: 3 | 4; readonly said: string }>>;
export const LACKABLE_WORDS: readonly LackableFeature[];
export function parseModels(raw: unknown, where: string): EditionModels;
export function parseLacks(raw: unknown): readonly LackableFeature[];
export const WRITTEN_AGENT: Readonly<{ name: string; program: string }>;
export function writtenAgentNames(agent: { readonly name: string; readonly program: string }): boolean;
export function swapAgentNames(text: string, agent: { readonly name: string; readonly program: string }): string;
