// DeepSeek review c638 item 1 (docs/claude/2026-12-24-audit-c637-638-cards.md): saving the understanding talk once took her voice, language, sleep
// habit, taste, slips, milestone and object off the card. A card that has every field goes down every path that writes a card, and only what that path
// is for may come out changed. The fields come from the one list (shared/cards/card-fields.ts): a field added there without a sample here, or
// forgotten by a path, is red. Made-up character, temporary folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CARD_DRAFT_FIELDS, CARD_LOCAL_FIELDS, CARD_OPTIONAL_FIELDS, CARD_TEXT_FIELDS, cardDraftOf, type CardOptionalField, type CharacterCardChange } from '../shared/cards/card-fields';
import { validateCharacterDraft, type CharacterCard, type CharacterDraft, type CharacterTextField } from '../shared/cards/character-cards';
import { defaultCharacterResponseProfile, type CharacterResponseProfile } from '../shared/cards/character-response';
import { exportCharacterWithResponse, parseCharacterResponseImport } from '../shared/cards/character-response-portable';
import { DEFAULT_MOOD_PARAMETERS, type MoodParameters } from '../shared/foundation/mood';
import { CONVERSION_NOT_COPIED } from '../shared/cards/character-convert';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { CharacterCardUpdater } from '../electron/cards/character-card-update';
import { CharacterResponseStore } from '../electron/cards/character-response';
import { CharacterUnderstandingHost } from '../electron/cards/character-understanding';
import { saveCharacterVoice } from '../electron/cards/character-voice-save';
import { CONVERSION_CARD_FIELDS, buildConversion } from '../electron/cards/character-convert/build';
import { readSourceSnapshot } from '../electron/cards/character-convert/snapshot';
import { editorCopyDraft, editorSaveDraft, type CardEditorForm } from '../src/cards/card-editor-draft';
import { makeFixture } from './helpers/convert-fixture';
import { until } from './helpers/until';

const mood = (graceHours: number) => { const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS) as MoodParameters; parameters.longing.graceMs = graceHours * 3_600_000; return { version: 1 as const, parameters }; };
const TEXT = (word: string): Record<CharacterTextField, string> => Object.fromEntries(CARD_TEXT_FIELDS.map(key => [key, `${word} ${key}`])) as Record<CharacterTextField, string>;
/** Two different cards that say something in every field: hers, and what a file or an edit brings. */
const HERS: Required<Pick<CharacterDraft, CardOptionalField>> = {
  mood: mood(3), slowWarmUp: false, realerEmotions: true, understandingNotes: '- 她喜欢雨天', language: 'en', sleepHabit: 80, musicTaste: { tempo: 20, brightness: 70, energy: 35 }, slips: 'less',
  voice: { provider: 'fish', voiceId: 'madeupvoice1', rate: 0.9 }, milestone: { name: 'The parcel', notYet: 'not signed for yet', reached: 'signed for' },
  object: { name: 'notebook', entries: [{ page: 1, text: 'a pressed leaf' }, { page: 2, text: 'a bus ticket' }] },
};
const OTHER: Required<Pick<CharacterDraft, CardOptionalField>> = {
  mood: mood(5), slowWarmUp: true, realerEmotions: true, understandingNotes: '- another note', language: 'zh-CN', sleepHabit: 10, musicTaste: { tempo: 90, brightness: 10, energy: 60 }, slips: 'more',
  voice: { provider: 'system', voiceId: 'Made-up Voice' }, milestone: { name: '那封信', notYet: '还没寄到', reached: '寄到了' }, object: { name: '相册', entries: [{ page: 1, text: '一张合照' }] },
};
const FULL: CharacterDraft = { ...TEXT('hers'), ...HERS };

