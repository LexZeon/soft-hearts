// I-246 step 3: the two parts of the edition file (shared/foundation/edition.json) that are not plain names, checked here so the
// loader (edition.mjs) stays one closed schema.
//
// - `agents.<id>.models`: the model names an agent offers (brain interface group 2, the names only): the one her chat uses when
//   nothing was chosen (`chat`, shown as `chatLabel`), the other choices the settings page offers (`choices`: model name -> label),
//   and the small-call tiers (`small`, the quick judgements; `picture`, the quick judgements that carry a picture). What a name means
//   to the program stays with the slot's own code (shared/brain/claude-model.ts).
// - `lacks`: the features this edition does not have at all. A closed vocabulary (LACKABLE): each word only takes a feature away
//   (its entrances are hidden, its settings do not show, the channel's tools for it say this edition does not have it). No word can
//   turn anything on, and none names a sense, spending or a default: tests/edition-lacks.test.ts checks every word, and that the
//   settings defaults (senses and task execution included) are the same under an edition that lacks everything.
//
// Plain JavaScript without imports, so the renderer, the host, the tests and plain node scripts load the same file.

/**
 * What an edition may lack: brain-interface group, and the sentence said where the feature would have been (the channel's tools, the
 * handbook, a refused call). Order is the order shown.
 */
export const LACKABLE = Object.freeze({
  tasks: Object.freeze({ group: 4, said: '这一版没有任务执行（读写文件、运行命令），这一项不存在。' }),
  assistant: Object.freeze({ group: 3, said: '这一版没有控制窗口里的助手，也就没有靠它做的「转换成英文 / 中文角色」，这一项不存在。' }),
});
export const LACKABLE_WORDS = Object.freeze(Object.keys(LACKABLE));

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,79}$/;
// The same rule as edition.mjs's shown names: one line, nothing Windows refuses in a file name.
const SHOWN = /^[^\u0000-\u001f\u007f\\/:*?"<>|]{1,64}$/u;
const MODEL_KEYS = ['chat', 'chatLabel', 'small', 'picture', 'choices'];
// I-246 shared pieces (item 5): which of the agent's own model names take pictures (a list of names, not a switch: no sense is turned
// on by it; the user's perception switches decide whether a picture is ever taken). Optional: an agent without it takes none.
const OPTIONAL_MODEL_KEYS = ['pictures'];
const MAX_CHOICES = 12;

function fail(where, what) { throw Error(`Edition file: ${where} ${what}.`); }
function name(value, where, pattern) {
  if (typeof value !== 'string') fail(where, 'must be a string');
  if (!pattern.test(value) || value !== value.trim()) fail(where, `is not a valid name (${JSON.stringify(value).slice(0, 80)})`);
  return value;
}
const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** Checks `agents.<id>.models` and returns a frozen copy (choices keep their order). */
export function parseModels(raw, where) {
  if (!plainObject(raw)) fail(where, 'must be an object');
  const extra = Object.keys(raw).filter(key => !MODEL_KEYS.includes(key) && !OPTIONAL_MODEL_KEYS.includes(key));
  if (extra.length) fail(where, `has a field the edition file cannot hold (${extra.join(', ')})`);
  for (const key of MODEL_KEYS) if (!Object.hasOwn(raw, key)) fail(where, `is missing ${key}`);
  const chat = name(raw.chat, `${where}.chat`, MODEL);
  if (!plainObject(raw.choices)) fail(`${where}.choices`, 'must be an object (model name -> label)');
  const entries = Object.entries(raw.choices);
  if (entries.length > MAX_CHOICES) fail(`${where}.choices`, `has more than ${MAX_CHOICES} models`);
  const seen = new Set([chat.toLowerCase()]);
  const choices = {};
  for (const [model, label] of entries) {
    name(model, `${where}.choices`, MODEL);
    if (seen.has(model.toLowerCase())) fail(`${where}.choices`, `names ${model} twice (the chat model is the first choice already)`);
    seen.add(model.toLowerCase());
    choices[model] = name(label, `${where}.choices.${model}`, SHOWN);
  }
  const small = name(raw.small, `${where}.small`, MODEL), picture = name(raw.picture, `${where}.picture`, MODEL);
  return Object.freeze({
    chat, chatLabel: name(raw.chatLabel, `${where}.chatLabel`, SHOWN), small, picture,
    choices: Object.freeze(choices),
    pictures: parsePictures(raw.pictures, `${where}.pictures`, [chat, small, picture, ...Object.keys(choices)]),
  });
}

/** `pictures`: a list of the agent's own model names (each once); absent: none. Returns a frozen copy. */
function parsePictures(raw, where, own) {
  if (raw === undefined) return Object.freeze([]);
  if (!Array.isArray(raw)) fail(where, 'must be a list of model names');
  if (raw.length > MAX_CHOICES + 3) fail(where, 'names too many models');
  const known = new Set(own.map(model => model.toLowerCase()));
  const seen = new Set();
  for (const model of raw) {
    name(model, where, MODEL);
    if (!known.has(model.toLowerCase())) fail(where, `names a model the agent does not offer (${model})`);
    if (seen.has(model.toLowerCase())) fail(where, `names ${model} twice`);
    seen.add(model.toLowerCase());
  }
  return Object.freeze([...raw]);
}

/**
 * I-246 shared pieces (item 5): whether `model` (what the chat process is started with; '' or unknown names take nothing) is one the
 * agent's edition-file models list as taking pictures. Case does not count, nor Claude Code's 1M-context suffix.
 */
export function modelTakesPictures(models, model) {
  const value = String(model ?? '').trim().toLowerCase().replace(/\[1m\]$/, '');
  return !!value && models.pictures.some(listed => listed.toLowerCase() === value);
}

/** The names text written for this repository says: the Claude edition's agent and its program. */
export const WRITTEN_AGENT = Object.freeze({ name: 'Claude', program: 'Claude Code' });
/** The agent's names are the ones text is written with (nothing to swap). */
export function writtenAgentNames(agent) {
  return agent.name === WRITTEN_AGENT.name && agent.program === WRITTEN_AGENT.program;
}
/**
 * Text written with the Claude edition's agent names (the copy tables, the channel catalog) in another agent's names: the program
 * first, so "Claude Code" does not become "<name> Code". The same text, unchanged, when the agent is the written one.
 */
export function swapAgentNames(text, agent) {
  if (writtenAgentNames(agent)) return text;
  return text.replace(/\bClaude(?: Code)?\b/g, found => found === WRITTEN_AGENT.program ? agent.program : agent.name);
}

/** Checks `lacks`: a list of words from LACKABLE, each once. Returns a frozen copy in LACKABLE's order. */
export function parseLacks(raw) {
  if (!Array.isArray(raw)) fail('lacks', 'must be a list');
  for (const word of raw) {
    if (typeof word !== 'string') fail('lacks', 'must hold words only');
    if (!Object.hasOwn(LACKABLE, word)) fail('lacks', `names something an edition cannot lack (${JSON.stringify(word).slice(0, 40)})`);
  }
  if (new Set(raw).size !== raw.length) fail('lacks', 'names a feature twice');
  return Object.freeze(LACKABLE_WORDS.filter(word => raw.includes(word)));
}
