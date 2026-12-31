// I-307 早开的新功能: only the edition the user lives with opens them; everything else is exactly as shipped, and a test gets what it asks
// for. Temporary folders only; no Electron, no real profile.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EARLY_FEATURES, HELD_EARLY, earlyOn, earlyPageQuery, setEarlyOn, ownTapOnly } from '../shared/foundation/early-features';
import { EARLY_FEATURES_FILE, EarlyFeaturesLedger, earlyAccess, openStored, viewOf, type EarlyBinding } from '../electron/wiring/early-features-store-wiring';
import { softSwitchedOffByHand, storedEarlyBindings, type StoredEarlyPorts } from '../electron/wiring/early-features-stored-wiring';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER } from '../electron/profile';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { PhysicsTuningStore } from '../electron/stage/physics-tuning-store';
import { HerOwnFolders, type HerOwnFoldersOptions } from '../electron/initiative/her-folder/own';
import { quietContentRollOn } from '../shared/behaviors/performance/reaction-study';
import { motionJoinOn, motionStyleOn } from '../shared/behaviors/motion-style/style';
import { readsYouEnabled } from '../shared/behaviors/reads-you/knobs';
import { cheekPeekStudyOn } from '../src/unbound/window-mode/window-pinch';
import { hairPinchTrialOn } from '../src/stage/hair-pinch';
import { StageJelly } from '../src/stage/jelly/stage-jelly';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge } from '../electron/safety/agent-channel/bridge';
import { AGENT_MAX_RESULT_BYTES, AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { OWN_TIME_PIECES_LISTED } from '../electron/safety/agent-channel/tools/own-time-setting';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { EarlyFeaturesView } from '../shared/foundation/early-features';

const ALL = EARLY_FEATURES.map(item => item.id);
/** What a test's `"open": true` gives: not the rows that use more Claude usage. */
const FREE = EARLY_FEATURES.filter(item => !ownTapOnly(item)).map(item => item.id);
const gates = () => [quietContentRollOn(), cheekPeekStudyOn(), hairPinchTrialOn(), motionStyleOn(), motionJoinOn(), readsYouEnabled({}), StageJelly.next(null, null) !== null];
const SHIPPED = gates().map(() => false);

afterEach(() => setEarlyOn([]));

async function withProfile(name: string, run: (directory: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'early-')), directory = path.join(root, name);
  await mkdir(directory);
  try { await run(directory); } finally { await rm(root, { recursive: true, force: true }); }
}
const open = (directory: string, channel: string) => new EarlyFeaturesLedger(directory, earlyAccess({ channel, profileDirectory: directory, edition: 'claude', publicSnapshot: false }));

test('the register: one id per row, real days, both languages', () => {
  assert.equal(new Set(ALL).size, ALL.length);
  for (const item of EARLY_FEATURES) {
    assert.match(item.id, /^[a-z]+(-[a-z]+)*$/);
    assert.match(item.since, /^2026-\d\d-\d\d$/);
    for (const text of [item.name, item.notice]) assert.ok(text.zh && text.en, item.id);
  }
});

test('only the installed development channel on its real development profile opens everything', () => {
  const at = (channel: string, folder: string, edition = 'claude', publicSnapshot = false) => earlyAccess({ channel, profileDirectory: path.join(os.tmpdir(), folder), edition, publicSnapshot });
  assert.equal(at('development', DEVELOPMENT_PROFILE_FOLDER), 'open-edition');
  assert.equal(at('', DEVELOPMENT_PROFILE_FOLDER), 'never', 'a source run on the development profile');
  assert.equal(at('stable', DEVELOPMENT_PROFILE_FOLDER), 'release', 'a stable build shows the page');
  assert.equal(at('development', PROFILE_FOLDER), 'never', 'the stable profile');
  assert.equal(at('', PROFILE_FOLDER), 'never');
  assert.equal(at('development', DEVELOPMENT_PROFILE_FOLDER, 'gem'), 'never', 'another edition');
  assert.equal(at('stable', 'profile'), 'never');
  assert.equal(at('development', 'profile'), 'request', 'a throw-away profile');
  assert.equal(at('', 'profile'), 'request');
});

