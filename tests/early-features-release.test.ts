// I-307 in the published edition: the real register, real stores, real files in temporary folders named like a real profile. Every row is
// shown; what costs no more Claude usage is on; what costs more (and HELD_IN_RELEASE) waits for the user; what the user switched off stays off.
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { moodWordsOn } from '../electron/mood/mood-words';
import { registerGreetingVoice } from '../electron/wiring/greeting-voice-wiring';
import { GREETING_VOICE_KNOBS } from '../shared/voice';
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';
import { wireCallListen } from '../electron/wiring/call-listen-wiring';
import { onPage } from '../src/settings/panel-search';
import { sectionForLocation } from '../src/settings/panel-registry';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EARLY_FEATURES, HELD_EARLY, ON_IN_RELEASE, earlyFeature, ownTapOnly, setEarlyOn } from '../shared/foundation/early-features';
import { EARLY_FEATURES_FILE, EarlyFeaturesLedger, earlyAccess, openStored, viewOf } from '../electron/wiring/early-features-store-wiring';
import { stageNeeds, storedEarlyBindings, type StoredEarlyPorts } from '../electron/wiring/early-features-stored-wiring';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER } from '../electron/profile';
import { DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { ModelPhysicsSettingsStore } from '../electron/stage/model-physics-settings';
import { EarlyFeaturesPanel } from '../src/settings/early-features-panel';
import { SWITCH_MARKS, markSwitches } from '../src/settings/experimental-tag';
import { earlyRowId } from '../src/settings/early-ids';
import { searchPanel } from '../src/settings/panel-search';
import { EARLY_LEVELS, OTHER_LEVELS } from '../shared/foundation/early-levels';

/** The eighteen, written out here once more: a change to the list is a change somebody meant. */
const EIGHTEEN = ['motion-style', 'smile-eyes', 'quiet-content-roll', 'body-acts', 'music-body', 'caught-looking', 'secret-signal', 'half-gesture', 'watch-together',
  'forehead', 'falling-asleep', 'window-inertia', 'cheek-peek', 'real-looking', 'camera-unbound', 'mood-show', 'call-listen', 'own-folder'];
const OFF_AT_FIRST = new Set(EARLY_FEATURES.map(item => item.id).filter(id => !EIGHTEEN.includes(id)));
const ON_AT_FIRST = EARLY_FEATURES.map(item => item.id).filter(id => !OFF_AT_FIRST.has(id));

afterEach(() => setEarlyOn([]));

async function withProfile(name: string, run: (directory: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'release-')), directory = path.join(root, name);
  await mkdir(directory);
  try { await run(directory); } finally { await rm(root, { recursive: true, force: true }); }
}
const published = (directory: string, channel = 'stable') =>
  new EarlyFeaturesLedger(directory, earlyAccess({ channel, profileDirectory: directory, edition: 'claude', publicSnapshot: true }));

/** The stored switches as a start of the published edition wires them (physics-lab-wiring.ts). */
async function start(directory: string) {
  const deform = new DeformSettingsStore(directory), physics = new ModelPhysicsSettingsStore(path.join(directory, 'model-physics.json'));
  await deform.load(); await physics.load();
  let settings = { smileEyesOnReturn: false, groundShadow: false, waitForAnswer: false, callEarlyThink: false, voice: { pauseTalk: false } };
  const ports: StoredEarlyPorts = {
    settings: { get current() { return settings; }, update: async change => { settings = change(settings as never) as never; } },
    deform, physics, tuning: { keys: () => [], get: () => null, change: async () => {} },
    publishSettings: () => {}, publishPhysics: () => {},
  };
  const ledger = published(directory), bindings = new Map(storedEarlyBindings(ports));
  await openStored(ledger, bindings, '2026-12-31', () => {});
  return { ledger, bindings, deform, physics, settings: () => settings };
}

