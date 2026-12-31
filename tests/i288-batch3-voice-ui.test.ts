// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): her instrument voice on the character page's 「她的声音」: which instrument (the one that
// will speak), which pitch (hers, or the one her 声音描述 gives, and back to automatic), and a preview that plays the form's own values and writes
// nothing. A fake page (the same small one the other character-voice page tests use); no audio, no real card store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CharacterVoiceControls, type CharacterVoicePorts } from '../src/cards/CharacterVoiceControls';
import { semitoneWords } from '../src/cards/CharacterVoiceInstrument';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import {
  fallsBackToInstrument, instrumentShown, pitchShown, trialOf, voiceFormOf, voiceFromForm, withAutoPitch, withInstrument, withPitch,
  type InstrumentTrial,
} from '../shared/voice';
import { setUiLanguage } from '../shared/foundation/ui-language';

class Node {
  children: Node[] = []; textContent = ''; className = ''; id = ''; value = ''; hidden = false; disabled = false; title = ''; type = ''; placeholder = '';
  rows = 0; maxLength = 0; min = ''; max = ''; step = ''; autocomplete = ''; spellcheck = true; tabIndex = 0;
  attributes = new Map<string, string>();
  onclick: (() => void) | null = null; onchange: (() => void) | null = null; oninput: (() => void) | null = null;
  constructor(readonly tag: string) {}
  append(...nodes: Node[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: Node[]): void { this.children = nodes; }
  add(node: Node): void { this.children.push(node); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  click(): void { this.onclick?.(); }
}
class FakeOption extends Node { constructor(text = '', value = '') { super('option'); this.textContent = text; this.value = value; } }
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function withDom<T>(run: () => Promise<T>): Promise<T> {
  const before = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), option: Object.getOwnPropertyDescriptor(globalThis, 'Option') };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (tag: string) => new Node(tag) } });
  Object.defineProperty(globalThis, 'Option', { configurable: true, value: FakeOption });
  return run().finally(() => {
    for (const [name, descriptor] of [['document', before.document], ['Option', before.option]] as const) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
    }
  });
}

function fixture(options: { ready?: boolean; newDefault?: CharacterVoice; playDelay?: Promise<void> } = {}) {
  const saves: unknown[][] = [], plays: InstrumentTrial[] = [], stops: string[] = [], errors: string[] = [];
  let finish: (() => void) | null = null;
  const ports: CharacterVoicePorts = {
    newDefault: () => options.newDefault ?? { provider: 'instrument', voiceId: '' },
    systemVoices: () => [],
    providerReady: provider => provider === 'system' || provider === 'instrument' || (options.ready ?? false), // a paid provider has its key only when asked
    isActive: () => true,
    preview: async () => {},
    playInstrument: trial => { plays.push(trial); return new Promise<void>(resolve => { finish = resolve; }); },
    stopInstrument: () => { stops.push('stop'); finish?.(); },
  };
  const root = new Node('div');
  const controls = new CharacterVoiceControls(root as unknown as HTMLElement, {
    api: { saveCharacterVoice: async (id, voice) => { saves.push([id, voice]); return { cards: [], activeId: '' }; } }, ports, onError: message => errors.push(message) });
  const by = (id: string) => all(controls.root as unknown as Node).find(node => node.id === id)!;
  const button = (text: string) => all(controls.root as unknown as Node).find(node => node.tag === 'button' && node.textContent === text);
  const choose = (id: string, value: string) => { const node = by(id); node.value = value; node.onchange?.(); };
  const slide = (value: number) => { const node = by('character-voice-instrument-pitch'); node.value = String(value); node.oninput?.(); };
  const section = () => by('character-voice-instrument');
  return { controls, saves, plays, stops, errors, by, button, choose, slide, section, finishPlay: () => finish?.(), root: controls.root as unknown as Node };
}
const MALE_CARD = '性别：男。一个安静的人。';
const FEMALE_CARD = '她是一个安静的女孩。';

// --- the rules (pure) ------------------------------------------------------------------------------------------------

test('the form shows the instrument she will speak with (the 8-bit square when none is stored) and the pitch her description gives when none is stored', () => {
  assert.equal(instrumentShown(voiceFormOf({ provider: 'instrument', voiceId: '' }, undefined)), 'square');
  assert.equal(instrumentShown(voiceFormOf({ provider: 'instrument', voiceId: '', instrument: 'ocarina' }, undefined)), 'ocarina');
  const knobs = INSTRUMENT_VOICE_KNOBS.pitch;
  assert.deepEqual(pitchShown({ description: '' }, FEMALE_CARD), { semitones: knobs.female, auto: true });
  assert.deepEqual(pitchShown({ description: '' }, MALE_CARD), { semitones: knobs.male, auto: true }, 'read from the card: a man is lower');
  assert.deepEqual(pitchShown({ description: '低沉的男声' }, FEMALE_CARD), { semitones: knobs.male + knobs.deep, auto: true }, 'the description is read first, and as it stands in the form now');
  assert.deepEqual(pitchShown({ description: '', instrumentPitch: 5 }, MALE_CARD), { semitones: 5, auto: false }, 'her own pitch is shown as it is');
  assert.deepEqual(pitchShown({ description: '', instrumentPitch: 0 }, MALE_CARD), { semitones: 0, auto: false }, 'a stored 0 is her own choice, not automatic');
});