test('everywhere else every value is the shipped one, even with a request lying in a real profile', async () => {
  for (const [folder, channel] of [[DEVELOPMENT_PROFILE_FOLDER, ''], [PROFILE_FOLDER, ''], ['profile', ''], ['profile', 'development']] as const) {
    await withProfile(folder, async directory => {
      if (folder !== 'profile') await writeFile(path.join(directory, EARLY_FEATURES_FILE), '{"open": true}');
      const ledger = open(directory, channel);
      assert.deepEqual(ledger.activeIds(), [], `${folder} ${channel}`);
      assert.equal(viewOf(ledger, new Map()), null);
      setEarlyOn(ledger.activeIds());
      assert.deepEqual(gates(), SHIPPED);
      assert.deepEqual(earlyPageQuery(), {}, 'a page loads with the address it always had');
      assert.equal((await readdir(directory)).length, folder === 'profile' ? 0 : 1, 'nothing is written');
    });
  }
});

test('the edition the user lives with: every row open, the gates on', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const ledger = open(directory, 'development');
    assert.deepEqual(ledger.activeIds(), ALL.filter(id => !HELD_EARLY.has(id)));
    setEarlyOn(ledger.activeIds());
    assert.deepEqual(gates(), SHIPPED.map(() => true));
    const ids = earlyPageQuery().early!.split(',');
    assert.ok(ids.includes('hair-pinch') && ids.includes('jelly-soft') && !ids.includes('hurt'), 'the pages hear the ids that are read at their start');
  });
});

test('switched off stays off after a restart, and a row that came later is still opened; unknown fields stay', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const file = path.join(directory, EARLY_FEATURES_FILE);
    await writeFile(file, JSON.stringify({ version: 1, off: ['hurt', 'from-a-newer-version'], opened: { 'smile-eyes': '2026-12-23' }, later: 7 }));
    await open(directory, 'development').setOff('cheek-peek', true);
    const again = open(directory, 'development'); // the restart: every row not in the file counts as new
    assert.equal(again.active('hurt'), false);
    assert.equal(again.active('cheek-peek'), false);
    assert.equal(again.active('hair-pinch'), true);
    const stored = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(stored.off, ['hurt', 'from-a-newer-version', 'cheek-peek']);
    assert.equal(stored.later, 7);
    await again.setOff('cheek-peek', false);
    assert.equal(open(directory, 'development').active('cheek-peek'), true);
  });
});

test('a file that cannot be read or understood opens nothing and is not written over', async () => {
  for (const text of ['{not json', '[]', '{"version": 2}', '{"off": "all"}']) {
    await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
      const file = path.join(directory, EARLY_FEATURES_FILE);
      await writeFile(file, text);
      const ledger = open(directory, 'development');
      assert.equal(ledger.broken, true, text);
      assert.deepEqual(ledger.activeIds(), []);
      assert.deepEqual(viewOf(ledger, new Map()), { rows: [], broken: true });
      await assert.rejects(ledger.setOff('hurt', true));
      let opened = 0;
      await openStored(ledger, new Map([['smile-eyes', { open: () => { opened++; } }]]), '2026-12-23');
      assert.equal(opened, 0);
      assert.equal(await readFile(file, 'utf8'), text);
    });
  }
  const locked = new EarlyFeaturesLedger(os.tmpdir(), 'open-edition', async () => assert.fail('wrote'), () => { throw Object.assign(new Error('locked'), { code: 'EACCES' }); });
  assert.deepEqual(locked.activeIds(), []);
});