test('exactly the eighteen are on at first, none of them one that uses more Claude usage', () => {
  assert.deepEqual([...ON_IN_RELEASE].sort(), [...EIGHTEEN].sort());
  for (const id of ON_IN_RELEASE) assert.ok(earlyFeature(id) && !earlyFeature(id)!.spends, id);
  // 0.2.2 wrote the hair, soft-layer and lab files without saying whether an "off" was chosen: none of their rows may open by itself.
  for (const id of ON_IN_RELEASE) assert.ok(!earlyFeature(id)!.gates.some(gate => /^(deform|physics|jelly):/.test(gate) && earlyFeature(id)!.apply === 'stored'), id);
});

test('the published edition is every real profile of the Claude edition, whatever started it', () => {
  const at = (channel: string, folder: string, edition = 'claude') => earlyAccess({ channel, profileDirectory: path.join(os.tmpdir(), folder), edition, publicSnapshot: true });
  for (const [channel, folder] of [['stable', PROFILE_FOLDER], ['', PROFILE_FOLDER], ['', DEVELOPMENT_PROFILE_FOLDER], ['development', DEVELOPMENT_PROFILE_FOLDER]] as const) assert.equal(at(channel, folder), 'release', `${channel} ${folder}`);
  assert.equal(at('', 'profile'), 'request');
  assert.equal(at('stable', 'profile'), 'never');
  for (const edition of ['open', 'gem', 'deep']) assert.equal(at('stable', PROFILE_FOLDER, edition), 'never', edition);
  const own = (channel: string, folder: string) => earlyAccess({ channel, profileDirectory: path.join(os.tmpdir(), folder), edition: 'claude' });
  assert.equal(own('stable', PROFILE_FOLDER), 'release', 'a stable build of the private repository shows the page too');
  assert.equal(own('', PROFILE_FOLDER), 'never', 'a source run of the private repository');
  assert.equal(own('development', DEVELOPMENT_PROFILE_FOLDER), 'open-edition');
});

test('a fresh install: all rows shown, the free ones on, the ones that cost more off', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const run = await start(directory);
    assert.deepEqual(run.ledger.activeIds(), ON_AT_FIRST);
    const view = viewOf(run.ledger, run.bindings, new Map())!;
    assert.deepEqual(view.rows.map(row => row.id), EARLY_FEATURES.map(item => item.id));
    for (const row of view.rows) assert.equal(row.on, !OFF_AT_FIRST.has(row.id), row.id);
    assert.deepEqual(run.settings(), { smileEyesOnReturn: true, groundShadow: false, waitForAnswer: false, callEarlyThink: false, voice: { pauseTalk: false } });
    assert.equal(run.physics.current.hair.enabled, false);
    assert.equal(run.deform.current.enabled, false);
  });
});

test('one that costs more is on only after the user switches it on, and that holds after a restart', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const run = await start(directory);
    for (const id of ['her-day', 'reminder-by-ear', 'nearly-said']) await run.ledger.setOff(id, false);
    const again = published(directory);
    for (const id of ['her-day', 'reminder-by-ear', 'nearly-said']) assert.equal(again.active(id), true, id);
    assert.equal(again.active('hears-settings'), false);
  });
});

test('what the user switched off stays off after a restart', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const first = await start(directory);
    await first.ledger.setOff('mood-show', true);
    await first.ledger.setOff('soft-box', false);
    await first.bindings.get('soft-box')!.write!(true);
    await first.ledger.setOff('soft-box', true);
    await first.bindings.get('soft-box')!.write!(false);
    await first.bindings.get('hair-physics')!.write!(false);
    const again = await start(directory);
    assert.equal(again.ledger.active('mood-show'), false);
    assert.equal(again.ledger.active('soft-box'), false);
    assert.equal(again.deform.current.tools.box.enabled, false);
    assert.equal(again.physics.current.hair.enabled, false);
  });
});

test('from 0.2.2: what the user had on stays on and says so, what they turned off stays off', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    await writeFile(path.join(directory, 'deform-settings.json'), JSON.stringify({ version: 1, enabled: false }));
    await writeFile(path.join(directory, 'model-physics.json'), JSON.stringify({ version: 1, settings: { hair: { enabled: true } } }));
    const run = await start(directory);
    assert.equal(run.deform.current.enabled, false);
    assert.equal(run.physics.current.hair.enabled, true);
    assert.equal(viewOf(run.ledger, run.bindings, new Map())!.rows.find(row => row.id === 'hair-physics')!.on, true);
  });
});

