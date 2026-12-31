// Review c627: a page always says whose it is, also when her profile cannot be read ("both unknown" is not "the same one"), and what the
// agent channel lists of the characters is cut to what fits and says so, never dropped whole. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { userProfileScopeId, type UserProfileScope } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { AgentToolRegistry, AGENT_MAX_RESULT_BYTES } from '../electron/safety/agent-channel/registry';
import { AGENT_TOOLS } from '../shared/safety/agent-channel';
import { CHARACTER_TEXT_LIMITS, MAX_CHARACTER_CARDS } from '../shared/cards/character-cards';
import { ProfileViewGate } from '../src/memory/ProfileViewGate';
import { makeWorld } from './helpers/app-tools-world';
import { wiringFunction } from './helpers/wiring-source';
import ts from 'typescript';

const A = { characterId: 'a', providerScope: 'scope' }, B = { characterId: 'b', providerScope: 'scope' };
const refused = /用户画像已变化/u;
/** Nobody's profile can be read: the store says so by throwing, or by giving nothing. */
function unreadable(how: 'throws' | 'nothing') {
  let current: UserProfileScope | null = A;
  const told: unknown[] = [];
  const store = { activate: async () => { if (how === 'throws') throw Error('unreadable'); return null; }, deactivate() {}, dispose() {}, view() { throw Error('not ready'); } };
  const profiles = new UserProfileManagement(store as never, page => { told.push(page); }, () => current);
  return { profiles, told, stage: (scope: UserProfileScope | null) => { current = scope; }, switchTo: async (scope: UserProfileScope) => { profiles.suspendScope(); current = scope; await profiles.activate(scope); } };
}

for (const how of ['throws', 'nothing'] as const) test(`two characters whose profiles cannot be read (the store ${how === 'throws' ? 'throws' : 'gives nothing'}): each has her own page, and a change made on one never reaches the other`, async () => {
  const w = unreadable(how);
  await w.profiles.activate(A);
  const a = userProfileScopeId(A), b = userProfileScopeId(B);
  assert.deepEqual(w.told.at(-1), { scopeId: a, unreadable: true }, 'the window is told whose page it is, and nothing else');
  assert.deepEqual(w.profiles.page(), w.told.at(-1)); assert.equal(w.profiles.get(), null);
  w.profiles.assertPage(a); // her own page still takes a name, an alarm cancelled, a milestone cleared
  w.profiles.suspendScope();
  for (const page of [a, b, null, undefined]) assert.throws(() => w.profiles.assertPage(page), refused, 'under way: nobody\'s');
  await w.switchTo(B);
  for (const page of [a, null, undefined, '']) assert.throws(() => w.profiles.assertPage(page), refused, String(page));
  w.profiles.assertPage(b);
  w.stage(null);
  for (const page of [a, b, null]) assert.throws(() => w.profiles.assertPage(page), refused, 'nobody on stage');
  assert.equal(w.profiles.page(), null);
  w.stage(B); w.profiles.dispose();
  for (const page of [b, null]) assert.throws(() => w.profiles.assertPage(page), refused, 'the app is closing');
});

test('whose page it is reaches the window before what waited for the switch is read', async () => {
  const w = unreadable('throws'), order: string[] = [];
  await w.profiles.activate(A); w.profiles.suspendScope();
  const read = w.profiles.settled().then(() => { order.push(`read on ${(w.told.at(-1) as { scopeId: string } | null)?.scopeId}`); });
  w.stage(B); await w.profiles.activate(B); await read;
  assert.deepEqual(order, [`read on ${userProfileScopeId(B)}`]);
  w.profiles.dispose();
});

