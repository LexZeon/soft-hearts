/**
 * 「脚下的影子」 is an ordinary setting (AppSettings.groundShadow), OFF as shipped (the owner):
 * the settings page, telling her, the owner's own Claude. It takes effect at once in the small window and in full screen (every character
 * there), and in the edition the owner lives with it is switched on once; after that the setting is the truth.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { groundShadowOn, setGroundShadowOn } from '../shared/unbound/ground-shadow';
import { unboundSource } from '../electron/unbound/source';
import { instancePorts } from '../electron/unbound/company/instance-ports';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { AGENT_SETTINGS } from '../shared/safety';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { ENGLISH_SETTINGS_UI_COPY } from '../shared/foundation/ui-copy.settings.en';
import { earlyFeature, HELD_EARLY, setEarlyOn } from '../shared/foundation/early-features';
import { EarlyFeaturesLedger, earlyAccess, openStored, viewOf, type EarlyBinding } from '../electron/wiring/early-features-store-wiring';
import { storedEarlyBindings, type StoredEarlyPorts } from '../electron/wiring/early-features-stored-wiring';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER } from '../electron/profile';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { PhysicsTuningStore } from '../electron/stage/physics-tuning-store';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';

const ID = 'ground_shadow', NAME = '脚下的影子', HINT = '她站着、走着时，脚下有一小片柔和的影子。';
afterEach(() => { setGroundShadowOn(false); setEarlyOn([]); });

test('off as shipped; a profile saved before it existed has it off; only an explicit true is on; a save without it keeps the choice', () => {
  assert.equal(DEFAULT_SETTINGS.groundShadow, false);
  const read = (value: unknown) => validateSettings({ ...DEFAULT_SETTINGS, groundShadow: value } as never, DEFAULT_SETTINGS as never).groundShadow;
  const { groundShadow: _absent, ...older } = structuredClone(DEFAULT_SETTINGS);
  assert.equal(validateSettings(older as never, DEFAULT_SETTINGS as never).groundShadow, false, 'an older file');
  assert.deepEqual([read(undefined), read('yes'), read(1), read(false), read(true)], [false, false, false, false, true]);
  const on = validateSettings({ ...DEFAULT_SETTINGS, groundShadow: true } as never, DEFAULT_SETTINGS as never);
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, groundShadow: undefined }, on).groundShadow, true, 'absent keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, groundShadow: 'x' }, on).groundShadow, true, 'nonsense keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, groundShadow: false }, on).groundShadow, false);
});

test('the small window applies it at run time, both ways, no restart', () => {
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: {}, settingsGeneration: 0, modelGeneration: 1, modelUrl: 'A', motionKey: '', pendingModel: Promise.resolve(), tools: {},
    lively: { headRhythm: { set() {} } }, body: null, host: {},
  }) as InstanceType<typeof UnboundWindowStage>;
  const base = { camera: {}, model: { url: 'A' }, pet: { followMouse: true }, motionLayers: { pose: null, gesture: null, expression: null } }; // no-pet-ok: settings key
  const apply = (over: object) => { void stage.applySettings({ ...base, ...over } as never).catch(() => undefined); return groundShadowOn(); };
  assert.equal(apply({}), false, 'settings without the key: off');
  assert.equal(apply({ groundShadow: true }), true);
  assert.equal(apply({ groundShadow: false }), false);
});

test('full screen hears it with her scene, and so does every other character there', () => {
  const source = (groundShadow: boolean | undefined) => unboundSource({ ...structuredClone(DEFAULT_SETTINGS), groundShadow } as never, null);
  assert.equal(source(true).groundShadow, true);
  assert.ok(!('groundShadow' in source(false)) && !('groundShadow' in source(undefined)), 'off: the scene is what it was');
  let now = source(true);
  const extra = instancePorts({ base: { source: () => now }, port: {}, places: {}, model: { url: 'x', reviewed: false }, id: 'b' } as never);
  assert.equal(extra.source().groundShadow, true, 'another character on stage');
  now = source(false);
  assert.equal(extra.source().groundShadow, undefined, 'and off with the same switch');
  assert.match(readFileSync('electron/unbound/host.ts', 'utf8'), /\.\.\.sourceExtras\(source\)/, 'the scene carries what the source says');
  assert.match(readFileSync('src/unbound/main.ts', 'utf8'), /setGroundShadowOn\(current\.groundShadow === true\)/, 'and the page applies every scene');
});

test('the page\'s row in one line, its English, the capability table, and words the owner would use', () => {
  assert.ok(CAPABILITIES.some(entry => entry.id === ID && JSON.stringify(entry).includes('#ground-shadow')));
  assert.ok(ENGLISH_SETTINGS_UI_COPY[NAME] && ENGLISH_SETTINGS_UI_COPY[HINT]);
  assert.ok(readFileSync('src/settings/layout.ts', 'utf8').includes(`toggle("ground-shadow", uiText("${NAME}"), uiText("${HINT}"))`), 'the same checkbox as its neighbours');
  const spec = AGENT_SETTINGS.find(entry => entry.id === ID)! as unknown as (typeof AGENT_SETTINGS)[number] & { chatWords?: readonly string[] };
  assert.deepEqual([spec.kind, spec.tier, spec.chat, spec.label], ['boolean', 'reversible', 'turn', NAME], 'never in her fixed system prompt (first-token speed)');
  const heard = (line: string) => spec.chatWords!.some(word => new RegExp(word, 'i').test(line));
  for (const line of ['把脚下的影子打开', '影子关掉吧', '开一下影子', '加个影子', '不要地上那个影子', 'turn off the shadow under your feet']) assert.ok(heard(line), line);
  for (const line of ['我今天看了皮影戏', '树影很好看', 'I understand', '关于影子的那首诗', '我开心得像个影子一样跟着你', '你影子看起来很开心']) assert.ok(!heard(line), line);
});

function channel() {
  let settings = structuredClone(DEFAULT_SETTINGS);
  const handlers: Record<string, (...args: any[]) => unknown> = {
    getSettings: () => structuredClone(settings),
    saveSettings: next => { settings = validateSettings(structuredClone(next), settings); return settings; },
    getCharacterCards: () => ({ activeId: 'c', cards: [{ id: 'c', name: 'Test' }] }),
  };
  const operations = new Map<string, IpcHandler>(Object.entries(handlers).map(([name, run]) => [name, (_event: any, ...args: unknown[]) => run(...args)]));
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
  // no-pet-ok: the host bridge's own key
  const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations,
    admit: (guard, run) => { guard(); return run(); }, importCharacterCard: async () => { throw new Error('x'); },
    // no-pet-ok: the host bridge's own port name (commitPetBoolean)
    loadModel: async () => { throw new Error('x'); }, commitPetBoolean: async () => { throw new Error('x'); }, commitReadoutVolume: async () => { throw new Error('x'); },
    commitBreath: async () => { throw new Error('x'); }, replyLatency: () => [], broadcast: () => {}, interconnected: () => true });
  const asked: unknown[] = [];
  const registry = new AgentToolRegistry(createAppTools({ ...bridge, now: () => 0 }), { enabled: () => true, interconnect: () => true, confirm: async request => { asked.push(request); return true; }, notice: () => {}, called: () => {} });
  return { call: (name: string, args: unknown): Promise<any> => registry.call(name, args), settings: () => settings, asked };
}

test('the owner\'s own Claude reads it and switches it with no dialog; a value that is not a boolean is refused', async () => {
  const h = channel(), read = async () => (await h.call('list_settings', {})).result.settings.find((item: any) => item.id === ID).value;
  assert.equal(await read(), false);
  const on = await h.call('set_setting', { id: ID, value: true });
  assert.equal(on.ok, true, JSON.stringify(on));
  assert.equal(h.settings().groundShadow, true); assert.equal(await read(), true);
  assert.equal((await h.call('set_setting', { id: ID, value: 'sometimes' })).ok, false);
  assert.equal(h.settings().groundShadow, true, 'a refused value changes nothing');
  assert.equal((await h.call('set_setting', { id: ID, value: false })).ok, true);
  assert.equal(h.settings().groundShadow, false);
  assert.deepEqual(h.asked, [], 'a look only: no dialog');
});

async function world(directory: string) {
  let groundShadow = false, published = 0;
  const deform = new DeformSettingsStore(directory), tuning = new PhysicsTuningStore(directory);
  await deform.load(); await tuning.load();
  const settings = () => ({ groundShadow, voice: {} }) as never;
  const ports: StoredEarlyPorts = {
    settings: { get current() { return settings(); }, update: async change => { groundShadow = (change(settings()) as { groundShadow?: boolean }).groundShadow === true; } },
    deform, tuning, physics: { current: normalizeModelPhysicsSettings(undefined), persist: async () => {} }, publishSettings() { published++; }, publishPhysics() {},
  };
  return { bindings: new Map<string, EarlyBinding>(storedEarlyBindings(ports)), on: () => groundShadow, set: (on: boolean) => { groundShadow = on; }, published: () => published };
}
async function withProfile(name: string, run: (directory: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'shadow-')), directory = path.join(root, name);
  await mkdir(directory);
  try { await run(directory); } finally { await rm(root, { recursive: true, force: true }); }
}
const open = (directory: string, channel: string) => new EarlyFeaturesLedger(directory, earlyAccess({ channel, profileDirectory: directory, edition: 'claude', publicSnapshot: false }));

test('in the owner\'s edition it is switched on once; switched off it stays off, and nowhere else is it switched on', async () => {
  assert.equal(earlyFeature('ground-shadow')!.apply, 'stored');
  assert.ok(!HELD_EARLY.has('ground-shadow'), 'the owner said yes: not held');
  await withProfile(DEVELOPMENT_PROFILE_FOLDER, async directory => {
    const first = await world(directory), ledger = open(directory, 'development');
    await openStored(ledger, first.bindings, '2026-12-25');
    assert.equal(first.on(), true, 'the first start');
    assert.equal(viewOf(ledger, first.bindings)!.rows.find(row => row.id === 'ground-shadow')!.on, true);
    first.set(false); // the ordinary switch in settings
    const again = open(directory, 'development');
    await openStored(again, first.bindings, '2026-12-26');
    assert.equal(first.on(), false, 'not switched on a second time');
    assert.equal(viewOf(again, first.bindings)!.rows.find(row => row.id === 'ground-shadow')!.on, false, 'the section shows the setting');
    await first.bindings.get('ground-shadow')!.write!(true);
    assert.equal(first.on(), true); assert.equal(first.published(), 1, 'the windows hear it');
    await first.bindings.get('ground-shadow')!.write!(false);
    assert.equal(first.on(), false, 'and off from the section');
  });
  for (const [folder, channel] of [[PROFILE_FOLDER, 'stable'], [DEVELOPMENT_PROFILE_FOLDER, ''], ['profile', 'development']] as const) {
    await withProfile(folder, async directory => {
      const elsewhere = await world(directory);
      await openStored(open(directory, channel), elsewhere.bindings, '2026-12-25');
      assert.equal(elsewhere.on(), false, `${folder} ${channel || 'source'}`);
    });
  }
});

test('a change made in the early section reaches full screen too', () => {
  assert.match(readFileSync('electron/wiring/physics-lab-wiring.ts', 'utf8'), /publishSettings: \(\) => \{ broadcastSettings\(needs\.store\.current\); syncUnbound\(\); \}/);
});