test('rows that are only felt once something else is on say so', () => {
  const ports = { physics: { current: { hair: { enabled: false } } }, settings: { current: { smileEyesOnReturn: false } }, unbound: () => false, developer: () => false };
  const needs = new Map(stageNeeds(ports as never));
  assert.equal(needs.get('hair-pinch')!(), 'hair-physics');
  assert.equal(needs.get('mmd-springs')!(), 'hair-physics');
  assert.equal(needs.get('quiet-content-roll')!(), 'smile-eyes');
  assert.equal(needs.get('forehead')!(), 'unbound-entry');
  assert.equal(needs.get('model-parts')!(), 'developer-mode');
});

test('a mark that cannot be written opens nothing', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const ledger = new EarlyFeaturesLedger(directory, 'release', async () => { throw new Error('disk full'); });
    let opened = 0;
    await openStored(ledger, new Map([['ground-shadow', { open: () => { opened++; } }]]), '2026-12-31', () => {});
    assert.equal(opened, 0);
    assert.equal(await readFile(path.join(directory, EARLY_FEATURES_FILE), 'utf8').catch(() => 'none'), 'none');
  });
});

class Node0 { children: Node0[] = []; textContent = ''; className = ''; title = ''; open = false; id = ''; ontoggle: (() => void) | null = null;
  constructor(readonly tag: string) {} get ownerDocument() { return { createElement: (tag: string) => new Node0(tag) }; }
  append(...nodes: Node0[]) { this.children.push(...nodes); } replaceChildren(...nodes: Node0[]) { this.children = nodes; } setAttribute() {}
  all(tag: string): Node0[] { return this.children.flatMap(node => [...(node.tag === tag ? [node] : []), ...node.all(tag)]); } }

test('every row has its level, the unproven ones say what is not settled', () => {
  assert.deepEqual(Object.keys(EARLY_LEVELS).sort(), EARLY_FEATURES.map(item => item.id).sort());
  for (const [id, entry] of Object.entries(EARLY_LEVELS)) {
    assert.ok(entry.level === 'works' || entry.level === 'open', id);
    if (entry.level === 'open') assert.ok(entry.note?.zh && entry.note.en, id);
    if (entry.note) assert.doesNotMatch(entry.note.zh + entry.note.en, /\d{4}-\d\d|\d+-\d\d|用户/u, id);
  }
});

test('the page shows the two blocks, a tag per row and the sentence of an unproven one', () => {
  const root = new Node0('div');
  const view = { broken: false, rows: EARLY_FEATURES.map(item => ({ id: item.id, on: ON_IN_RELEASE.has(item.id), since: '2026-12-25', restart: false })) };
  new EarlyFeaturesPanel(root as never, view, async () => view, () => {});
  assert.deepEqual(root.all('h4').map(node => node.textContent), ['基本能用', '有待考究']);
  assert.equal(root.all('h3')[0]!.textContent, '实验功能');
  const tags = root.all('span').filter(node => node.className === 'experimental-tag');
  assert.equal(tags.length, EARLY_FEATURES.length);
  const open = EARLY_FEATURES.filter(item => EARLY_LEVELS[item.id]!.level === 'open').length;
  assert.equal(root.all('small').filter(node => node.className === 'experimental-unsettled').length, EARLY_FEATURES.filter(item => EARLY_LEVELS[item.id]!.note).length);
  assert.equal(tags.filter(node => node.textContent === '实验 · 有待考究').length, open);
});

