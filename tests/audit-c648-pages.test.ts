// Audit c648 (docs/claude/2026-12-25-audit-c646-648-pages.md): what the windows do when a switch is refused, when they are closed within the
// save delay, when a change arrives during the first read, and two host handlers. Judged by behaviour, with stand-ins around one module.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as defaults from '../shared/foundation/defaults';
import { labAllowed } from '../electron/stage/physics-lab-guard';
import { loadWithFakes, standIn } from './helpers/load-with-fakes';
import { whatIsOnWords } from '../src/senses/what-is-on-words';

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
async function withPage<T>(desktop: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const globals = globalThis as unknown as Record<string, unknown>;
  const before = { window: globals.window, document: globals.document, speechSynthesis: globals.speechSynthesis, Option: globals.Option };
  Object.assign(globals, { window: { desktop, addEventListener: () => {} }, document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null }, speechSynthesis: {}, Option: class {} });
  try { return await run(); } finally { Object.assign(globals, before); }
}

/** The control window's settings wiring with a microphone that is on. */
function settingsPage(switchOff: () => Promise<unknown>, microphoneOn = true) {
  const order: string[] = [], notices: string[] = [], saved: any[] = [], elements = new Map<string, any>();
  const element = (id: string) => { let found = elements.get(id); if (!found) elements.set(id, found = standIn({ value: '', checked: false, add: () => {}, replaceChildren: () => {} })); return found; };
  const page = loadWithFakes('src/wiring/settings-wiring.ts', {
    '../../shared/foundation/defaults': defaults,
    '../settings': standIn({ mergeSettings: (_sent: unknown, current: unknown) => current }),
    './shell-wiring': standIn({ $: element, isPet: false, notify: (message: string) => notices.push(message), text: () => {} }), // no-pet-ok: the existing flag name
    './voice-wiring': standIn({ currentTtsConfig: () => ({ provider: 'system' }), speech: standIn({ voices: () => [] }) }),
  });
  const desktop = {
    setRuntimeState: () => { order.push('microphone off'); return switchOff(); },
    saveSettings: async (sent: unknown) => { order.push('save'); saved.push(sent); return sent; },
  };
  // The sense switches and recognition fields have a file of their own; it works on the settings wiring's live `settings` and `save`.
  const controls = loadWithFakes('src/wiring/sense-controls-wiring.ts', {
    '../../shared/foundation/defaults': defaults,
    './shell-wiring': standIn({ $: element, notify: (message: string) => notices.push(message) }),
    './senses-wiring': standIn({ runtime: { voiceInput: microphoneOn } }),
    './settings-wiring': page,
  });
  return { page, controls, desktop, order, notices, saved, element };
}

test('a new recognition address is used only after the microphone is off; a refused switch changes nothing and says why', async () => {
  const refused = settingsPage(() => Promise.reject(new Error('refused by the host')));
  await withPage(refused.desktop, async () => {
    refused.controls.bindSenseControls();
    const before = refused.page.settings.voiceInput.baseUrl, field = refused.element('asr-url');
    field.value = 'http://elsewhere.invalid/v1';
    field.onchange({ target: field });
    await settle(); await settle();
    assert.equal(refused.page.settings.voiceInput.baseUrl, before, 'the address stays');
    assert.deepEqual(refused.saved, [], 'nothing is saved');
    assert.equal(field.value, before, 'the field shows what is in use');
    assert.match(refused.notices.join(), /refused by the host/);
    const select = refused.element('asr-engine');
    select.value = 'compatible';
    select.onchange({ target: select });
    await settle(); await settle();
    assert.equal(select.value, 'local');
    assert.deepEqual(refused.saved, []);
  });
  let release = () => {};
  const granted = settingsPage(() => new Promise<void>(resolve => { release = resolve; }));
  await withPage(granted.desktop, async () => {
    granted.controls.bindSenseControls();
    const field = granted.element('asr-url');
    field.value = 'http://elsewhere.invalid/v1';
    field.onchange({ target: field });
    await settle();
    assert.deepEqual(granted.order, ['microphone off'], 'no save while the switch is unanswered');
    release(); await settle(); await settle();
    assert.deepEqual(granted.order, ['microphone off', 'save']);
    assert.equal(granted.saved[0].voiceInput.baseUrl, 'http://elsewhere.invalid/v1');
  });
});

