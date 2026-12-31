// I-307: the rows that use a little more Claude usage are open too, in the edition the user lives with. What must
// hold: each one is really on where its own code asks; once only; the user's "off", wherever it was said, stays; no quieter way on than the
// spending dialog; a test profile's `"open": true` starts no spending. Temporary folders only.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EARLY_FEATURES, EARLY_NEEDS, HELD_EARLY, setEarlyOn } from '../shared/foundation/early-features';
import { EARLY_FEATURES_FILE, EarlyFeaturesLedger, openStored, viewOf } from '../electron/wiring/early-features-store-wiring';
import { alarmsEarlyBinding, momentWaits, storedEarlyBindings } from '../electron/wiring/early-features-stored-wiring';
import { DEVELOPMENT_PROFILE_FOLDER } from '../electron/profile';
import { SettingsStore } from '../electron/settings/settings';
import { AssetRegistry } from '../electron/foundation/assets';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { ModelPhysicsSettingsStore } from '../electron/stage/model-physics-settings';
import { AlarmSwitch } from '../electron/initiative/moments/alarm-switch';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { herDayRunKnobs } from '../electron/memory/her-day/page-dev';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { alarmSentence } from '../shared/behaviors/alarms/prompt';
import { PAUSE_TALK_SYSTEM_PROMPT } from '../shared/behaviors/pause-talk/choose';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge } from '../electron/safety/agent-channel/bridge';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { earlyRowHint } from '../src/settings/early-features-panel';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { runStandIn, standInTimeout } from './helpers/app-stand-in/spawn';

const STORED = ['pause-talk', 'wait-for-answer', 'call-early-think', 'her-alarms', 'hair-physics'];
const SPENDS = EARLY_FEATURES.filter(item => item.spends).map(item => item.id);
afterEach(() => { setEarlyOn([]); setUiLanguage('zh-CN'); });

const secret = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (bytes: Buffer) => bytes.toString() };

/** One start of the app on this profile: the real stores, read again from their files. */
async function start(directory: string) {
  const settings = new SettingsStore(directory, secret as never, new AssetRegistry());
  await settings.load();
  const deform = new DeformSettingsStore(path.join(directory, 'deform-settings.json')), physics = new ModelPhysicsSettingsStore(path.join(directory, 'physics-settings.json'));
  await deform.load(); await physics.load();
  const alarms = new AlarmSwitch(() => path.join(directory, 'her-alarms.json'));
  const bindings = new Map(storedEarlyBindings({ settings, deform, physics, tuning: { keys: () => [] } as never, publishSettings() {}, publishPhysics() {} }));
  bindings.set('her-alarms', alarmsEarlyBinding(alarms));
  const ledger = new EarlyFeaturesLedger(directory, 'open-edition');
  const on = () => ({ 'pause-talk': settings.current.voice.pauseTalk === true, 'wait-for-answer': settings.current.waitForAnswer === true,
    'call-early-think': settings.current.callEarlyThink === true, 'her-alarms': alarms.on, 'hair-physics': physics.current.hair.enabled });
  return { settings, physics, alarms, bindings, ledger, on, open: (day = '2026-12-24', log: (line: string) => void = () => {}) => openStored(ledger, bindings, day, log) };
}
async function withProfile(run: (directory: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'early-spending-')), directory = path.join(root, DEVELOPMENT_PROFILE_FOLDER);
  await mkdir(directory);
  try { await run(directory); } finally { await rm(root, { recursive: true, force: true }); }
}
const all = (value: boolean) => Object.fromEntries(STORED.map(id => [id, value]));