test('every switch a register row has of its own is marked, and every mark names a real switch', () => {
  const stored = EARLY_FEATURES.filter(item => item.gates.some(gate => /^(settings|deform|physics):/.test(gate))).map(item => item.id);
  const marked = new Set(SWITCH_MARKS.flatMap(mark => [...mark.ids]));
  assert.deepEqual([...stored, 'her-alarms', 'her-day'].filter(id => !marked.has(id)), []);
  const source = ['src/settings/layout.ts', 'src/settings/soft-layer-page.ts', 'src/memory/WaitForAnswerSection.ts', 'src/memory/HerAlarmsSection.ts', 'src/memory/HerDayPanel.ts', 'src/settings/panel-registry.ts', 'src/mood/ReactionsPanel.ts', 'src/mood/MoodJudgePanel.ts', 'src/senses/FaceCheckPanel.ts', 'src/settings/channel-gates-panel.ts', 'src/settings/speech-beats-switch.ts', 'src/settings/soft-touch-gate.ts']
    .map(file => readFileSync(file, 'utf8')).join('\n');
  for (const mark of SWITCH_MARKS) {
    assert.ok(mark.ids.every(id => earlyFeature(id) || Object.hasOwn(OTHER_LEVELS, id)), mark.at);
    const id = mark.at.split(' ')[0]!.slice(1);
    assert.ok(source.includes(id) || mark.at === '#channel-gate-unbound-entry' && source.includes("'channel-gate-unbound-entry'") || id.startsWith('soft-tool-') && source.includes('soft-tool-${tool}-enabled'), mark.at);
  }
});

test('a tag is put once beside a switch, right after its name and before the description', async t => {
  const browser = await testBrowser();
  if (!browser) return t.skip('no browser here');
  try {
    const page = await browser.newPage();
    await page.setContent('<label><span><strong>名字</strong><small>说明</small></span><input id="physics-hair-enabled" type="checkbox"></label>');
    const built = await build({ stdin: { contents: "import { markSwitches } from './src/settings/experimental-tag'; markSwitches(document); markSwitches(document);", resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife' });
    await page.addScriptTag({ content: built.outputFiles[0]!.text });
    assert.equal(await page.evaluate(() => document.querySelector('strong')!.textContent), '名字实验 · 基本能用');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.experimental-tag').length), 1);
  } finally { await browser.close(); }
});

test('a row the file could not keep stays as the file has it, also through the next write', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    let fail = false;
    const ledger = new EarlyFeaturesLedger(directory, 'release', async (file, text) => { if (fail) throw new Error('disk full'); await writeFile(file, text); });
    fail = true;
    const first = ledger.setOff('paid-short-lines', false), second = ledger.setOff('mood-show', true);
    await assert.rejects(first); await assert.rejects(second);
    assert.equal(ledger.active('paid-short-lines'), false);
    assert.equal(ledger.active('mood-show'), true);
    fail = false;
    await ledger.setOff('forehead', true);
    const kept = JSON.parse(await readFile(path.join(directory, EARLY_FEATURES_FILE), 'utf8'));
    assert.deepEqual(kept.off, ['forehead']);
    assert.deepEqual(kept.on ?? [], []);
  });
});

test('knows-others counts from the first time it is switched on in the published edition', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const ledger = new EarlyFeaturesLedger(directory, 'release');
    assert.equal(ledger.onSince('knows-others'), null);
    await ledger.setOff('knows-others', false, 1234);
    assert.equal(ledger.onSince('knows-others'), 1234);
    await ledger.setOff('knows-others', false, 9999);
    assert.equal(ledger.onSince('knows-others'), 1234, 'on already: the start stays');
  });
});

test('listening over her says what it needs when recognition is not local', async () => {
  await withProfile(PROFILE_FOLDER, async directory => {
    const voiceRoute = { engine: 'remote' };
    wireCallListen({ voiceRoute, voiceCall: {}, localReady: () => true } as never);
    const ledger = new EarlyFeaturesLedger(directory, 'release');
    const row = () => viewOf(ledger, new Map())!.rows.find(item => item.id === 'call-listen')!;
    assert.equal(row().waitsFor, 'local-recognition');
    voiceRoute.engine = 'local';
    assert.equal(row().waitsFor, undefined);
  });
});