test('with the microphone already off, a recognition change is saved without touching any switch', async () => {
  const quiet = settingsPage(() => Promise.reject(new Error('should not be asked')), false);
  await withPage(quiet.desktop, async () => {
    quiet.controls.bindSenseControls();
    const field = quiet.element('asr-model');
    field.value = 'another-model';
    field.onchange({ target: field });
    await settle(); await settle();
    assert.deepEqual(quiet.order, ['save']);
    assert.equal(quiet.saved[0].voiceInput.model, 'another-model');
  });
});

test('a sense switch the host refuses shows what is really on', async () => {
  const refused = settingsPage(() => Promise.reject(new Error('refused by the host')));
  await withPage(refused.desktop, async () => {
    refused.controls.bindSenseControls();
    const box = refused.element('runtime-voice');
    box.checked = false; // the user clicks it off; the microphone is on
    box.onchange({ target: box });
    await settle();
    assert.equal(box.checked, true);
    assert.match(refused.notices.join(), /refused by the host/);
  });
});

test('a change still waiting when the page goes is sent at once, also behind a save that has not answered', async () => {
  const fixture = settingsPage(async () => {});
  const sent: number[] = [];
  let release = () => {};
  const desktop = { saveSettings: (value: any) => { sent.push(value.voice.volume); return new Promise(resolve => { release = () => resolve(value); }); } };
  await withPage(desktop, async () => {
    fixture.page.flushSave();
    assert.deepEqual(sent, [], 'nothing waits, nothing is sent');
    fixture.page.settings.voice.volume = 0.3; fixture.page.queueSave();
    fixture.page.flushSave();
    assert.deepEqual(sent, [0.3], 'sent before the call returns');
    fixture.page.flushSave();
    assert.deepEqual(sent, [0.3], 'once');
    void fixture.page.save(); await settle(); // in flight
    fixture.page.settings.voice.volume = 0.7; void fixture.page.save(); // queued behind it
    await settle();
    sent.length = 0;
    fixture.page.flushSave();
    assert.deepEqual(sent, [0.7]);
    release(); await settle(); release(); await settle();
  });
});

test('closing the window sends what waits', async () => {
  let flushed = 0, unload = () => {};
  const shell = loadWithFakes('src/wiring/shell-wiring.ts', { './settings-wiring': standIn({ flushSave: () => flushed++ }) });
  await withPage({ cancelCharacterSticker: async () => {} }, async () => {
    (globalThis as any).window.addEventListener = (_name: string, listener: () => void) => { unload = listener; };
    shell.wireUnload();
    unload();
  });
  assert.equal(flushed, 1);
});

test('a switch change told while the first read is on its way is not replaced by that older answer', async () => {
  const senses = loadWithFakes('src/wiring/senses-wiring.ts', { './shell-wiring': standIn({ $: () => standIn(), isPet: false }), '../senses': standIn({ whatIsOnWords }) }); // no-pet-ok: the existing flag name
  const off = { voiceInput: false, screenSharing: false, cameraSharing: false, voiceOwner: null, cameraOwner: null };
  const on = { ...off, voiceInput: true };
  let tell: (value: unknown) => void = () => {}, answer: (value: unknown) => void = () => {};
  await withPage({ onRuntimeState: (listener: typeof tell) => { tell = listener; }, getRuntimeState: () => new Promise(resolve => { answer = resolve; }) }, async () => {
    const started = senses.wireRuntimeState();
    tell(on); answer(off); await started;
    assert.deepEqual(senses.runtime, on);
    const quiet = senses.wireRuntimeState();
    answer(off); await quiet;
    assert.deepEqual(senses.runtime, off, 'with nothing told, the answer is used');
  });
});

test('the same for the screen sharing options', async () => {
  const senses = loadWithFakes('src/wiring/senses-wiring.ts', { './shell-wiring': standIn({ $: () => standIn({ closest: () => standIn() }), isPet: false }) }); // no-pet-ok: the existing flag name
  let tell: (value: unknown) => void = () => {}, answer: (value: unknown) => void = () => {};
  const element = () => standIn({ dataset: {}, append: () => {} });
  await withPage({ onVisionRuntime: (listener: typeof tell) => { tell = listener; }, getVisionRuntime: () => new Promise(resolve => { answer = resolve; }),
    onVisionContextCleared: () => {}, onVisionInitiative: () => {}, onVisionInitiativeDelivered: () => {} }, async () => {
    Object.assign((globalThis as any).document, { createElement: element, body: element() });
    const started = senses.wireVision();
    await settle();
    tell({ status: 'newer' }); answer({ status: 'older' }); await started;
    assert.equal(senses.visionRuntime.status, 'newer');
  });
});