test('back to automatic removes the pitch; it never stores 0', () => {
  const stored = voiceFormOf({ provider: 'instrument', voiceId: '', instrumentPitch: 4, instrument: 'hum' }, undefined);
  const auto = withAutoPitch(stored);
  assert.equal('instrumentPitch' in auto, false);
  assert.equal(auto.instrument, 'hum', 'the instrument stays');
  const saved = voiceFromForm(auto);
  assert.equal('instrumentPitch' in saved, false);
  assert.equal(saved.instrument, 'hum');
  assert.equal(voiceFromForm(withPitch(auto, 0)).instrumentPitch, 0, 'while picking 0 yourself is stored');
  assert.equal(voiceFromForm(withPitch(auto, 99)).instrumentPitch, 12, 'a pitch is held to an octave');
  assert.equal(voiceFromForm(withInstrument(auto, 'ocarina')).instrument, 'ocarina');
});

test('a preview takes the form as it is now, in two moods: the calm one has no tone, the happy one is brighter and faster; the form is not changed', () => {
  const form = voiceFormOf({ provider: 'instrument', voiceId: '', instrument: 'ocarina', instrumentPitch: -3 }, undefined);
  const before = JSON.stringify(form);
  const calm = trialOf(form, FEMALE_CARD, 'calm'), happy = trialOf(form, FEMALE_CARD, 'happy');
  assert.deepEqual([calm.instrument, calm.pitch, calm.tone], ['ocarina', -3, null]);
  assert.deepEqual([happy.instrument, happy.pitch], ['ocarina', -3], 'the same voice in both moods');
  assert.ok(happy.tone && happy.tone.rate > 0 && happy.tone.pitch > 0);
  assert.equal(JSON.stringify(form), before);
  assert.equal(trialOf(withAutoPitch(form), MALE_CARD, 'calm').pitch, INSTRUMENT_VOICE_KNOBS.pitch.male, 'an automatic pitch previews as the one her words give');
});

test('her instrument stands in for a paid voice that cannot speak only when the default for new characters cannot speak either', () => {
  assert.equal(fallsBackToInstrument('system', true, 'fish'), false, 'the system voice reads for her');
  assert.equal(fallsBackToInstrument('instrument', true, 'fish'), true);
  assert.equal(fallsBackToInstrument(undefined, true, 'bailian'), true);
  assert.equal(fallsBackToInstrument('bailian', false, 'fish'), true, 'the default is a paid voice without a key too');
  assert.equal(fallsBackToInstrument('fish', true, 'fish'), true, 'her own provider is the default and has no key');
});

test('the pitch words read as a value: "+3 半音", "0 半音"; English has a singular', () => {
  assert.equal(semitoneWords(3), '+3 半音');
  assert.equal(semitoneWords(-2), '-2 半音');
  assert.equal(semitoneWords(0), '0 半音');
  setUiLanguage('en');
  try {
    assert.equal(semitoneWords(3), '+3 semitones');
    assert.equal(semitoneWords(1), '+1 semitone');
    assert.equal(semitoneWords(-1), '-1 semitone');
    assert.equal(semitoneWords(0), '0 semitones');
  } finally { setUiLanguage('zh-CN'); }
});

// --- the page --------------------------------------------------------------------------------------------------------

test('her instrument voice shows the instrument, the pitch with its value and a preview; the other voices keep none of it', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'hum' }, cardText: MALE_CARD }, false);
  assert.equal(f.section().hidden, false);
  assert.equal(f.by('character-voice-instrument-pick').value, 'hum');
  assert.deepEqual(f.by('character-voice-instrument-pick').children.map(option => option.textContent), ['方波（8bit）', '哼哼', '陶笛', '大提琴']);
  const slider = f.by('character-voice-instrument-pitch');
  assert.deepEqual([slider.type, slider.min, slider.max, slider.step], ['range', '-12', '12', '1']);
  assert.equal(slider.value, String(INSTRUMENT_VOICE_KNOBS.pitch.male), 'no pitch stored: the one her words give');
  assert.equal(f.by('character-voice-instrument-pitch-value').value, '-7 半音 · 自动', 'auto and its value in one place, no separate line');
  assert.equal(slider.attributes.get('aria-valuetext'), '-7 半音（自动）');
  assert.equal(f.by('character-voice-instrument-auto').hidden, true, 'already automatic');
  for (const provider of ['system', 'bailian', 'fish'] as const) { f.choose('character-voice-provider', provider); assert.equal(f.section().hidden, true, provider); }
  f.choose('character-voice-provider', 'instrument');
  assert.equal(f.section().hidden, false);
}));