const publicOf = (store: CharacterCardStore, id: string): CharacterCard => store.publicState().cards.find(card => card.id === id)!;
/** Everything on the card, draft and local. */
const all = (store: CharacterCardStore, id: string) => structuredClone({ ...publicOf(store, id), modelPath: store.getCard(id).modelPath }) as Record<string, unknown>;
/** Her card with every field, linked to a model, "更真实的情绪" on with its timer, her voice counted once. */
async function world(run: (w: { directory: string; store: CharacterCardStore; id: string; updater: CharacterCardUpdater; responses: CharacterResponseStore }) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-card-fields-'));
  try {
    const store = new CharacterCardStore(directory, 'legacy persona'); await store.load();
    const known = new Set(store.publicState().cards.map(card => card.id));
    const id = (await store.save(FULL)).cards.find(card => !known.has(card.id))!.id;
    await store.bindModel(id, path.join(directory, 'made-up.pmx'), 'made-up.pmx');
    await store.setRealerEmotions(id, true);
    await store.setVoices(new Map([[id, OTHER.voice]])); await store.setVoices(new Map([[id, HERS.voice]])); // changed twice: the voice has a count
    await saveCharacterVoice(store, id, HERS.voice);
    const responses = new CharacterResponseStore(directory, () => store.publicState().cards.map(card => card.id)); await responses.load();
    await run({ directory, store, id, responses, updater: new CharacterCardUpdater({ cards: store, responses, directory }) });
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
}
/** Runs one write; the names of everything that is different on the card afterwards (also after a restart). */
async function changes(w: { directory: string; store: CharacterCardStore; id: string }, write: () => Promise<unknown>, id = w.id): Promise<string[]> {
  const before = all(w.store, w.id); await write(); const after = all(w.store, id);
  const again = new CharacterCardStore(w.directory, 'legacy persona'); await again.load();
  assert.deepEqual(all(again, id), after, 'what is on disk is what the app shows');
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key])).sort();
}

test('the samples say something in every field there is, and hers are all on the stored card', async () => {
  assert.deepEqual(Object.keys(HERS).sort(), [...CARD_OPTIONAL_FIELDS].sort());
  assert.deepEqual(Object.keys(OTHER).sort(), [...CARD_OPTIONAL_FIELDS].sort());
  for (const key of CARD_OPTIONAL_FIELDS) if (key !== 'realerEmotions') assert.notDeepEqual(HERS[key], OTHER[key], key);
  assert.deepEqual(cardDraftOf(validateCharacterDraft(FULL)), FULL, 'the validator knows every field');
  await world(async w => {
    const card = publicOf(w.store, w.id) as unknown as Record<string, unknown>;
    for (const key of CARD_DRAFT_FIELDS) assert.deepEqual(card[key], FULL[key], `${key} is on the card`);
    for (const key of CARD_LOCAL_FIELDS) if (key !== 'realerEmotionsExpired') assert.notEqual(card[key], undefined, `${key} is on the card`);
    assert.deepEqual(await changes(w, async () => {}), [], 'a restart changes nothing');
  });
});

test('理解讨论: saving changes her notes, and the mood and the switch only when chosen; nothing else', async () => world(async w => {
  const talk = async (applyMood: boolean, slowWarmUp: boolean | null, notes: string) => {
    const change = { path: 'weights.close', value: 1.3, reason: 'r', effect: 'e', agreed: null };
    const answers = [JSON.stringify({ who: 'w', terms: [], voice: [], mood: { summary: 's', changes: [change] }, slowWarmUp: null, realerEmotions: null, cardEdits: [], questions: ['q?'], closing: 'c' }),
      JSON.stringify({ notes: '- n', summary: 's', mood: { changes: [change] }, slowWarmUp: null, realerEmotions: null, cardEdits: [] })];
    const host = new CharacterUnderstandingHost({
      card: id => publicOf(w.store, id), fingerprint: id => w.store.cardFingerprint(id), model: () => '', publish: () => {}, nonce: () => 'n', sessionId: () => `s${Math.random()}`,
      stream: async (_task, _signal, emit) => { emit('delta', answers.shift() ?? '{}'); return null; },
      // The same call the app makes (electron/wiring/cards-wiring.ts).
      save: async (id, change, expected) => (await w.store.updateInPlace(id, change, { expected, backup: async () => {} })).state,
    });
    const { sessionId } = host.start(w.id, 'manual');
    await until(() => host.current()?.phase !== 'thinking'); host.finish(sessionId);
    await until(() => ['final', 'fallback', 'failed'].includes(host.current()?.phase ?? ''));
    await host.save(sessionId, { notes, applyMood, extended: [], slowWarmUp });
  };
  assert.deepEqual(await changes(w, () => talk(false, null, '- 新的说明')), ['understandingNotes']);
  assert.deepEqual(await changes(w, () => talk(false, true, '- 新的说明')), ['slowWarmUp']);
  assert.deepEqual(await changes(w, () => talk(true, null, '- 新的说明')), ['mood']);
  assert.deepEqual(await changes(w, () => talk(false, null, '')), ['understandingNotes'], 'emptied notes are taken away');
  assert.equal(publicOf(w.store, w.id).understandingNotes, undefined);
}));

