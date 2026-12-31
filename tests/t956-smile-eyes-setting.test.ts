// T-956 (12-19 answer, "按推荐"): the 「她回头看你时，笑眼先松一点」 reaction has a setting (AppSettings.smileEyesOnReturn), default off, reachable from the
// settings page, from chat (the catalog entry's words) and from the owner's own Claude (set_setting / list_settings). It drives
// PERFORMANCE_KNOBS.reaction at run time through setReactionStudyEnabled. Docs: docs/claude/2026-12-19-i298-call-dot-t956-switch.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { PERFORMANCE_KNOBS, reactionStudyOn, setReactionStudyEnabled } from '../shared/behaviors/performance';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { validateSettings } from '../electron/settings/validation';
import { AGENT_SETTINGS } from '../shared/safety';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { settingValue } from '../electron/safety/agent-channel/tools/setting-values';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { ENGLISH_SETTINGS_UI_COPY } from '../shared/foundation/ui-copy.settings.en';

const ID = 'smile_eyes_on_return';

test('the knob itself stays off; the setting defaults to off', () => {
  assert.equal(PERFORMANCE_KNOBS.reaction.enabled, false);
  assert.equal(DEFAULT_SETTINGS.smileEyesOnReturn, false);
});

test('an older profile (no such key) and a nonsense value read as off; only an explicit true is on', () => {
  const read = (value: unknown) => validateSettings({ ...DEFAULT_SETTINGS, smileEyesOnReturn: value } as never, DEFAULT_SETTINGS as never).smileEyesOnReturn;
  assert.equal(validateSettings({ ...DEFAULT_SETTINGS, smileEyesOnReturn: undefined } as never, DEFAULT_SETTINGS as never).smileEyesOnReturn, false);
  assert.equal(read('yes'), false);
  assert.equal(read(1), false);
  assert.equal(read(false), false);
  assert.equal(read(true), true);
});

function stageWith() {
  return Object.assign(Object.create(UnboundWindowStage.prototype), {
    options: {}, settingsGeneration: 0, modelGeneration: 1, modelUrl: 'A', motionKey: '', pendingModel: Promise.resolve(), tools: {},
    lively: { headRhythm: { set() {} } }, body: null, host: {},
  }) as InstanceType<typeof UnboundWindowStage>;
}
const base = { camera: {}, model: { url: 'A' }, pet: { followMouse: true }, motionLayers: { pose: null, gesture: null, expression: null } }; // no-pet-ok: settings key

test('the small window\'s stage applies it at run time, both ways, and off falls back to the knob', async () => {
  const stage = stageWith();
  try {
    assert.equal(reactionStudyOn(), false);
    void stage.applySettings({ ...base, smileEyesOnReturn: true } as never).catch(() => undefined);
    assert.equal(reactionStudyOn(), true, 'on at once, no restart');
    void stage.applySettings({ ...base, smileEyesOnReturn: false } as never).catch(() => undefined);
    assert.equal(reactionStudyOn(), false, 'and off again at once');
    void stage.applySettings({ ...base, smileEyesOnReturn: true } as never).catch(() => undefined);
    void stage.applySettings({ ...base } as never).catch(() => undefined);
    assert.equal(reactionStudyOn(), false, 'a settings object without the key reads as off');
  } finally { setReactionStudyEnabled(null); }
});

test('the agent channel lists it as a plain boolean the owner\'s Claude may set directly, offered in chat only on the turn that asks', () => {
  const spec = AGENT_SETTINGS.find(entry => entry.id === ID)!;
  assert.ok(spec, 'in the catalog');
  assert.equal(spec.kind, 'boolean');
  assert.equal(spec.tier, 'reversible');
  assert.equal(spec.chat, 'turn', 'never in her fixed system prompt (first-token speed)');
  assert.ok(spec.label.includes('笑眼'));
  assert.deepEqual(spec.choices.map(choice => choice.value), [true, false]);
  assert.ok((spec as { chatWords?: readonly string[] }).chatWords?.some(word => new RegExp(word).test('让她回头看我的时候笑眼松一点')), 'telling her in words the owner would use reaches it');
});

test('list_settings reads the value in force', () => {
  const read = (smileEyesOnReturn: boolean | undefined) => settingValue(ID as never, { ...DEFAULT_SETTINGS, smileEyesOnReturn } as never, undefined as never, undefined as never);
  assert.equal(read(undefined), false);
  assert.equal(read(false), false);
  assert.equal(read(true), true);
});

test('the settings page row is in the take-me-there table and has English', () => {
  assert.ok(CAPABILITIES.some(entry => entry.id === ID), 'a capability row with its settings element');
  assert.ok(ENGLISH_SETTINGS_UI_COPY['她回头看你时，笑眼先松一点']);
});

test('a settings save that does not send it (or sends nonsense) keeps the stored choice; one that sends a boolean changes it', async () => {
  const { validateSettingsSave } = await import('../electron/settings/save-form');
  const stored = { ...DEFAULT_SETTINGS, smileEyesOnReturn: true };
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, smileEyesOnReturn: undefined }, stored).smileEyesOnReturn, true, 'absent keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, smileEyesOnReturn: 'x' }, stored).smileEyesOnReturn, true, 'nonsense keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, smileEyesOnReturn: false }, stored).smileEyesOnReturn, false);
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, smileEyesOnReturn: true }, { ...DEFAULT_SETTINGS }).smileEyesOnReturn, true);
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

test('the owner\'s own Claude reads it (off by default) and sets it with no words and no dialog, both ways; a value that is not a boolean is refused', async () => {
  const h = channel();
  const read = async () => (await h.call('list_settings', {})).result.settings.find((item: any) => item.id === ID);
  assert.equal((await read()).value, false);
  const on = await h.call('set_setting', { id: ID, value: true });
  assert.equal(on.ok, true, JSON.stringify(on));
  assert.equal(h.settings().smileEyesOnReturn, true);
  assert.equal((await read()).value, true);
  assert.deepEqual(h.asked, [], 'a look only: no dialog');
  assert.equal((await h.call('set_setting', { id: ID, value: 'sometimes' })).ok, false);
  assert.equal(h.settings().smileEyesOnReturn, true, 'a refused value changes nothing');
  assert.equal((await h.call('set_setting', { id: ID, value: false })).ok, true);
  assert.equal(h.settings().smileEyesOnReturn, false);
});
