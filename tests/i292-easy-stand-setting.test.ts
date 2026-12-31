/**
 * I-292 (the owner's answer of) is a setting (AppSettings.easyStand), ON by default, turned off at any time: the
 * settings page, telling her (the catalog entry's words), the owner's own Claude (set_setting easy_stand). It switches her stance
 * (shared/behaviors/stance/) at run time through setStanceOn. How she glides when it is turned: tests/stance-owners.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { setStanceOn, stanceOn } from '../shared/behaviors/stance';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { AGENT_SETTINGS } from '../shared/safety';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { settingValue } from '../electron/safety/agent-channel/tools/setting-values';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { ENGLISH_SETTINGS_UI_COPY } from '../shared/foundation/ui-copy.settings.en';

const ID = 'easy_stand', NAME = '她站着时松一点';

test('on by default; a profile saved before it existed gets it on; only an explicit false is off', () => {
  assert.equal(DEFAULT_SETTINGS.easyStand, true);
  const read = (value: unknown) => validateSettings({ ...DEFAULT_SETTINGS, easyStand: value } as never, DEFAULT_SETTINGS as never).easyStand;
  const { easyStand: _absent, ...older } = structuredClone(DEFAULT_SETTINGS);
  assert.equal(validateSettings(older as never, DEFAULT_SETTINGS as never).easyStand, true, 'an older file');
  assert.equal(validateSettingsSave(older as never, older as never).easyStand, true, 'and its first save');
  assert.equal(read('no'), true); assert.equal(read(0), true); assert.equal(read(true), true);
  assert.equal(read(false), false);
});

test('turned off, it stays off: written, read back at the next start, and kept by a save that does not send it', () => {
  const saved = JSON.parse(JSON.stringify(validateSettings({ ...DEFAULT_SETTINGS, easyStand: false } as never, DEFAULT_SETTINGS as never)));
  assert.equal(saved.easyStand, false, 'written');
  assert.equal(validateSettings(saved, DEFAULT_SETTINGS as never).easyStand, false, 'read back');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, easyStand: undefined }, saved).easyStand, false, 'absent keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, easyStand: 'x' }, saved).easyStand, false, 'nonsense keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, easyStand: true }, saved).easyStand, true);
});

test('the small window\'s stage applies it at run time, both ways, no restart', () => {
  const stage = Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: {}, settingsGeneration: 0, modelGeneration: 1, modelUrl: 'A', motionKey: '', pendingModel: Promise.resolve(), tools: {},
    lively: { headRhythm: { set() {} } }, body: null, host: {},
  }) as InstanceType<typeof UnboundWindowStage>;
  const base = { camera: {}, model: { url: 'A' }, pet: { followMouse: true }, motionLayers: { pose: null, gesture: null, expression: null } }; // no-pet-ok: settings key
  const apply = (over: object) => { void stage.applySettings({ ...base, ...over } as never).catch(() => undefined); return stanceOn(); };
  try {
    assert.equal(stanceOn(), false, 'nothing said yet (full screen, tools): off');
    assert.equal(apply({}), true, 'settings without the key read as on');
    assert.equal(apply({ easyStand: false }), false, 'off at once');
    assert.equal(apply({ easyStand: true }), true, 'and on again at once');
  } finally { setStanceOn(null); }
});

test('the page\'s row, its English, the capability table, and words the owner would use', () => {
  assert.ok(CAPABILITIES.some(entry => entry.id === ID), 'a capability row with its settings element');
  assert.ok(ENGLISH_SETTINGS_UI_COPY[NAME]);
  const spec = AGENT_SETTINGS.find(entry => entry.id === ID)! as unknown as (typeof AGENT_SETTINGS)[number] & { chatWords?: readonly string[]; choices: readonly { value: unknown }[] };
  assert.deepEqual([spec.kind, spec.tier, spec.chat, spec.label], ['boolean', 'reversible', 'turn', NAME], 'never in her fixed system prompt (first-token speed)');
  assert.deepEqual(spec.choices.map(choice => choice.value), [true, false]);
  const heard = (line: string) => spec.chatWords!.some(word => new RegExp(word, 'i').test(line));
  for (const line of ['你站得太直了', '换回以前的站姿吧', '别像立正一样', 'you stand so stiff']) assert.ok(heard(line), line);
  for (const line of ['我站在厨房里', '我们站着聊了一会儿', 'I understand']) assert.ok(!heard(line), line);
  const read = (easyStand: boolean | undefined) => settingValue(ID as never, { ...DEFAULT_SETTINGS, easyStand } as never, undefined as never, undefined as never);
  assert.deepEqual([read(undefined), read(true), read(false)], [true, true, false]);
});

// ---------------------------------------------------------------- the agent channel (read_handbook / list_settings / set_setting), end to end over fake ports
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


test('the owner\'s own Claude reads it and turns it off and on with no dialog; a value that is not a boolean is refused', async () => {
  const h = channel(), read = async () => (await h.call('list_settings', {})).result.settings.find((item: any) => item.id === ID).value;
  assert.equal(await read(), true);
  const off = await h.call('set_setting', { id: ID, value: false });
  assert.equal(off.ok, true, JSON.stringify(off));
  assert.equal(h.settings().easyStand, false); assert.equal(await read(), false);
  assert.equal((await h.call('set_setting', { id: ID, value: 'sometimes' })).ok, false);
  assert.equal(h.settings().easyStand, false, 'a refused value changes nothing');
  assert.equal((await h.call('set_setting', { id: ID, value: true })).ok, true);
  assert.equal(h.settings().easyStand, true);
  assert.deepEqual(h.asked, [], 'a look only: no dialog');
});