test('a search hit for a row this run has no page element for is left out', () => {
  const hits = searchPanel('捏头发', text => text);
  assert.ok(hits.some(hit => hit.target === earlyRowId('hair-pinch')));
  assert.equal(onPage(hits, () => false).some(hit => hit.target.startsWith('early-')), false);
  assert.ok(onPage(hits, () => true).length === hits.length);
});

test('a jelly part switched on in the lab shows on the page', () => {
  const bindings = storedEarlyBindings({ settings: { current: {} }, deform: { current: { tools: {} } }, physics: { current: { hair: {} } },
    tuning: { keys: () => ['m'], get: () => ({ jelly: { follow: { enabled: true }, soft: { enabled: false } } }) } } as never);
  const read = new Map(bindings);
  assert.equal(read.get('jelly-follow')!.read!(), true);
  assert.equal(read.get('jelly-soft')!.read!(), undefined, 'nobody switched it on: the list answers');
});

test('each feature is found by its name in either language, and 实验 finds the list', () => {
  const same = (text: string) => text;
  for (const item of EARLY_FEATURES) for (const query of [item.name.zh, item.name.en]) assert.ok(searchPanel(query, same).some(hit => hit.target === earlyRowId(item.id)), query);
  assert.ok(searchPanel('实验', same).some(hit => hit.target === 'early-features'));
  for (const target of ['early-features', earlyRowId('hair-pinch')]) assert.equal(sectionForLocation('privacy', target)?.id, 'experimental', 'the hit opens that section, not the first of the page: ' + target);
});

test('the four rows added for 0.3.0: off until tapped, and tapping them opens what they say', async () => {
  const four = ['paid-short-lines', 'watch-pace', 'refused-key-said', 'mood-words'];
  for (const id of four) assert.ok(HELD_EARLY.has(id) && !ON_IN_RELEASE.has(id), id);
  assert.ok(ownTapOnly(earlyFeature('paid-short-lines')) && ownTapOnly(earlyFeature('mood-words')), 'money and usage: only the user');
  setEarlyOn([]);
  assert.equal(moodWordsOn({}), false);
  setEarlyOn(['mood-words']);
  assert.equal(moodWordsOn({}), true);
  assert.equal(moodWordsOn({ SOFT_HEARTS_MOOD_WORDS: '0' }), false);
  setEarlyOn([]);
});

test('the short paid line: nothing billed until the row is on, and the monthly limit still stops it', async () => {
  const run = async (row: boolean, within: boolean, voice = 'bailian') => {
    setEarlyOn(row ? ['paid-short-lines'] : []);
    let began = 0;
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerGreetingVoice({ scopedHost: (name: string, handler: (...args: unknown[]) => unknown) => { handlers.set(name, handler); } } as never, {
      // no-pet-ok: the wiring's own name for the companion window
      needs: { pet: { isDestroyed: () => false, webContents: { id: 7 } }, companion: { conversationId: 'c', currentScope: () => ({}) },
        characterCards: { getActive: () => ({ id: 'card', greeting: 'hi', voice: { provider: voice, voiceId: voice === 'fish' ? 'v-gene' : '' } }) }, store: { current: { voice: { enabled: true, volume: 1 }, model: { path: 'm.pmx' }, tts: { ...structuredClone(DEFAULT_TTS_CONFIG), provider: voice, fishVoiceId: 'v-gene', fishApiKey: 'placeholder-not-a-key', apiKey: 'placeholder-not-a-key', apiHost: 'example.invalid' } } } } as never,
      completedReplySpeech: { busy: false }, fishBudget: { admit: () => within }, begin: () => { began++; },
    });
    await handlers.get('voiceGreeting')!(7, 'greeting-1', 'card');
    setEarlyOn([]);
    return began;
  };
  const provider = 'bailian';
  assert.equal(GREETING_VOICE_KNOBS.paidVoices.includes(provider as never), false, 'the case under test');
  assert.equal(await run(false, true), 0);
  assert.equal(await run(true, true), 1);
  assert.equal(await run(true, false, 'fish'), 0, 'the monthly Drama 3 limit is used up');
  assert.equal(await run(true, true, 'fish'), 1);
});