const form = (draft: CharacterDraft, change: Partial<CardEditorForm> = {}): CardEditorForm => ({
  text: Object.fromEntries(CARD_TEXT_FIELDS.map(key => [key, draft[key]])) as Record<CharacterTextField, string>, mood: draft.mood, slowWarmUp: draft.slowWarmUp !== false, language: draft.language ?? 'zh-CN',
  sleepHabit: draft.sleepHabit ?? 50, musicTaste: draft.musicTaste ?? { tempo: 50, brightness: 50, energy: 50 }, slips: draft.slips ?? 'default', ...change,
});
test('the editor: an untouched save changes nothing; each control changes its own field, back to the default included', async () => world(async w => {
  const save = (change: Partial<CardEditorForm>) => { const loaded = publicOf(w.store, w.id); return w.store.save(editorSaveDraft(form(loaded, change), loaded), w.id); };
  assert.deepEqual(await changes(w, () => save({})), []);
  assert.deepEqual(await changes(w, () => save({ text: { ...TEXT('hers'), greeting: 'hello again' } })), ['greeting']);
  assert.deepEqual(await changes(w, () => save({ language: 'zh-CN' })), ['language'], 'an English card set to Chinese is a Chinese card');
  assert.notEqual(publicOf(w.store, w.id).language, 'en');
  assert.deepEqual(await changes(w, () => save({ sleepHabit: 50 })), ['sleepHabit']);
  assert.deepEqual(await changes(w, () => save({ slips: 'default' })), ['slips']); assert.equal(publicOf(w.store, w.id).slips, undefined);
  assert.deepEqual(await changes(w, () => save({ musicTaste: { tempo: 50, brightness: 50, energy: 50 } })), ['musicTaste']); assert.equal(publicOf(w.store, w.id).musicTaste, undefined);
  assert.deepEqual(await changes(w, () => save({ mood: OTHER.mood, slowWarmUp: true })), ['mood', 'slowWarmUp']);
}));

test('a copy (the editor\'s and the character page\'s) is the whole card; the model link, the voice\'s count and the consent stay with the original', async () => world(async w => {
  const loaded = publicOf(w.store, w.id);
  const local = [...CARD_LOCAL_FIELDS, 'modelPath', 'realerEmotions', 'name'].filter(key => key !== 'realerEmotionsExpired').sort();
  for (const [what, draft] of [['editor', editorCopyDraft(loaded, editorSaveDraft(form(loaded, {}), loaded))], ['page', cardDraftOf(loaded)]] as const) {
    let copy = '';
    const changed = await changes(w, async () => { const known = new Set(w.store.publicState().cards.map(card => card.id)); copy = (await w.store.save({ ...draft, name: `copy ${what}` })).cards.find(card => !known.has(card.id))!.id; }, undefined);
    assert.deepEqual(changed, [], 'the original is as it was');
    const a = all(w.store, w.id), b = all(w.store, copy);
    assert.deepEqual([...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]) && !local.includes(key)), [], what);
  }
}));