test('a language profile saved after its window has gone is not reported as failed', async () => {
  const handlers = new Map<string, (...args: any[]) => any>();
  const register = (method: string, handler: (...args: any[]) => any) => { handlers.set(method, handler); };
  const saved = { characterId: 'c1', revision: 2, profiles: [] };
  const cards = loadWithFakes('electron/wiring/cards-wiring.ts', { './cards-sync-wiring': standIn({ wireCharacterSync: () => ({ syncCharacter: async () => ({}) }) }), './cards-model-wiring': standIn({ wireCardModels: () => ({ register() {}, startup: {} }) }), '../cards': standIn({ characterUnderstandingHandlers: () => ({}), CharacterUnderstandingHost: class {}, CharacterCardUpdater: class {} }) });
  cards.wireCards(standIn({
    controls: { isDestroyed: () => true, webContents: { send: () => { throw new Error('Object has been destroyed'); } } },
    personalizeLanguage: { save: async () => saved, undo: async () => saved },
    languageAuthoring: { invalidate: () => {}, close: () => {} },
    mutate: async (operation: () => Promise<unknown>) => operation(),
  })).register({ host: register, scopedHost: register });
  assert.equal(await handlers.get('savePersonalizeLanguage')!('c1', {}, 1), saved);
  assert.equal(await handlers.get('undoPersonalizeLanguage')!('c1', 1), saved);
});

test('a lab window left open can only change the shown model in developer mode', async () => {
  let developer = true, ports: any = null, removed = 0, saved = 0;
  const current = { model: { path: 'model', url: 'asset://model' } };
  class Lab { constructor(given: unknown) { ports = given; } open() {} changed() {} }
  const lab = loadWithFakes('electron/wiring/physics-lab-wiring.ts', {
    '../stage/physics-lab-window': standIn({ PhysicsLabWindow: Lab }),
    '../stage/physics-lab-guard': standIn({ labAllowed }),
    '../stage/physics-tuning-store': standIn({ PhysicsTuningStore: class { async load() {} get() { return null; } async change(_key: string, next: (had: object) => unknown) { removed++; next({}); } async set() { saved++; } } }),
    '../stage/deform-settings-store': standIn({ DeformSettingsStore: class { async load() {} } }),
    './stage-wiring': standIn({ needs: { companion: { mood: { isDeveloperMode: () => developer } }, store: { current } } }),
    './stage-model-wiring': standIn({ modelPhysicsSettings: { current: { hair: { enabled: false } } } }),
    './mood-wiring': standIn({ blushCalibrations: { keyForModel: async (file: string) => file } }),
    './channel-gates-wiring': standIn({ channelGates: () => ({ touchSoftFor: () => ({ enabled: false }) }) }),
    './early-features-wiring': standIn({ openStoredEarly: async () => {} }),
    './early-features-stored-wiring': standIn({ storedEarlyBindings: () => [], stageNeeds: () => [] }),
    './early-features-store-wiring': standIn({ earlyWaitsFor: () => {} }),
  });
  await lab.startPhysicsTuning('unused');
  let open: () => unknown = () => {};
  lab.registerPhysicsLabHandlers((_method: string, handler: () => unknown) => { open = handler; });
  await open();
  const shown = (await ports.model()).modelUrl;
  assert.equal(shown, 'asset://model');
  developer = false;
  await assert.rejects(() => ports.clear(shown), /开发者模式/);
  assert.equal(removed, 0);
  developer = true;
  current.model = { path: 'second', url: 'asset://second' };
  for (const stale of [shown, undefined]) {
    await assert.rejects(() => ports.clear(stale), /模型已切换/);
    await assert.rejects(() => ports.save(stale, {}), /模型已切换/);
  }
  assert.deepEqual([removed, saved], [0, 0]);
  const next = (await ports.model()).modelUrl;
  await ports.save(next, {});
  assert.equal(await ports.clear(next), true);
  assert.deepEqual([removed, saved], [1, 1]);
});
