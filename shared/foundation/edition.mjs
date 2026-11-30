// I-246 step 1: the edition file's one loader. shared/foundation/edition.json says what this edition is; everything that names the
// product, its folders, shortcuts, ids or the agent reads it through this module (the app through scripts/lib/app-identity.mjs and
// shared/foundation/assistant-name.ts, plain scripts directly). The PowerShell and .cmd launchers cannot import it: the lines they
// show are checked against it by scripts/lib/edition-launchers.mjs instead.
//
// Plain JavaScript with a JSON import so that the renderer (Vite), the host (esbuild), tests (tsx) and plain `node` scripts all load
// the same file; the packaged channel shim loads it from resources/shared/foundation/ (package.json extraResources).
//
// The schema is closed and holds names only. Every leaf is a string (the schema number aside), at a fixed key: an unknown key, a
// boolean or a number is refused, so the file cannot carry a switch, a default or a limit (I-246 plan section 7, line 1;
// tests/edition-file.test.ts). The slots are the groups of the brain interface (handbook/brain-interface.md): the file only says which
// agent is plugged into each; what a slot must provide, and the code that provides it, live in the slot's own modules.
import RAW_EDITION from './edition.json' with { type: 'json' };
import { LACKABLE, parseLacks, parseModels } from './edition-features.mjs';

/**
 * I-246 shared pieces (item 7): how an agent is signed in, a closed list (optional; 'program' when absent). 'program': the user's own
 * program, signed in by itself (Claude Code). 'api-key': the app talks to the agent's interface directly, and the user types that
 * agent's API key into the settings page; it is kept encrypted in the main process only (electron/brain/agent-key/). Not a switch: it
 * turns nothing on and holds no key, only says which way the user signs in.
 */
export const SIGN_IN = Object.freeze(['program', 'api-key']);