test('the five stored rows go on once in the user\'s edition; what the user switched off where it lives stays off after every restart', async () => {
  await withProfile(async directory => {
    const first = await start(directory);
    assert.deepEqual(first.on(), all(false), 'as shipped');
    const before = structuredClone(first.settings.current.voice);
    await first.open();
    assert.deepEqual(first.on(), all(true));
    assert.deepEqual({ ...first.settings.current.voice, pauseTalk: undefined }, { ...before, pauseTalk: undefined }, 'nothing else of the voice settings moved');
    assert.equal(first.physics.current.chest.enabled, false, 'the chest was not part of the yes');
    const second = await start(directory);
    assert.deepEqual(second.on(), all(true), 'written to the files');
    // The user, in each thing's own setting (the settings page, a word to her and the agent channel all end here).
    await second.settings.update(current => ({ ...current, waitForAnswer: false, callEarlyThink: false, voice: { ...current.voice, pauseTalk: false } }));
    await second.alarms.set(false);
    await second.physics.persist({ hair: { enabled: false } });
    for (const day of ['2026-12-25', '2027-01-30']) {
      const later = await start(directory);
      await later.open(day);
      assert.deepEqual(later.on(), all(false), day);
      assert.deepEqual(viewOf(later.ledger, later.bindings)!.rows.filter(row => STORED.includes(row.id)).map(row => row.on), STORED.map(() => false), 'and the section says so');
    }
  });
});

test('switched off in the section: also in its own setting, and it stays', async () => {
  await withProfile(async directory => {
    const first = await start(directory);
    await first.open();
    for (const id of STORED) { await first.ledger.setOff(id, true); await first.bindings.get(id)!.write!(false); }
    const later = await start(directory);
    await later.open('2026-12-25');
    assert.deepEqual(later.on(), all(false));
  });
});

test('an earlier "off" that can be recognized is left: her alarms once switched, hair physics once set and switched off', async () => {
  await withProfile(async directory => {
    const before = await start(directory);
    await before.alarms.set(false);
    await before.physics.persist({ hair: { enabled: false, strength: 0.4 } });
    const now = await start(directory);
    await now.open();
    assert.deepEqual(now.on(), { ...all(true), 'her-alarms': false, 'hair-physics': false });
    const later = await start(directory);
    await later.open('2026-12-25');
    assert.equal(later.alarms.on, false);
  });
  await withProfile(async directory => {
    await writeFile(path.join(directory, 'her-alarms.json'), '{"version": 1, "on"');
    const now = await start(directory);
    await now.open();
    assert.equal(now.alarms.on, false);
    assert.equal(await readFile(path.join(directory, 'her-alarms.json'), 'utf8'), '{"version": 1, "on"', 'a damaged choice is not written over');
  });
});

test('a row whose opening cannot be written down is not opened (a later "off" could not be kept); one that fails to open is tried again', async () => {
  let opened = 0;
  const bindings = new Map([['pause-talk', { open: () => { opened += 1; } }]]);
  const full = new EarlyFeaturesLedger('nowhere', 'open-edition', async () => { throw new Error('disk full'); }, () => '{}');
  await openStored(full, bindings, '2026-12-24', () => {});
  assert.equal(opened, 0);
  const files: string[] = [];
  const ledger = new EarlyFeaturesLedger('nowhere', 'open-edition', async (_file, text) => { files.push(String(text)); }, () => '{}');
  await openStored(ledger, new Map([['pause-talk', { open: () => { throw new Error('busy'); } }]]), '2026-12-24', () => {});
  assert.equal(ledger.wasOpened('pause-talk'), false);
  assert.deepEqual(JSON.parse(files.at(-1)!).opened, {});
});

test('her day hangs on its row, and waits: off in the user\'s edition until they tick it', async () => {
  assert.equal(herDayRunKnobs(HER_DAY_KNOBS, 'off').live.writing, false, 'as shipped');
  setEarlyOn(['her-day']);
  assert.equal(herDayRunKnobs(HER_DAY_KNOBS, 'off').live.writing, true);
  assert.equal(HER_DAY_KNOBS.live.writing, false);
  assert.ok(HELD_EARLY.has('her-day'));
  await withProfile(async directory => {
    const ledger = new EarlyFeaturesLedger(directory, 'open-edition');
    assert.equal(ledger.active('her-day'), false);
    await ledger.setOff('her-day', false);
    assert.equal(new EarlyFeaturesLedger(directory, 'open-edition').active('her-day'), true);
  });
});

