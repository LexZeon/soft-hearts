// soft hearts gem: what the Gemini API gets for the model name the app asks. The choices mean the same on both routes: Gemini 4 Hydrogen
// low, medium or high (`gemini-4-hydrogen`, `-medium`, `-high`), sent as the model `gemini-4-hydrogen` with `reasoning_effort`
// (aistudio.google.com/docs/thinking: Gemini 4 cannot stop thinking, `minimal` is refused, the API's own default is high, so low is the
// floor and the level used when a name carries none).
//
// The default is each route's own: the key route's is gemini-3.5-flash-lite and hydrogen stays a choice (decided on 2026-11-29; on a free
// key hydrogen was mostly busy that evening, docs/claude/2026-11-29-gem-api-key.md). The app asks for the chat agent's model names
// (agents.antigravity), and an unset chat model arrives here as that agent's default, so its defaults are read as this agent's.
//
// The name is then read exactly as the agy route reads it (../antigravity/models.ts agyModel, with this agent's table: the Claude
// edition's aliases, empty values and the gem clone's old level tokens), and the level suffix is split off.
import { EDITION, SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';
import { agyModel, type AgyModels } from '../antigravity/models';
import { GEMINI_AGENT } from './descriptor';

export type GeminiEffort = 'low' | 'medium' | 'high' | 'xhigh';

export interface GeminiRequestModel {
  /** The API's model name (`gemini-3.5-flash-lite`, `gemini-4-hydrogen`). */
  readonly model: string;
  /** `reasoning_effort` (low unless the name or the caller says otherwise). */
  readonly effort: GeminiEffort;
}

const LEVEL = /^(.+?)-(low|medium|high|xhigh)$/i;

/** This agent's model table from the edition file (the chat agent's when an edition has no `gemini` agent: a test edition). */
function table(): AgyModels {
  const agent = EDITION.agents[GEMINI_AGENT] ?? Object.values(EDITION.agents)[0];
  return agent.models as AgyModels;
}

/** The chat agent's default names (what an unset model became on its way here) as this agent's defaults; any other name as it is. */
function ownDefault(requested: string | undefined, models: AgyModels): string {
  const asked = String(requested ?? '').trim().toLowerCase();
  const offered = SLOT_AGENTS.chat.models as AgyModels;
  if (asked === offered.chat.toLowerCase()) return models.chat;
  if (asked === offered.small.toLowerCase()) return models.small;
  return requested ?? '';
}

/**
 * The request's model and effort. `effort`: the caller's own explicit choice (the character conversion's small calls), which wins over
 * the name's level, as agy gets `--effort` beside the name.
 */
export function geminiRequestModel(requested: string | undefined, effort?: 'low' | 'medium' | 'high', models: AgyModels = table()): GeminiRequestModel {
  const name = agyModel(ownDefault(requested, models), models);
  const level = LEVEL.exec(name);
  const base = level ? level[1] : name;
  const fromName = (level ? level[2].toLowerCase() : 'low') as GeminiEffort;
  return { model: base, effort: effort ?? fromName };
}