test('a card with no instrument of its own shows the square; choosing one and a pitch saves exactly those; back to automatic saves no pitch', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '' }, cardText: FEMALE_CARD }, false);
  assert.equal(f.by('character-voice-instrument-pick').value, 'square');
  assert.equal(f.button('保存她的声音')!.disabled, true, 'nothing changed');
  f.choose('character-voice-instrument-pick', 'ocarina'); f.slide(4);
  assert.equal(f.button('保存她的声音')!.disabled, false);
  assert.equal(f.by('character-voice-instrument-auto').hidden, false);
  assert.equal(f.by('character-voice-instrument-pitch-value').value, '+4 半音', 'set by hand: just the value, and the button back to auto beside it');
  f.button('保存她的声音')!.click(); await flush();
  assert.deepEqual(f.saves, [['a', { provider: 'instrument', voiceId: '', instrument: 'ocarina', instrumentPitch: 4 }]]);
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'ocarina', instrumentPitch: 4 }, cardText: FEMALE_CARD }, false);
  f.button('回到自动')!.click();
  assert.equal(f.by('character-voice-instrument-pitch').value, String(INSTRUMENT_VOICE_KNOBS.pitch.female), 'shows the automatic value again');
  assert.equal(f.by('character-voice-instrument-auto').hidden, true);
  f.button('保存她的声音')!.click(); await flush();
  assert.deepEqual(f.saves.at(-1), ['a', { provider: 'instrument', voiceId: '', instrument: 'ocarina' }], 'no pitch field: not 0');
}));

test('a preview plays the form as it is now, saved or not, and writes nothing to her card', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'square' }, cardText: FEMALE_CARD }, false);
  f.choose('character-voice-instrument-pick', 'hum'); f.slide(-5); // not saved
  f.button('试听：开心')!.click(); await flush();
  assert.equal(f.plays.length, 1);
  assert.deepEqual([f.plays[0].instrument, f.plays[0].pitch], ['hum', -5], 'the unsaved values');
  assert.ok(f.plays[0].tone && f.plays[0].tone.rate > 0);
  assert.deepEqual(f.saves, [], 'a preview never saves');
  assert.equal(f.button('保存她的声音')!.disabled, false, 'still unsaved afterwards');
  f.finishPlay(); await flush();
  assert.equal(f.button('试听：开心')!.textContent, '试听：开心');
  f.button('试听：平静')!.click(); await flush();
  assert.equal(f.plays[1].tone, null, 'the calm one');
  assert.deepEqual(f.saves, []);
}));

test('a preview can be stopped at any time: by the button, by changing a value, or by picking another character', async () => withDom(async () => {
  const f = fixture();
  const hers = { id: 'a', name: 'A', voice: { provider: 'instrument' as const, voiceId: '' }, cardText: FEMALE_CARD };
  f.controls.select(hers, false);
  f.button('试听：平静')!.click(); await flush();
  assert.equal(f.button('停止')!.disabled, false, 'the playing one becomes the stop button');
  f.button('停止')!.click(); await flush();
  assert.equal(f.stops.length, 1);
  assert.ok(f.button('试听：平静'), 'back to a preview button');
  f.button('试听：开心')!.click(); await flush();
  f.slide(3); // a change stops it: what is heard is what is set
  assert.equal(f.stops.length, 2);
  f.button('试听：平静')!.click(); await flush();
  const description = f.by('character-voice-description'); description.value = '低沉的男声'; description.oninput?.(); // her automatic pitch moves with it
  assert.equal(f.stops.length, 3, 'a new voice description stops it too');
  f.button('试听：平静')!.click(); await flush();
  f.controls.select({ id: 'b', name: 'B', voice: { provider: 'instrument', voiceId: '' }, cardText: FEMALE_CARD }, false);
  assert.equal(f.stops.length, 4, 'another character stops it');
  assert.deepEqual(f.saves, []);
}));