test('a test asks for all or for some', async () => {
  await withProfile('profile', async directory => {
    const file = path.join(directory, EARLY_FEATURES_FILE);
    await writeFile(file, '{"open": ["hurt", "hair-pinch", "no-such-row"]}');
    assert.deepEqual(open(directory, '').activeIds(), ['hair-pinch', 'hurt']);
    assert.deepEqual(viewOf(open(directory, ''), new Map())!.rows.map(row => [row.id, row.on, row.restart]), [['hair-pinch', true, true], ['hurt', true, false]]);
    await assert.rejects(open(directory, '').setOff('cheek-peek', false), 'a row it did not ask for cannot be switched');
    await writeFile(file, '{"open": true}');
    assert.deepEqual(open(directory, '').activeIds(), FREE, 'what uses more Claude usage is asked for by name');
    await writeFile(file, '{"open": ["pause-talk"]}');
    assert.deepEqual(open(directory, '').activeIds(), ['pause-talk']);
  });
});

async function stored(directory: string) {
  let smile = false;
  const deform = new DeformSettingsStore(directory), tuning = new PhysicsTuningStore(directory);
  await deform.load(); await tuning.load();
  const ports: StoredEarlyPorts = {
    settings: { get current() { return { smileEyesOnReturn: smile, voice: {} }; }, update: async change => { smile = change({ smileEyesOnReturn: smile, voice: {} } as never).smileEyesOnReturn === true; } },
    deform, tuning, physics: { current: normalizeModelPhysicsSettings(undefined), persist: async () => {} }, publishSettings() {}, publishPhysics() {},
  };
  return { ports, deform, tuning, smile: () => smile, set: (on: boolean) => { smile = on; } };
}
const bound = (ports: StoredEarlyPorts) => new Map<string, EarlyBinding>(storedEarlyBindings(ports));
const jellyOf = (follow: boolean, soft: boolean) => { const jelly = defaultJellyTuning(); jelly.follow.enabled = follow; jelly.soft.enabled = soft; return jelly; };
const model = (jelly: ReturnType<typeof defaultJellyTuning>) => ({ version: 1 as const, rig: '1/1/1', substepHz: 65, collisions: { chestArms: false, hairBody: true }, groups: {}, jelly });

test('the two jelly switches written at once both stay: neither starts from the other\'s old copy', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const world = await stored(directory), key = 'c'.repeat(64);
    await world.tuning.set(key, model(jellyOf(false, false)));
    const bindings = bound(world.ports);
    await Promise.all(['jelly-follow', 'jelly-soft'].map(id => bindings.get(id)!.write!(true)));
    const jelly = world.tuning.get(key)!.jelly!;
    assert.deepEqual([jelly.follow.enabled, jelly.soft.enabled], [true, true]);
  });
});

test('stored switches are opened once; afterwards the ordinary switch is the truth', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const world = await stored(directory), untouched = 'a'.repeat(64), chosen = 'b'.repeat(64);
    await world.tuning.set(untouched, model(jellyOf(false, false)));
    await world.tuning.set(chosen, model(jellyOf(true, false)));
    const ledger = open(directory, 'development'), bindings = bound(world.ports);
    await openStored(ledger, bindings, '2026-12-23');
    assert.equal(world.smile(), true);
    assert.equal(world.deform.current.enabled, true);
    for (const tool of ['box', 'press', 'eyes', 'sway'] as const) assert.equal(world.deform.current.tools[tool].enabled, true, tool);
    assert.equal(world.deform.current.tools.puff.enabled, false, 'a tool the register does not name');
    assert.deepEqual([world.tuning.get(untouched)!.jelly!.follow.enabled, world.tuning.get(untouched)!.jelly!.soft.enabled], [true, true]);
    assert.deepEqual([world.tuning.get(chosen)!.jelly!.follow.enabled, world.tuning.get(chosen)!.jelly!.soft.enabled], [true, false], 'the user chose here');
    assert.equal(JSON.parse(await readFile(path.join(directory, EARLY_FEATURES_FILE), 'utf8')).opened['soft-box'], '2026-12-23');
    // switched off with the ordinary switches, then a restart
    world.set(false);
    await world.deform.persist({ tools: { box: { enabled: false } } });
    await openStored(open(directory, 'development'), bound(world.ports), '2026-12-24');
    assert.equal(world.smile(), false);
    assert.equal(world.deform.current.tools.box.enabled, false);
    const view = viewOf(open(directory, 'development'), bound(world.ports))!;
    assert.equal(view.rows.find(row => row.id === 'soft-box')!.on, false, 'the section shows the ordinary switch');
    assert.equal(view.rows.find(row => row.id === 'soft-eyes')!.on, true);
  });
});

