// Codex T-1806 (groups 7 and 10), T-1807, T-1808: a model's bound Drama 3 voice comes back with the model (I-173) and may read her while her card
// names none. The two voice pages must then say so, in the words of the resolver's own answer, and saving the voice page without touching the id
// box must not drop that binding. Which voice plays does not change.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { boundVoiceInUse, boundVoiceReading } from '../shared/voice/bound-voice-in-use';
import type { BoundVoiceReading } from '../shared/foundation/bound-voice-reading';
import { followedVoice } from '../shared/voice/character-voice-settle';
import { applyVoiceDraft, cardAfterSave, providerAfterSave } from '../src/voice/audition-voice';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { cardWithOwed } from '../shared/voice/card-voice-owed';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { attachBoundVoiceNote, boundVoiceNote, pendingBoundVoiceNote } from '../src/foundation/bound-voice-note';

const ORIGINAL = 'original.pmx', OTHER = 'other.pmx', BOUND = 'bound-voice-one';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
function settings(modelPath: string, bindings: { modelPath: string; fishVoiceId: string }[]): VoiceSettings {
  const tts: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', introduced: true, styleBindings: bindings.map(item => ({ characterId: 'c', ...style, ...item })) };
  return { model: { path: modelPath }, tts } as VoiceSettings;
}
const emptyCard = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' } };
const afterClearAndBack = (path = ORIGINAL) => settings(path, [{ modelPath: ORIGINAL, fishVoiceId: BOUND }, { modelPath: OTHER, fishVoiceId: '' }]);
const draftOf = (s: VoiceSettings, fishVoiceId: string): TtsConfig => ({ ...(s.tts as TtsConfig), fishVoiceId });

test('back on the original model with an empty card: the resolver and the pages agree the bound voice reads her', () => {
  const s = afterClearAndBack();
  assert.equal(characterTtsConfig(s, emptyCard, ORIGINAL).fishVoiceId, BOUND);
  assert.deepEqual(boundVoiceInUse(s, emptyCard, ORIGINAL), { id: BOUND });
});
test('on the model whose voice was cleared nothing is bound and the pages say nothing', () => {
  const s = afterClearAndBack(OTHER);
  assert.equal(boundVoiceInUse(s, emptyCard, OTHER), null);
  assert.notEqual(characterTtsConfig(s, emptyCard, OTHER).voicePlan?.used, 'fish');
});
test('a voice id on the card is her own voice: nothing is bound in use, whatever the binding holds', () => {
  const s = afterClearAndBack();
  assert.equal(boundVoiceInUse(s, { id: 'c', voice: { provider: 'fish', voiceId: 'card-own' } }, ORIGINAL), null);
});
test('saving the voice page without touching the id box keeps the binding, the card and the voice that plays', () => {
  const s = afterClearAndBack(), keep = boundVoiceInUse(s, emptyCard, ORIGINAL)?.id;
  const draft = draftOf(s, '');
  const saved = { ...s, tts: applyVoiceDraft(s.tts, draft, { characterId: 'c', modelPath: ORIGINAL }, keep) };
  assert.equal(saved.tts.styleBindings?.find(item => item.modelPath === ORIGINAL)?.fishVoiceId, BOUND);
  assert.equal(characterTtsConfig(saved, emptyCard, ORIGINAL).fishVoiceId, BOUND);
  assert.equal(followedVoice(s, saved, emptyCard), null, 'the card is not moved');
  // before: the same save wrote an empty id and the instrument read her afterwards
  const old = { ...s, tts: applyVoiceDraft(s.tts, draft, { characterId: 'c', modelPath: ORIGINAL }) };
  assert.equal(characterTtsConfig(old, emptyCard, ORIGINAL).voicePlan?.used, 'instrument');
});
test('the audition label names what the save plays: Drama 3 when the binding is kept', () => {
  const s = afterClearAndBack();
  assert.equal(providerAfterSave({ settings: s, draft: draftOf(s, ''), context: { characterId: 'c', modelPath: ORIGINAL }, card: emptyCard, fallback: config => config }), 'fish');
});
test('a new id typed in the box still wins, and a card id written later is kept', () => {
  const s = afterClearAndBack(), keep = boundVoiceInUse(s, emptyCard, ORIGINAL)?.id;
  const saved = { ...s, tts: applyVoiceDraft(s.tts, draftOf(s, 'typed-two'), { characterId: 'c', modelPath: ORIGINAL }, keep) };
  assert.equal(characterTtsConfig(saved, cardAfterSave(s, saved, emptyCard), ORIGINAL).fishVoiceId, 'typed-two');
});

// Codex T-1811: the host cannot tell "untouched", "typed C and deleted back" and "only the acting hint changed": all send an empty id. The rule is the
// net result against what reads her now: an empty box on a card that names no id keeps the binding; a box that showed her own id and was emptied clears it.
test('T-1811 only the acting hint changed (or C typed and deleted): the binding stays and the new hint is saved', () => {
  const s = afterClearAndBack(), keep = boundVoiceInUse(s, emptyCard, ORIGINAL)?.id;
  const saved = { ...s, tts: applyVoiceDraft(s.tts, { ...draftOf(s, ''), fishActingStyle: 'softly' }, { characterId: 'c', modelPath: ORIGINAL }, keep) };
  const binding = saved.tts.styleBindings?.find(item => item.modelPath === ORIGINAL);
  assert.equal(binding?.fishVoiceId, BOUND);
  assert.equal(binding?.fishActingStyle, 'softly');
});
test('T-1811 the card names the voice and the user empties its box: the clear takes effect', () => {
  const s = afterClearAndBack(), card = { id: 'c', voice: { provider: 'fish' as const, voiceId: 'card-own' } };
  assert.equal(boundVoiceInUse(s, card, ORIGINAL), null, 'nothing to keep: her own id reads her');
  const saved = { ...s, tts: applyVoiceDraft(s.tts, draftOf(s, ''), { characterId: 'c', modelPath: ORIGINAL }, undefined) };
  assert.equal(saved.tts.styleBindings?.find(item => item.modelPath === ORIGINAL)?.fishVoiceId, '');
  assert.notEqual(characterTtsConfig(saved, cardAfterSave(s, saved, card), ORIGINAL).fishVoiceId, 'card-own');
});