/** Slot -> brain interface group (handbook/brain-interface.md). Groups 5 (install) to 7 have no slot: install reads the names. */
export const SLOT_GROUPS = Object.freeze({ chat: 1, smallCalls: 2, channel: 3, tasks: 4 });
export const CHANNELS = Object.freeze(['stable', 'development']);

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const APP_ID = /^[a-z0-9]+(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const COMMAND = /^[a-z0-9][a-z0-9._-]{0,39}$/;
// Shown names: one line, no control characters, nothing Windows refuses in a file name (product and shortcut names become files).
const SHOWN = /^[^\u0000-\u001f\u007f\\/:*?"<>|]{1,64}$/u;
// The product name also becomes the executable and is written into the ASCII-only launchers (scripts/lib/edition-copies.mjs).
const PRODUCT = /^(?![^\\/:*?"<>|]*[\\/:*?"<>|])[\x20-\x7e]{1,64}$/;
const windowsName = name => String(name).replace(/[. ]+$/u, '').toLowerCase();

function fail(where, what) { throw Error(`Edition file: ${where} ${what}.`); }
function objectAt(value, where, keys, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(where, 'must be an object');
  const extra = Object.keys(value).filter(key => !keys.includes(key) && !optional.includes(key));
  if (extra.length) fail(where, `has a field the edition file cannot hold (${extra.join(', ')})`);
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(where, `is missing ${key}`);
  return value;
}
function text(value, where, pattern) {
  if (typeof value !== 'string') fail(where, 'must be a string');
  if (!pattern.test(value) || value !== value.trim()) fail(where, `is not a valid name (${JSON.stringify(value).slice(0, 80)})`);
  return value;
}
function distinct(values, where) {
  if (new Set(values.map(windowsName)).size !== values.length) fail(where, 'must all differ (Windows ignores case and trailing dots)');
}

/** The one shape the file may have: [path, rule] for every field. Exported so the test can pin it. */
export const EDITION_FIELDS = Object.freeze([
  'about', 'schema', 'id',
  'product.name', 'product.packageName', 'product.appId',
  'product.profileFolders.stable', 'product.profileFolders.development',
  'product.shortcuts.stable', 'product.shortcuts.development', 'product.shortcuts.source',
  'product.channelServers.stable', 'product.channelServers.development',
  'agents.<id>.name', 'agents.<id>.program', 'agents.<id>.command',
  'slots.chat', 'slots.smallCalls', 'slots.channel', 'slots.tasks',
  // I-246 step 3 (shared/foundation/edition-features.mjs): the agent's model names, and the features this edition lacks.
  'agents.<id>.models.chat', 'agents.<id>.models.chatLabel', 'agents.<id>.models.small', 'agents.<id>.models.picture', 'agents.<id>.models.choices.<model>',
  'lacks[]',
  // I-246 shared pieces (item 5): which of the agent's model names take pictures (optional; a list of its own names).
  'agents.<id>.models.pictures[]',
  // I-246 shared pieces (item 7): how the agent is signed in (optional; SIGN_IN).
  'agents.<id>.signIn',
]);
/** The fields a file may leave out (each has a value it means then). */
export const OPTIONAL_EDITION_FIELDS = Object.freeze(['agents.<id>.models.pictures[]', 'agents.<id>.signIn']);

function deepFreeze(value) {
  if (value && typeof value === 'object') { for (const inner of Object.values(value)) deepFreeze(inner); Object.freeze(value); }
  return value;
}

/** Checks a parsed edition file and returns a frozen copy; throws on anything outside the closed schema. */
export function parseEdition(raw) {
  const top = objectAt(raw, 'the file', ['about', 'schema', 'id', 'product', 'agents', 'slots', 'lacks']);
  if (typeof top.about !== 'string') fail('about', 'must be a string');
  if (top.schema !== 1) fail('schema', 'must be 1');
  const product = objectAt(top.product, 'product', ['name', 'packageName', 'appId', 'profileFolders', 'shortcuts', 'channelServers']);
  const folders = objectAt(product.profileFolders, 'product.profileFolders', [...CHANNELS]);
  const shortcuts = objectAt(product.shortcuts, 'product.shortcuts', [...CHANNELS, 'source']);
  const servers = objectAt(product.channelServers, 'product.channelServers', [...CHANNELS]);
  for (const channel of CHANNELS) {
    text(folders[channel], `product.profileFolders.${channel}`, SLUG);
    text(servers[channel], `product.channelServers.${channel}`, SLUG);
  }
  for (const key of [...CHANNELS, 'source']) {
    text(shortcuts[key], `product.shortcuts.${key}`, SHOWN);
    if (!shortcuts[key].toLowerCase().endsWith('.lnk')) fail(`product.shortcuts.${key}`, 'must end with .lnk');
  }
  distinct(CHANNELS.map(channel => folders[channel]), 'product.profileFolders');
  distinct(Object.values(shortcuts), 'product.shortcuts');
  distinct(CHANNELS.map(channel => servers[channel]), 'product.channelServers');
  const agents = top.agents;
  if (!agents || typeof agents !== 'object' || Array.isArray(agents) || !Object.keys(agents).length) fail('agents', 'must name at least one agent');
  for (const [id, agent] of Object.entries(agents)) {
    text(id, 'an agent id', SLUG);
    objectAt(agent, `agents.${id}`, ['name', 'program', 'command', 'models'], ['signIn']);
    if (agent.signIn !== undefined && !SIGN_IN.includes(agent.signIn)) fail(`agents.${id}.signIn`, `must be one of ${SIGN_IN.join(', ')}`);
    text(agent.name, `agents.${id}.name`, SHOWN);
    text(agent.program, `agents.${id}.program`, SHOWN);
    text(agent.command, `agents.${id}.command`, COMMAND);
  }
  const slots = objectAt(top.slots, 'slots', Object.keys(SLOT_GROUPS));
  for (const slot of Object.keys(SLOT_GROUPS))
    if (typeof slots[slot] !== 'string' || !Object.hasOwn(agents, slots[slot])) fail(`slots.${slot}`, 'must name one of the agents');
  const unused = Object.keys(agents).filter(id => !Object.values(slots).includes(id));
  if (unused.length) fail('agents', `has agents no slot uses (${unused.join(', ')})`);
  return deepFreeze({
    about: top.about, schema: 1, id: text(top.id, 'id', SLUG),
    product: {
      name: text(product.name, 'product.name', PRODUCT), packageName: text(product.packageName, 'product.packageName', SLUG),
      appId: text(product.appId, 'product.appId', APP_ID),
      profileFolders: { stable: folders.stable, development: folders.development },
      shortcuts: { stable: shortcuts.stable, development: shortcuts.development, source: shortcuts.source },
      channelServers: { stable: servers.stable, development: servers.development },
    },
    agents: Object.fromEntries(Object.entries(agents).map(([id, agent]) => [id, { name: agent.name, program: agent.program, command: agent.command,
      models: parseModels(agent.models, `agents.${id}.models`), signIn: agent.signIn ?? 'program' }])),
    slots: Object.fromEntries(Object.keys(SLOT_GROUPS).map(slot => [slot, slots[slot]])),
    lacks: parseLacks(top.lacks),
  });
}

/** This edition. */
export const EDITION = parseEdition(RAW_EDITION);

/** The agent plugged into a slot: { id, name (shown in sentences), program (the program shown by name), command (what is run) }. */
export function slotAgent(slot, edition = EDITION) {
  if (!Object.hasOwn(SLOT_GROUPS, slot)) throw Error('Unknown slot.');
  const id = edition.slots[slot];
  return { id, ...edition.agents[id] };
}

/**
 * I-246 step 3: whether this edition has a feature it could lack (shared/foundation/edition-features.mjs LACKABLE: 'tasks',
 * 'assistant'). Callers only ever hide or refuse because of it; nothing is turned on.
 */
export function editionHas(feature, edition = EDITION) {
  if (!Object.hasOwn(LACKABLE, feature)) throw Error('Unknown feature.');
  return !edition.lacks.includes(feature);
}
/**
 * I-246 step 3: the profile folder is this edition's development folder (its last segment, Windows rules: case and trailing dots or
 * spaces do not count). The channel's development server name goes with it (electron/safety/agent-channel/setup-text.ts).
 */
export function isDevelopmentProfile(profileDirectory, edition = EDITION) {
  const folder = (String(profileDirectory).replace(/[\\/]+$/u, '').split(/[\\/]/u).pop() ?? '');
  return windowsName(folder) === windowsName(edition.product.profileFolders.development);
}
/** The sentence said where a feature this edition lacks would have been; null when it has it. */
export function editionLacksText(feature, edition = EDITION) {
  return editionHas(feature, edition) ? null : LACKABLE[feature].said;
}

/** This edition's agent per slot, frozen: SLOT_AGENTS.chat.name is the name shown in sentences ("your Claude"). */
export const SLOT_AGENTS = Object.freeze(Object.fromEntries(Object.keys(SLOT_GROUPS).map(slot => [slot, Object.freeze(slotAgent(slot))])));
/**
 * I-246 deep: the agent whose API key the settings page takes (electron/brain/agent-key/): the chat slot's agent when it signs in with
 * a key; otherwise the first agent of the file that does (an edition whose chat agent signs in with its own program and keeps a direct
 * agent with a key as its fallback: deep); otherwise the chat slot's agent, which then wants no key (the Claude edition).
 */
export function keyAgent(edition = EDITION) {
  const chat = slotAgent('chat', edition);
  if (chat.signIn === 'api-key') return chat;
  const id = Object.keys(edition.agents).find(agent => edition.agents[agent].signIn === 'api-key');
  return id ? { id, ...edition.agents[id] } : chat;
}
/** This edition's key agent, frozen (keyAgent). */
export const KEY_AGENT = Object.freeze(keyAgent());
/**
 * I-246 fifth batch: the key agent's name when it is a fallback beside a chat agent that signs in another way (deep: DeepSeek beside
 * DeepSeek Harness), so the sign-in and install hints can say where the fallback is; null on every other edition (the Claude edition).
 */
export const KEY_FALLBACK_NAME = KEY_AGENT.id !== SLOT_AGENTS.chat.id ? KEY_AGENT.name : null;