test('a test profile that asks for everything gets none of the rows that use Claude usage; one it names it gets', () => {
  const asked = (open: unknown) => new EarlyFeaturesLedger('nowhere', 'request', async () => {}, () => JSON.stringify({ open })).activeIds();
  assert.deepEqual(asked(true).filter(id => SPENDS.includes(id)), []);
  assert.ok(asked(true).includes('hair-physics'));
  assert.deepEqual(asked(['her-alarms']), ['her-alarms']);
});

// early_feature asks for the user's words only. For these rows that would be a way round the dialog that says what they cost.
test('the agent channel cannot switch a spending row on through early_feature, not even past the catalog; off it can', async () => {
  const set: Array<[string, boolean]> = [];
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
  const operations = new Map(Object.entries({ getSettings: () => structuredClone(DEFAULT_SETTINGS), getCharacterCards: () => ({ activeId: 'c', cards: [{ id: 'c', name: 'x' }] }) }));
  // no-pet-ok: the port's existing name
  const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations, broadcast: () => {}, interconnected: () => true, replyLatency: () => [],
    admit: (guard: () => void, run: () => unknown) => { guard(); return run(); },
    early: { view: () => ({ broken: false, rows: EARLY_FEATURES.map(item => ({ id: item.id, on: false, since: item.since, restart: false })) }), set: async (id: string, on: boolean) => { set.push([id, on]); } } } as any);
  let dialogs = 0;
  const registry = new AgentToolRegistry(createAppTools({ ...bridge, now: () => 0 } as any), { enabled: () => true, interconnect: () => true, confirm: async () => { dialogs += 1; return true; }, notice: () => {}, called: () => {} });
  const call = (value: string): Promise<any> => registry.call('set_setting', { id: 'early_feature', value, userWords: '按推荐' });
  for (const id of SPENDS) {
    assert.equal((await call(`${id}:on`)).ok, false, id);
    await assert.rejects(async () => { await (bridge as any).setEarlyFeature(id, true, () => {}); }, /额度/u, `${id}: the host refuses it too`);
    assert.equal((await call(`${id}:off`)).ok, true, id);
  }
  assert.deepEqual(set, SPENDS.map(id => [id, false]));
  assert.equal((await call('hair-physics:on')).ok, true);
  assert.deepEqual(set.at(-1), ['hair-physics', true]);
  assert.equal(dialogs, 0);
});

test('a row that is on but still lacks something says so first, in both languages; one that is off or complete does not', () => {
  const ledger = new EarlyFeaturesLedger('nowhere', 'open-edition', async () => {}, () => '{}');
  let recognition = false;
  const row = (on: boolean) => viewOf(ledger, new Map([['call-early-think', { read: () => on }]]), new Map([['call-early-think', () => recognition ? null : 'local-recognition' as const]]))!.rows.find(item => item.id === 'call-early-think')!;
  assert.equal(row(true).waitsFor, 'local-recognition');
  assert.ok(earlyRowHint(row(true)).startsWith(EARLY_NEEDS['local-recognition'].zh));
  assert.equal(row(false).waitsFor, undefined);
  setUiLanguage('en');
  assert.ok(earlyRowHint(row(true)).startsWith(EARLY_NEEDS['local-recognition'].en));
  assert.doesNotMatch(earlyRowHint(row(true)), /[\u4e00-\u9fff]/u);
  recognition = true;
  assert.equal(row(true).waitsFor, undefined);
});

