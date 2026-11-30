// soft hearts gem: the model name agy gets for what the app asks. The edition file's model table (agents.antigravity.models) is the
// source: the chat model, the small model and the choices. Names the app or an older profile may still hold are read kindly: the
// Claude edition's aliases and empty values mean the chat model, its small alias means the small model, and the gem clone's saved level
// tokens (gemini-medium, gemini-high) mean the matching choice. Anything else that looks like a Gemini model name goes through as is;
// everything else is the chat model.
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';

export interface AgyModels {
  readonly chat: string;
  readonly small: string;
  readonly picture: string;
  readonly choices: Readonly<Record<string, string>>;
}

const SMALL_ALIASES = new Set(['haiku', 'small']);

export function agyModel(requested: string | undefined, models: AgyModels = SLOT_AGENTS.chat.models as AgyModels): string {
  const value = String(requested ?? '').trim();
  const lower = value.toLowerCase();
  if (SMALL_ALIASES.has(lower)) return models.small;
  const known = [models.chat, models.small, models.picture, ...Object.keys(models.choices)];
  const exact = known.find(name => name.toLowerCase() === lower);
  // gem's key route needs a name for "Gemini 4 Hydrogen low" that is not the default's (../gemini/models.ts); agy knows only the name
  // with the level, and here that is the default itself.
  if (exact && models.chat.toLowerCase() === `${exact.toLowerCase()}-low`) return models.chat;
  if (exact) return exact;
  const level = /^gemini-(medium|high)$/.exec(lower)?.[1];
  if (level) return Object.keys(models.choices).find(name => name.toLowerCase().endsWith(`-${level}`)) ?? models.chat;
  if (/^gemini-[a-z0-9.-]{1,80}$/i.test(value)) return value;
  return models.chat;
}