test('用角色卡文件更新: her own export changes nothing, a sparse file only the text, a full file every field but the voice (asked) and the consent', async () => world(async w => {
  const v2 = (card: Partial<CharacterDraft>) => JSON.stringify({ format: 'soft-hearts-character-card', version: 2, card });
  const apply = (text: string, useFileVoice = false) => w.updater.update(w.id, text, w.store.cardFingerprint(w.id), { useFileVoice });
  assert.deepEqual(await changes(w, () => apply(exportCharacterWithResponse(w.store.export(w.id), defaultCharacterResponseProfile()))), []);
  assert.deepEqual(await changes(w, () => apply(v2({ ...TEXT('hers'), greeting: 'hi', mood: HERS.mood }))), ['greeting']);
  assert.deepEqual(await changes(w, () => apply(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { ...TEXT('hers'), greeting: 'hey', extensions: {} } }))), ['greeting']);
  const mine = CARD_OPTIONAL_FIELDS.filter(key => key !== 'realerEmotions' && key !== 'voice');
  const { realerEmotions: _on, ...file } = OTHER;
  assert.deepEqual(await changes(w, () => apply(v2({ ...TEXT('hers'), greeting: 'hey', ...file }))), [...mine].sort(), 'every field a file can bring is taken');
  for (const key of mine) assert.deepEqual(publicOf(w.store, w.id)[key], OTHER[key], key);
  assert.deepEqual((await changes(w, () => apply(v2({ ...TEXT('hers'), greeting: 'hey', ...file }), true))).filter(key => key !== 'voiceRev' && key !== 'voiceSettled'), ['voice'], 'her voice only when asked');
}));

test('export and import: every field travels but the consent, in version 2 and version 3 files', async () => world(async w => {
  const profile = { ...defaultCharacterResponseProfile(), rules: [] } as CharacterResponseProfile;
  for (const text of [w.store.export(w.id), parseCharacterResponseImport(exportCharacterWithResponse(w.store.export(w.id), profile)).baseText]) {
    const known = new Set(w.store.publicState().cards.map(card => card.id));
    const made = (await w.store.import(text)).cards.find(card => !known.has(card.id))! as unknown as Record<string, unknown>;
    for (const key of CARD_DRAFT_FIELDS) assert.deepEqual(made[key], key === 'realerEmotions' ? undefined : FULL[key], key);
  }
}));

test('the small writes: each touches its own field only', async () => world(async w => {
  const { store, id, directory } = w, model = path.join(directory, 'other.pmx');
  assert.deepEqual(await changes(w, () => store.setSlowWarmUp(id, true)), ['slowWarmUp']);
  assert.deepEqual(await changes(w, () => store.saveMoodParameters(id, OTHER.mood.parameters)), ['mood']);
  assert.deepEqual(await changes(w, () => store.ensureMoodTemplates(() => HERS.mood.parameters)), []);
  assert.deepEqual(await changes(w, () => store.activate(id)), []);
  assert.deepEqual((await changes(w, () => saveCharacterVoice(store, id, OTHER.voice))).filter(key => key !== 'voiceRev' && key !== 'voiceSettled'), ['voice']);
  assert.deepEqual((await changes(w, () => store.setVoices(new Map([[id, HERS.voice]])))).filter(key => key !== 'voiceRev'), ['voice']);
  assert.deepEqual(await changes(w, () => store.bindModel(id, model, 'other.pmx')), ['modelName', 'modelPath']);
  assert.deepEqual(await changes(w, () => store.bindModel(id, null)), ['modelName', 'modelPath']);
  assert.deepEqual(await changes(w, () => store.adoptModel({ kind: 'bind', id }, { modelPath: model, modelName: 'other.pmx' })), ['modelName', 'modelPath']);
  assert.deepEqual((await changes(w, () => store.setRealerEmotions(id, false))).filter(key => !key.startsWith('realerEmotions')), []);
  const known = store.publicState().activeId, bin = store.recycleCopy(id)!;
  assert.deepEqual(await changes(w, async () => { await store.remove(id); await store.recycleRestore(id, bin); }), [], 'to the recycle bin and back');
  assert.ok(known);
}));