class Input { value = ''; placeholder = ''; private listeners: (() => void)[] = []; addEventListener(_: string, fn: () => void) { this.listeners.push(fn); } type(text: string) { this.value = text; this.listeners.forEach(fn => fn()); } }
test('the note and the placeholder follow the box: said while empty and bound, gone once something is typed', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ className: '', hidden: false, textContent: '' }) } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  const input = new Input(); let bound: BoundVoiceReading | undefined = { id: BOUND };
  const note = attachBoundVoiceNote(input as unknown as HTMLInputElement, () => bound, 'plain placeholder');
  assert.equal(note.root.hidden, false);
  assert.match(note.root.textContent ?? '', /这个模型绑定的声音/);
  assert.ok((note.root.textContent ?? '').includes(BOUND));
  assert.equal(note.root.textContent ?? '', boundVoiceNote(BOUND));
  assert.notEqual(input.placeholder, 'plain placeholder');
  input.type('typed'); assert.equal(note.root.hidden, true); assert.equal(input.placeholder, 'plain placeholder');
  input.type(''); bound = undefined; note.update(); assert.equal(note.root.hidden, true); assert.equal(input.placeholder, 'plain placeholder');
});

// T-1836 group 7 step 5, T-1839: while a voice write is owed the bound voice does not read her yet. The pages say what plays now and what plays after
// the write, from the same resolver the reading path asks (the card as held against the card as it will be once written).
const CARD_OWN = 'card-own-voice';
const heldCard: { id: string; voice: CharacterVoice; voiceRev: number } = { id: 'c', voice: { provider: 'fish', voiceId: CARD_OWN }, voiceRev: 3 };
const debt = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' }, cardWas: heldCard.voice, cardRev: 3 };
const readingWith = (owed: typeof debt[] | undefined, card: typeof heldCard = heldCard): BoundVoiceReading | null =>
  boundVoiceReading(afterClearAndBack(), card, cardWithOwed(card, owed), ORIGINAL);

test('owed: the reading says the card plays now and the bound voice after; settled and no-debt readings carry no pending', () => {
  assert.deepEqual(readingWith([debt]), { id: BOUND, pending: { nowId: CARD_OWN } });
  assert.deepEqual(readingWith(undefined), null, 'no debt: the card own id reads her, nothing to say');
  assert.deepEqual(readingWith([debt], { ...heldCard, voice: debt.voice, voiceRev: 4 }), { id: BOUND }, 'after the write landed: the present tense again');
  assert.deepEqual(readingWith([{ ...debt, id: 'elsewhere' }]), null, 'someone else owed: this card is not in debt');
  assert.deepEqual(readingWith([{ ...debt, cardRev: 2 }]), null, 'a stale debt is not written, so it says nothing');
  const bailian = { ...heldCard, voice: { provider: 'bailian' as const, voiceId: 'v' } };
  assert.deepEqual(readingWith([{ ...debt, cardWas: bailian.voice }], bailian), { id: BOUND }, 'a card voice on another provider: the resolver already reads the bound voice now, so there is nothing pending to say');
});

test('the pending line names what plays now and after, in both languages, on both pages, and returns to the plain line once written', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), language = currentUiLanguage();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ className: '', hidden: false, textContent: '' }) } });
  t.after(() => { setUiLanguage(language); if (original) Object.defineProperty(globalThis, 'document', original); else Reflect.deleteProperty(globalThis, 'document'); });
  for (const language of ['zh-CN', 'en'] as const) {
    setUiLanguage(language);
    // the voice page and the character page are the same widget over one reading; each is driven by the state it reads
    for (const page of ['voice page', 'character page']) {
      const input = new Input(); let owed: typeof debt[] | undefined = [debt]; let card = heldCard;
      const note = attachBoundVoiceNote(input as unknown as HTMLInputElement, () => readingWith(owed, card) ?? undefined, 'plain placeholder');
      const text = note.root.textContent ?? '';
      assert.equal(note.root.hidden, false, page);
      assert.equal(text, pendingBoundVoiceNote(BOUND, CARD_OWN));
      assert.ok(text.includes(BOUND) && text.includes(CARD_OWN), page);
      assert.match(text, language === 'en' ? /Once the pending write lands.*for now the card/ : /补写成功后会用.*现在还在用卡上的声音/);
      assert.notEqual(text, boundVoiceNote(BOUND), 'the present-tense line must not be said while the write is owed');
      assert.match(input.placeholder, language === 'en' ? /once the pending write lands/ : /补写成功后/);
      input.type('typed'); assert.equal(note.root.hidden, true); input.type('');
      card = { ...heldCard, voice: debt.voice, voiceRev: 4 }; note.update(); // the write landed
      assert.equal(note.root.textContent, boundVoiceNote(BOUND), page);
      assert.doesNotMatch(input.placeholder, language === 'en' ? /pending write/ : /补写/);
    }
  }
  setUiLanguage('en'); assert.match(pendingBoundVoiceNote(BOUND, null), /no Drama 3 voice plays for now/);
  setUiLanguage('zh-CN'); assert.match(pendingBoundVoiceNote(BOUND, null), /现在还没有用 Drama 3 的声音/);
});
