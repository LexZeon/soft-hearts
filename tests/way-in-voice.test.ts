// 2026-12-30 on 「她的声音」 is the same one setting as the
// settings row. The product's own page and setting on a small fake page; the settings and the host are stand-ins; no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CharacterVoiceControls, type CharacterVoicePorts } from '../src/cards/CharacterVoiceControls';
import { PLAY_STYLE_ID } from '../src/cards/CharacterVoicePlayStyle';
import { createInstrumentPlaySetting } from '../src/voice/instrument/play-setting';
import { takeMeThereItem } from '../shared/initiative/take-me-there-items';
import { VOICE_TUNING_CAPABILITIES } from '../shared/settings/capabilities-voice';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import type { InstrumentPlayChoice } from '../shared/foundation/instrument-voice';

class Node {
  children: Node[] = []; textContent = ''; className = ''; id = ''; value = ''; name = ''; checked = false; hidden = false; disabled = false; title = ''; type = ''; placeholder = '';
  rows = 0; maxLength = 0; min = ''; max = ''; step = ''; autocomplete = ''; spellcheck = true; tabIndex = 0;
  attributes = new Map<string, string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  constructor(readonly tag: string) {}
  append(...nodes: Node[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: Node[]): void { this.children = nodes; }
  add(node: Node): void { this.children.push(node); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
}
class FakeOption extends Node { constructor(text = '', value = '') { super('option'); this.textContent = text; this.value = value; } }
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (tag: string) => new Node(tag) } });
Object.defineProperty(globalThis, 'Option', { configurable: true, value: FakeOption });

function fixture(voice: CharacterVoice, options: { saveFails?: boolean } = {}) {
  const settings: { instrumentStyle?: InstrumentPlayChoice } = {};
  let held: InstrumentPlayChoice | undefined; // what the host holds
  const cards: unknown[] = [], stops: string[] = [], written: Array<InstrumentPlayChoice | undefined> = [];
  let repaints = 0;
  const setting = createInstrumentPlaySetting({ voice: () => settings, repaint: () => { repaints++; }, saved: async () => held,
    save: async () => { if (options.saveFails) return false; held = settings.instrumentStyle; written.push(held); return true; } });
  const ports: CharacterVoicePorts = {
    newDefault: () => ({ provider: 'instrument', voiceId: '' }), systemVoices: () => [], providerReady: () => true, isActive: () => true,
    playInstrument: () => new Promise<void>(() => {}), stopInstrument: () => { stops.push('stop'); }, instrumentPlay: setting,
  };
  const controls = new CharacterVoiceControls(new Node('div') as unknown as HTMLElement, {
    api: { saveCharacterVoice: async (id, value) => { cards.push([id, value]); return { cards: [], activeId: '' }; } }, ports, onError: () => {} });
  controls.select({ id: 'a', name: 'A', voice }, false);
  const root = controls.root as unknown as Node;
  const by = (id: string) => all(root).find(node => node.id === id)!;
  const radio = (choice: string) => by(`${PLAY_STYLE_ID}-${choice}`);
  const pick = async (choice: string) => { radio(choice).onchange?.(); await flush(); };
  const checked = () => ['letters', 'melody', 'harmony', 'legacy'].filter(choice => radio(choice).checked);
  const text = (name: string) => all(root).find(node => node.className.includes(name))!;
  return { controls, settings, setting, cards, stops, written, by, radio, pick, checked, text, repaints: () => repaints };
}
const OWN: CharacterVoice = { provider: 'instrument', voiceId: '' };
const PAID: CharacterVoice = { provider: 'fish', voiceId: 'voice-1' };

test('four choices; each writes the one setting at once, no voice is saved, and letters is stored as nothing', async () => {
  const page = fixture(OWN);
  assert.deepEqual(page.checked(), ['letters']);
  for (const choice of ['melody', 'harmony', 'legacy']) {
    await page.pick(choice);
    assert.equal(page.settings.instrumentStyle, choice);
    assert.deepEqual(page.checked(), [choice]);
  }
  await page.pick('letters');
  assert.equal('instrumentStyle' in page.settings, false);
  assert.deepEqual(page.written, ['melody', 'harmony', 'legacy', undefined]);
  assert.deepEqual(page.cards, []);
  assert.equal(page.by('character-voice-save').disabled, true, 'her voice form is not edited');
});

test('a change from elsewhere (the settings row, her card, the channel) shows here', () => {
  const page = fixture(OWN);
  page.settings.instrumentStyle = 'harmony'; page.setting.moved();
  assert.deepEqual(page.checked(), ['harmony']);
});

test('a save that fails says so and goes back to what is really saved', async () => {
  const page = fixture(OWN, { saveFails: true });
  await page.pick('melody');
  assert.equal('instrumentStyle' in page.settings, false);
  assert.deepEqual(page.checked(), ['letters']);
  assert.equal(page.repaints(), 1, 'the settings row is put back too');
  assert.match(page.text('character-voice-play-status').textContent, /没有存进去/);
});

test('a pick stops the preview that sounds, and the next preview plays the new way', async () => {
  const page = fixture(OWN);
  page.by('character-voice-instrument-try-calm').onclick?.();
  await page.pick('melody');
  assert.equal(page.stops.length, 1);
  assert.equal(page.setting.spec({} as never).play, 'melody');
});

test('with another voice: her instrument is folded away, opens on request, says it is not what is heard, and her voice stays', async () => {
  const page = fixture(PAID), block = () => page.by('character-voice-instrument');
  assert.equal(block().hidden, true);
  assert.equal(page.by('character-voice-peek').hidden, false);
  page.by('character-voice-peek').onclick?.();
  assert.equal(block().hidden, false);
  assert.equal(page.text('character-voice-play-elsewhere').hidden, false);
  await page.pick('melody');
  assert.equal(page.settings.instrumentStyle, 'melody');
  assert.equal(page.controls.currentVoice().provider, 'fish');
  assert.equal(page.by('character-voice-save').disabled, true);
  assert.deepEqual(page.cards, []);
});

test('being led here opens the folded block, and 「带我去」 lands on the four choices', () => {
  const page = fixture(PAID);
  page.setting.moved();
  assert.equal(page.by('character-voice-instrument').hidden, true, 'an ordinary change opens nothing');
  page.setting.moved(true);
  assert.equal(page.by('character-voice-instrument').hidden, false);
  const entry = VOICE_TUNING_CAPABILITIES.find(item => item.id === 'voice_instrument_style')!;
  assert.deepEqual(takeMeThereItem(entry), { destination: 'character-voice', anchor: PLAY_STYLE_ID });
});