test('转成另一种语言: every field is carried, written again, or named among what stays behind', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-card-fields-convert-'));
  try {
    const fixture = await makeFixture(directory);
    const { realerEmotions: _on, ...hers } = HERS;
    await fixture.cards.save({ ...hers, language: 'zh-CN' }, fixture.sourceId);
    const snapshot = { ...await readSourceSnapshot(fixture.sourceId, (fixture.service as unknown as { options: { source: Parameters<typeof readSourceSnapshot>[1] } }).options.source), notes: [], profile: null, reviews: null } as unknown as Awaited<ReturnType<typeof readSourceSnapshot>>;
    const persona = { ...TEXT('EN'), understandingNotes: '- EN' };
    let draft: CharacterDraft | null = null;
    try { draft = buildConversion({ snapshot, target: 'en', persona, translated: new Map(), names: { 'her-name': null, 'her-nickname': null, 'user-nickname': null }, newId: 'made-up-new-id', providerScope: 'p', scopeKey: 's', now: Date.now(), leftOut: { has: () => true } as unknown as ReadonlySet<string> }).draft; }
    catch (error) { assert.fail(error as Error); }
    // What stays behind has to be said, by the word the user reads: the table alone cannot decide to drop a field silently.
    const said = CONVERSION_NOT_COPIED.join(''), SAID: Partial<Record<string, string>> = { realerEmotions: '更真实的情绪', voice: '声音', milestone: '里程碑', object: '物件' };
    for (const key of CARD_OPTIONAL_FIELDS) {
      const rule = CONVERSION_CARD_FIELDS[key], value: unknown = (draft as unknown as CharacterDraft)[key];
      if (rule === 'same') assert.deepEqual(value, HERS[key], `${key} is the same her`);
      else if (rule === 'left') { assert.equal(value, undefined, `${key} stays behind`); assert.ok(SAID[key] && said.includes(SAID[key]), `the preview says ${key} stays behind`); }
      else assert.notEqual(value, undefined, key);
    }
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});

test('a change says what it takes away: null takes an optional field, not naming one never does', async () => world(async w => {
  const { store, id } = w;
  assert.deepEqual(await changes(w, () => store.save({}, id)), []);
  assert.deepEqual(await changes(w, () => store.save(Object.fromEntries(CARD_OPTIONAL_FIELDS.map(key => [key, undefined])) as CharacterCardChange, id)), [], 'undefined is not mentioned');
  assert.deepEqual(await changes(w, () => store.save({ voice: { provider: 'nobody' } } as unknown as CharacterCardChange, id)), [], 'a voice that is none never takes hers away');
  for (const key of CARD_OPTIONAL_FIELDS) {
    const changed = (await changes(w, () => store.save({ [key]: null } as CharacterCardChange, id))).filter(name => name !== 'voiceRev');
    assert.deepEqual(changed, key === 'realerEmotions' ? [] : [key], key);
  }
  await assert.rejects(store.save({ modelPath: 'C:/x.pmx' } as unknown as CharacterCardChange, id), /./, 'what a draft may not carry is still refused');
}));

test('a change that makes the whole persona too long is refused and nothing is written', async () => world(async w => {
  const before = all(w.store, w.id);
  await assert.rejects(w.store.save({ systemPrompt: 'x'.repeat(200_000) }, w.id));
  assert.deepEqual(all(w.store, w.id), before);
}));

test('the editor: a number its slider can only show rounded stays as the card has it until the slider is moved', async () => world(async w => {
  // A card file may say 83; a slider with steps of 5 shows 85 (the browser rounds it), and an untouched save wrote that back.
  await w.store.save({ sleepHabit: 83, musicTaste: { tempo: 22, brightness: 70, energy: 33 } }, w.id);
  const save = (change: Partial<CardEditorForm>) => { const loaded = publicOf(w.store, w.id); return w.store.save(editorSaveDraft(form(loaded, change), loaded), w.id); };
  assert.deepEqual(await changes(w, () => save({ sleepHabit: 85, musicTaste: { tempo: 20, brightness: 70, energy: 35 } })), []);
  assert.deepEqual(await changes(w, () => save({ sleepHabit: 90, musicTaste: { tempo: 25, brightness: 70, energy: 35 } })), ['musicTaste', 'sleepHabit']);
  assert.equal(publicOf(w.store, w.id).sleepHabit, 90); assert.deepEqual(publicOf(w.store, w.id).musicTaste, { tempo: 25, brightness: 70, energy: 33 });
}));