test('with no profile part to ask, no page is taken for the one on stage', () => {
  const code = ts.transpileModule(wiringFunction('assertShownPage').replace(/^export /u, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const check = (userProfileManagement: unknown) => new Function('userProfileManagement', 'PROFILE_PAGE_CHANGED', `${code}\nreturn assertShownPage;`)(userProfileManagement, '用户画像已变化') as (page: unknown) => void;
  for (const page of [null, undefined, 'x']) assert.throws(() => check(undefined)(page), refused);
  const asked: unknown[] = []; check({ assertPage: (page: unknown) => { asked.push(page); } })('x');
  assert.deepEqual(asked, ['x']);
});

test('the window keeps an unreadable page apart from nobody\'s, and from an older profile that comes late', () => {
  const gate = new ProfileViewGate(), profile = (scopeId: string, generation: number) => ({ scopeId, generation, revision: 0, enabled: true, entries: [], diary: [], upcoming: [] }) as never;
  gate.event(profile('a', 3)); assert.equal(gate.page, 'a');
  gate.event(null); assert.equal(gate.page, null);
  gate.event({ scopeId: 'b', unreadable: true }); assert.equal(gate.page, 'b'); assert.equal(gate.view, null);
  assert.equal(gate.event(profile('a', 3)), false); assert.equal(gate.page, 'b');
  const early = gate.sequence; gate.event(null); assert.equal(gate.snapshot(early, { scopeId: 'b', unreadable: true }), false); assert.equal(gate.page, null);
  gate.event(profile('c', 4)); assert.equal(gate.page, 'c');
});

// ---------------------------------------------------------------- the agent channel

function channel(count: number, long: boolean, active = 0) {
  const world = makeWorld();
  const cards = Array.from({ length: count }, (_, i) => ({ id: `card-${String(i).padStart(2, '0')}-0123456789abcdef`, name: long ? '名'.repeat(CHARACTER_TEXT_LIMITS.name) : `角色${i}`,
    modelName: (long ? '模'.repeat(240) : '模型') })); // a file name may be 255 characters long
  world.state.cards = { activeId: cards[active]!.id, revision: 1, cards } as never;
  if (long) world.state.recycle = Array.from({ length: 400 }, (_, i) => ({ id: `entry-${i}-${'0'.repeat(24)}`, characterId: 'c'.repeat(36), characterName: '名'.repeat(80), part: 'chat' as const, label: '聊天记忆', deletedAt: 2e12 - i, expiresAt: 2.1e12 }));
  const registry = new AgentToolRegistry(createAppTools(world.bridge, world.options), { enabled: () => true, interconnect: () => true, confirm: async () => true });
  return { world, call: (tool: string, args: object = {}) => registry.call(tool, args) as Promise<any> };
}

test('list_characters lists what fits, always the one who is here, and says how many it left out', async () => {
  const usual = await channel(3, false).call('list_characters');
  assert.deepEqual(Object.keys(usual.result), ['activeId', 'characters'], 'an ordinary answer is as it was');
  assert.equal(usual.result.characters.length, 3);
  const full = await channel(MAX_CHARACTER_CARDS, true, MAX_CHARACTER_CARDS - 1).call('list_characters');
  assert.equal(full.ok, true, JSON.stringify(full).slice(0, 200));
  const { characters, charactersInAll, charactersNotListed, listed } = full.result;
  assert.ok(Buffer.byteLength(JSON.stringify(full.result)) <= AGENT_MAX_RESULT_BYTES);
  assert.ok(characters.length > MAX_CHARACTER_CARDS / 2 && characters.length < MAX_CHARACTER_CARDS, `${characters.length} listed`);
  assert.equal(charactersInAll, MAX_CHARACTER_CARDS); assert.equal(charactersNotListed, MAX_CHARACTER_CARDS - characters.length);
  assert.match(listed, /没列/u);
  assert.equal(characters.filter((row: any) => row.active).length, 1, 'the one who is here is the last card and still listed');
});

test('with everything the user has at its longest, no list of the channel is dropped whole', async () => {
  const full = channel(MAX_CHARACTER_CARDS, true), names = AGENT_TOOLS.filter(tool => tool.tier === 'read').map(tool => tool.name);
  assert.ok(names.includes('list_characters') && names.includes('list_recycle_bin'));
  const calls: [string, object][] = names.map(name => [name, {}]);
  for (const category of (await full.call('read_handbook')).result.categories) calls.push(['read_handbook', { category: category.id ?? category.category }]);
  assert.ok(calls.length > names.length);
  for (const [name, args] of calls) assert.notEqual((await full.call(name, args)).error?.code, 'too_large', `${name} ${JSON.stringify(args)}`);
});

test('a setting of the character\'s own, asked for while no character is chosen, is not given to whoever is there next', async () => {
  const w = channel(2, false);
  const chosen = w.world.state.cards.activeId; w.world.state.cards.activeId = 'nobody';
  const answer = await w.call('set_setting', { id: 'slow_warm_up', value: true });
  assert.equal(answer.ok, false); assert.match(answer.error.message, /没有选中角色/u);
  w.world.state.cards.activeId = chosen;
  assert.equal((await w.call('set_setting', { id: 'slow_warm_up', value: true })).ok, true);
});