test('resetting her voice stops a preview of the old one; nothing sounds whose stop button is gone (DeepSeek c518)', async () => withDom(async () => {
  const hers: CharacterVoice = { provider: 'instrument', voiceId: '', instrument: 'hum', instrumentPitch: -5 };
  for (const [newDefault, hidden] of [[{ provider: 'instrument', voiceId: '' }, false], [{ provider: 'system', voiceId: '' }, true]] as [CharacterVoice, boolean][]) {
    const f = fixture({ newDefault });
    f.controls.select({ id: 'a', name: 'A', voice: hers, cardText: '她是一个安静的女孩。' }, false);
    f.button('试听：平静')!.click(); await flush();
    assert.equal(f.plays.length, 1); assert.equal(f.stops.length, 0);
    f.button('恢复成新角色的默认声音')!.click(); await flush(); await flush();
    assert.deepEqual(f.saves, [['a', null]]); assert.equal(f.section().hidden, hidden);
    assert.equal(f.stops.length, 1, hidden ? 'the block with the stop button went away' : 'what is heard is what is set');
    assert.ok(f.button('试听：平静'), 'the button is back to "try"');
  }
  // The reset gives the same sound: it goes on.
  const same = fixture({ newDefault: { provider: 'instrument', voiceId: '' } });
  same.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'square' }, cardText: '她是一个安静的女孩。' }, false);
  same.button('试听：平静')!.click(); await flush(); same.button('恢复成新角色的默认声音')!.click(); await flush(); await flush();
  assert.equal(same.stops.length, 0);
}));

test('another character starts clean: her instrument and pitch, not the last one\'s unsaved edit', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'hum' }, cardText: FEMALE_CARD }, false);
  f.choose('character-voice-instrument-pick', 'ocarina'); f.slide(7);
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '', instrument: 'hum' }, cardText: FEMALE_CARD }, false);
  assert.equal(f.by('character-voice-instrument-pick').value, 'ocarina', 'the same card keeps its unsaved edit');
  f.controls.select({ id: 'b', name: 'B', voice: { provider: 'instrument', voiceId: '' }, cardText: MALE_CARD }, false);
  assert.equal(f.by('character-voice-instrument-pick').value, 'square');
  assert.equal(f.by('character-voice-instrument-pitch').value, String(INSTRUMENT_VOICE_KNOBS.pitch.male));
  assert.equal(f.by('character-voice-instrument-auto').hidden, true, 'hers is automatic, not the last one\'s 7');
  f.button('试听：平静')!.click(); await flush();
  assert.deepEqual([f.plays[0].instrument, f.plays[0].pitch], ['square', INSTRUMENT_VOICE_KNOBS.pitch.male]);
}));

test('when her paid voice cannot speak, the line says her instrument speaks for it and one button shows it; with any other voice the button is there too (2026-12-30), and the line does not claim the instrument', async () => withDom(async () => {
  const instrumentDefault = fixture({ ready: false, newDefault: { provider: 'instrument', voiceId: '' } });
  instrumentDefault.controls.select({ id: 'a', name: 'A', voice: { provider: 'fish', voiceId: 'g6two', instrument: 'ocarina' }, cardText: FEMALE_CARD }, false);
  assert.match(instrumentDefault.by('character-voice-ready').textContent, /先用她自己的乐器声读/u);
  assert.equal(instrumentDefault.section().hidden, true);
  instrumentDefault.button('看看她的乐器')!.click();
  assert.equal(instrumentDefault.section().hidden, false);
  assert.equal(instrumentDefault.by('character-voice-instrument-pick').value, 'ocarina', 'her instrument, the one that will speak');
  instrumentDefault.button('收起她的乐器')!.click();
  assert.equal(instrumentDefault.section().hidden, true);
  const systemDefault = fixture({ ready: false, newDefault: { provider: 'system', voiceId: '' } });
  systemDefault.controls.select({ id: 'a', name: 'A', voice: { provider: 'fish', voiceId: 'g6two' }, cardText: FEMALE_CARD }, false);
  assert.match(systemDefault.by('character-voice-ready').textContent, /先用别的声音读/u);
  assert.equal(systemDefault.by('character-voice-peek').hidden, false, 'she can still look at her instrument');
  assert.equal(systemDefault.section().hidden, true);
  const ready = fixture({ ready: true });
  ready.controls.select({ id: 'a', name: 'A', voice: { provider: 'fish', voiceId: 'g6two' }, cardText: FEMALE_CARD }, false);
  assert.equal(ready.by('character-voice-ready').hidden, true);
  assert.equal(ready.by('character-voice-peek').hidden, false);
  assert.equal(ready.section().hidden, true);
}));

test('the instrument part has no speed, pause or strength control, and no slider but the pitch', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '' }, cardText: FEMALE_CARD }, false);
  const nodes = all(f.section());
  assert.deepEqual(nodes.filter(node => node.type === 'range').map(node => node.id), ['character-voice-instrument-pitch']);
  assert.deepEqual(nodes.filter(node => node.tag === 'select').map(node => node.id), ['character-voice-instrument-pick']);
}));