test('a soft layer the user switched off by hand is left alone', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const world = await stored(directory);
    await world.deform.persist({ enabled: false, tools: { puff: { enabled: true } } });
    assert.equal(softSwitchedOffByHand(world.deform.current), true);
    await openStored(open(directory, 'development'), bound(world.ports), '2026-12-23');
    assert.equal(world.deform.current.enabled, false);
    assert.equal(world.deform.current.tools.box.enabled, false);
    assert.equal(world.smile(), true);
  });
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const world = await stored(directory);
    await world.deform.persist({ softness: 0.7 });
    assert.equal(softSwitchedOffByHand(world.deform.current), false, 'only a slider moved');
  });
});

function folders(directory: string): HerOwnFolders {
  return new HerOwnFolders({ profileDirectory: () => directory, characterId: () => 'a', characterName: () => 'x', changed() {}, days: () => 3 } as unknown as HerOwnFoldersOptions);
}

test('her own folder is a layer: no choice of the user is stored, and their own "off" holds', async () => {
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const file = path.join(directory, 'her-own-folders.json');
    const own = folders(directory);
    await own.load();
    assert.equal(own.allowAsk, false);
    setEarlyOn(['own-folder']);
    assert.equal(own.allowAsk, true);
    await own.earlyToggled(false);
    await own.earlyToggled(true);
    await assert.rejects(readFile(file, 'utf8'), 'the row alone never writes a choice that would travel with her data');
    await own.setAllow(false);
    const again = folders(directory); await again.load();
    assert.equal(again.allowAsk, false, 'their own off wins over the layer');
    await again.earlyToggled(true);
    assert.equal(again.allowAsk, true, 'switched on again from the section');
    setEarlyOn([]);
    await writeFile(file, JSON.stringify({ v: 1, allowAsk: null, chars: {} }));
    const elsewhere = folders(directory); await elsewhere.load();
    assert.equal(elsewhere.allowAsk, false, 'in the stable edition nothing is asked');
  });
});