// The whole of electron/main.ts on stand-ins: nothing here tells a part that it is on, only the profile's own file does.
test('in the running app: the rows are really on (the prompt, the small calls, the settings), and without them nothing of it is there', { timeout: standInTimeout(2) }, async () => {
  const run = (open: unknown) => runStandIn({ files: { [EARLY_FEATURES_FILE]: JSON.stringify({ open }) }, methods: ['getSettings', 'getModelPhysicsSettings', 'getChannelGates'], waitMs: 1500,
    env: { STAND_IN_PROMPTS: '1', STAND_IN_REPLY_MS: '700', STAND_IN_DICE: '0', STAND_IN_MORE_TURNS: '3', LOCALAPPDATA: path.join(os.tmpdir(), 'early-spending-no-components') } });
  const seen = (report: Awaited<ReturnType<typeof run>>) => {
    const settings = report.methods!.getSettings.value as any, physics = report.methods!.getModelPhysicsSettings.value as any, small = report.prompts!.filter(item => item.model === 'haiku');
    return {
      pauseAsked: small.some(item => item.system === PAUSE_TALK_SYSTEM_PROMPT), waitAsked: small.some(item => /wait/u.test(item.system + item.prompt) && item.system !== PAUSE_TALK_SYSTEM_PROMPT),
      alarmsTold: report.prompts!.some(item => item.prompt.includes(alarmSentence())), settings: [settings.voice.pauseTalk === true, settings.waitForAnswer === true, settings.callEarlyThink === true], hair: physics.hair.enabled,
    };
  };
  const on = await run([...STORED, 'her-day']);
  assert.deepEqual(on.uncaught, []);
  assert.deepEqual(seen(on), { pauseAsked: true, waitAsked: true, alarmsTold: true, settings: [true, true, true], hair: true });
  const rows = (on.methods!.getChannelGates.value as any).early.rows as { id: string; on: boolean; waitsFor?: string }[];
  assert.ok(rows.every(row => row.on));
  assert.equal(rows.find(row => row.id === 'call-early-think')!.waitsFor, 'local-recognition', 'a fresh profile has no local recognition yet, and the section says so');
  assert.equal(rows.find(row => row.id === 'her-day')!.waitsFor, 'recording');
  const free = await run(true);
  assert.deepEqual(seen(free), { pauseAsked: false, waitAsked: false, alarmsTold: false, settings: [false, false, false], hair: true });
});

// Review 2026-12-24. The rows are opened one after another; the section and the agent channel can already be answering then.
test('switched off while the others are still being opened: that row is not opened after all', async () => {
  const opened: string[] = [];
  const ledger = new EarlyFeaturesLedger('nowhere', 'open-edition', async () => {}, () => '{}');
  await openStored(ledger, new Map([
    ['pause-talk', { open: async () => { opened.push('pause-talk'); await ledger.setOff('wait-for-answer', true); } }],
    ['wait-for-answer', { open: () => { opened.push('wait-for-answer'); } }],
  ]), '2026-12-24', () => {});
  assert.deepEqual(opened, ['pause-talk']);
  // … also while the row's own mark is being written.
  let writes = 0;
  const slow: EarlyFeaturesLedger = new EarlyFeaturesLedger('nowhere', 'open-edition', async () => { if (++writes === 1) void slow.setOff('pause-talk', true); }, () => '{}');
  await openStored(slow, new Map([['pause-talk', { open: () => { opened.push('again'); } }]]), '2026-12-24', () => {});
  assert.deepEqual(opened, ['pause-talk']);
});

// Her alarms are not idle while she cannot speak by herself: every chat turn still carries their paragraph (usage), only the clock is silent.
test('her alarms, when she cannot speak by herself: the section does not say nothing happens, and says the usage goes on', () => {
  const alarms = new HerAlarms({ store: new AlarmStore(() => null), characterId: () => 'c', on: () => true, journal: () => {} });
  assert.ok(alarms.chatTurn('你好').includes(alarmSentence()), 'the paragraph is in the prompt: nothing there asks whether she may speak');
  const rows = viewOf(new EarlyFeaturesLedger('nowhere', 'open-edition', async () => {}, () => '{}'), new Map(), new Map(momentWaits(() => false)))!.rows;
  const row = rows.find(item => item.id === 'her-alarms')!;
  assert.equal(row.waitsFor, 'alarms-silent');
  assert.match(EARLY_NEEDS[row.waitsFor!].zh, /用量/u);
  assert.match(EARLY_NEEDS[row.waitsFor!].en, /usage/u);
  assert.equal(rows.find(item => item.id === 'wait-for-answer')!.waitsFor, 'speaks-herself');
});
