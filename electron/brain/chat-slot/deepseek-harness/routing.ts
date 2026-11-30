// deep edition: which of DeepSeek Harness's routes this block uses, read from the session's config options (ACP `session/new` answers
// with `configOptions`; the model option's values are Harness's own `["<provider>","<model>"]` pairs, measured 2026-11-28:
// docs/claude/2026-11-28-deep-harness-acp-measure.md). Pure: the tests feed it option lists.
//
// The order (owner): the user's DeepSeek account first (`deepseek-account`: Harness lists that group only once the
// user signed in and it fetched the account's models), then the official API route (`deepseek-official`: it works when the user saved
// an API key in Harness itself; this app never reads or passes one), then nothing: the "needs attention" state tells the user to sign
// in to Harness, or to switch to the direct API key fallback. Thinking: off for chat and small calls ("以后要调再说").

/** The providers this block may use, best first. */
export const HARNESS_ROUTES = Object.freeze(['deepseek-account', 'deepseek-official'] as const);
export type HarnessRoute = (typeof HARNESS_ROUTES)[number];

export interface RouteChoice {
  /** The exact option value to send back with `session/set_config_option`. */
  readonly value: string;
  readonly provider: HarnessRoute;
  readonly model: string;
}

interface Choice { readonly value: string; readonly provider: string | null; readonly model: string }

const objectAt = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** One option value as provider and model: a JSON pair (Harness's form), or `provider/model`, or a bare model name. */
export function parseRouteValue(value: string): { provider: string | null; model: string } | null {
  const text = value.trim();
  if (!text) return null;
  if (text.startsWith('[')) {
    try {
      const pair = JSON.parse(text) as unknown;
      if (Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'string' && part.trim()))
        return { provider: (pair[0] as string).trim(), model: (pair[1] as string).trim() };
    } catch { /* not a pair */ }
    return null;
  }
  const slash = text.indexOf('/');
  if (slash > 0 && slash < text.length - 1) return { provider: text.slice(0, slash), model: text.slice(slash + 1) };
  return { provider: null, model: text };
}

/** Every selectable value of one config option, flattening grouped option lists. */
function choicesOf(option: Record<string, unknown>): Choice[] {
  const out: Choice[] = [];
  const walk = (list: unknown, depth: number) => {
    if (!Array.isArray(list) || depth > 3) return;
    for (const raw of list) {
      const item = objectAt(raw);
      if (!item) continue;
      if (Array.isArray(item.options)) { walk(item.options, depth + 1); continue; }
      if (typeof item.value !== 'string') continue;
      const parsed = parseRouteValue(item.value);
      if (parsed) out.push({ value: item.value, ...parsed });
    }
  };
  walk(option.options, 0);
  return out;
}

/** The config option with this id (or, failing that, whose category says it), or null. */
export function configOption(options: unknown, id: string): Record<string, unknown> | null {
  if (!Array.isArray(options)) return null;
  const all = options.map(objectAt).filter((option): option is Record<string, unknown> => !!option);
  return all.find(option => option.id === id) ?? all.find(option => option.category === id) ?? null;
}

/** The family word of a model name (`flash`, `pro`): the last part after a dash. */
const family = (model: string) => model.toLowerCase().split('-').pop() ?? '';

/**
 * The route for `wanted` (the edition file's model name, `deepseek-flash`): the first provider of HARNESS_ROUTES that offers that exact
 * model, or else a model of the same family (Harness has called the same model `deepseek-flash` and `deepseek-v4-flash`). null: no
 * route at all (not signed in, and no official model offered).
 */
export function pickRoute(options: unknown, wanted: string): RouteChoice | null {
  const option = configOption(options, 'model');
  if (!option) return null;
  const choices = choicesOf(option);
  const want = wanted.trim().toLowerCase();
  for (const provider of HARNESS_ROUTES) {
    const mine = choices.filter(choice => choice.provider === provider);
    const exact = mine.find(choice => choice.model.toLowerCase() === want);
    const same = exact ?? mine.find(choice => family(choice.model) === family(want));
    if (same) return { value: same.value, provider, model: same.model };
  }
  return null;
}

/** The value that turns thinking off, when the session offers one (`reasoning_effort` = `off`, measured); null when it does not. */
export function thinkingOff(options: unknown): { configId: string; value: string } | null {
  const option = configOption(options, 'reasoning_effort') ?? configOption(options, 'thought_level');
  if (!option || typeof option.id !== 'string') return null;
  const values: string[] = [];
  const walk = (list: unknown) => { if (Array.isArray(list)) for (const raw of list) { const item = objectAt(raw); if (!item) continue; if (Array.isArray(item.options)) walk(item.options); else if (typeof item.value === 'string') values.push(item.value); } };
  walk(option.options);
  const off = values.find(value => /^(?:off|none|disabled)$/iu.test(value));
  return off ? { configId: option.id, value: off } : null;
}

/** How good a route is: 0 is the best (HARNESS_ROUTES order). */
export function routeRank(provider: HarnessRoute): number { return HARNESS_ROUTES.indexOf(provider); }

/**
 * The route to switch to after a later answer (a `session/set_config_option` answer carries the session's options again, ACP): a better
 * route than the one in use, or null to keep it. Harness lists the account route only once it has fetched the account's models, and a
 * process's first `session/new` does not wait for that (measured 2026-11-28: the first session offered only `deepseek-official`; the
 * answer to the next request, about 0.4 s later, offered `deepseek-account` too).
 */
export function betterRoute(options: unknown, wanted: string, current: RouteChoice): RouteChoice | null {
  const later = pickRoute(options, wanted);
  return later && later.value !== current.value && routeRank(later.provider) < routeRank(current.provider) ? later : null;
}

/** The value a config option is set to now (`currentValue`), or null. */
export function currentOption(options: unknown, id: string): string | null {
  const option = configOption(options, id);
  return option && typeof option.currentValue === 'string' ? option.currentValue : null;
}