// The whole list has a size limit: over it, list_settings returns nothing at all. It did exactly that in the run that opens early.
test('list_settings still answers in the run that opens early, and does not list the section elsewhere', async () => {
  const all = async (early: EarlyFeaturesView | null, cards = [{ id: 'c', name: 'x' }], ownTimeView?: () => unknown) => {
    const handlers: Record<string, () => unknown> = { getSettings: () => structuredClone(DEFAULT_SETTINGS), getCharacterCards: () => ({ activeId: cards[0].id, cards }) };
    const operations = new Map(Object.entries(handlers).map(([name, run]) => [name, () => run()]));
    const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
    // no-pet-ok: the port's existing name
    const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations, broadcast: () => {}, interconnected: () => true, replyLatency: () => [],
      admit: (guard: () => void, run: () => unknown) => { guard(); return run(); }, ...(early ? { early: { view: () => early, set: async () => {} } } : {}) } as any);
    const registry = new AgentToolRegistry(createAppTools({ ...bridge, ...(ownTimeView ? { ownTimeView } : {}), now: () => 0 } as any), { enabled: () => true, interconnect: () => true, confirm: async () => true, notice: () => {}, called: () => {} });
    const answer: any = await registry.call('list_settings', {});
    assert.equal(answer.ok, true, JSON.stringify(answer));
    return answer.result;
  };
  const list = async (early: EarlyFeaturesView | null) => (await all(early)).settings.find((item: any) => item.id === 'early_feature');
  assert.equal(await list(null), undefined);
  const opened: EarlyFeaturesView = { broken: false, rows: EARLY_FEATURES.map(item => ({ id: item.id, on: true, since: item.since, restart: item.apply === 'start' })) };
  const open = await list(opened);
  assert.deepEqual(open.rows.map((row: any) => row.id), EARLY_FEATURES.map(item => item.id));
  // An almost empty profile says little: thirty characters and a long list of what she made in her own time must fit too.
  const cards = Array.from({ length: 30 }, (_, i) => ({ id: `character-${i}-0123456789`, name: `一位名字不短的角色${i}` }));
  const rows = Array.from({ length: 45 }, (_, i) => ({ at: 1.7e12 + i, kind: 'letter', name: cards[i % 30].name, by: 'her', status: 'done', why: '想把今天下午你说的那件事好好写下来，留着以后一起看', disposition: 'kept', letters: 1.25, estimated: true }));
  const lived = await all(opened, cards, () => ({ quota: 5, paused: false, scope: { letters: true }, week: { remaining: 3, available: 5, carried: 0, resetsAt: 1e12, source: 'subscription' }, subscription: { used: 40 }, lastSkip: null, rows }));
  assert.equal(lived.voices.characters.length, 30);
  assert.equal(lived.ownTime.piecesInAll, 45);
  assert.equal(lived.ownTime.pieces.length, OWN_TIME_PIECES_LISTED);
  assert.ok(Buffer.byteLength(JSON.stringify(lived)) < AGENT_MAX_RESULT_BYTES * 0.95, 'room is left for the next setting');
  // Nothing is said twice: the usual permission level, the two values every boolean has, a key name in front of every value and name.
  for (const item of lived.settings) {
    assert.notEqual(item.tier, 'reversible', item.id);
    if (item.kind === 'boolean') assert.equal(item.choices, undefined, item.id);
    for (const pair of [...(item.choices ?? []), ...(item.presets ?? [])]) assert.ok(Array.isArray(pair) && pair.length === 2 && typeof pair[1] === 'string', `${item.id} ${JSON.stringify(pair)}`);
  }
  assert.ok(open.rows.every((row: any) => !('on' in row)), 'which rows are on is said once, by the value');
  assert.deepEqual(lived.settings.find((item: any) => item.id === 'fps').choices.map((pair: any) => pair[0]), [24, 30, 60], 'the values that may be set are still all there');
  assert.equal(lived.settings.find((item: any) => item.id === 'drama3_monthly_limit').tier, 'confirm', 'an unusual level is still said');
  assert.deepEqual(lived.settings.filter((item: any) => 'chatWords' in item || 'chat' in item || 'cardConsent' in item), [], 'how her own chat reads the user\'s wording is not the agent\'s business');
});

test('a row held back (I-309: what the user said and she keeps, before its exam) stays off for the user until the user switches it on, and that is remembered; a test profile gets what it asks for', async () => {
  assert.ok(HELD_EARLY.has('said-words')); assert.ok([...HELD_EARLY].every(id => ALL.includes(id)));
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const first = open(directory, 'development'), row = (ledger: EarlyFeaturesLedger) => viewOf(ledger, new Map())!.rows.find(item => item.id === 'said-words')!;
    assert.equal(first.active('said-words'), false); assert.ok(!first.activeIds().includes('said-words'), 'what the parts read');
    assert.equal(row(first).on, false, 'in the list, off'); assert.ok(first.active('secret-signal'), 'the rows beside it are open');
    await first.setOff('secret-signal', true); assert.equal(open(directory, 'development').active('said-words'), false, 'another row moved');
    await first.setOff('said-words', false); assert.equal(first.active('said-words'), true);
    const again = open(directory, 'development'); assert.equal(row(again).on, true, 'after a restart');
    await again.setOff('said-words', true); assert.equal(open(directory, 'development').active('said-words'), false);
  });
  await withProfile('profile', async directory => {
    await writeFile(path.join(directory, EARLY_FEATURES_FILE), '{"open": ["said-words"]}');
    assert.deepEqual(open(directory, 'development').activeIds(), ['said-words']);
  });
});
