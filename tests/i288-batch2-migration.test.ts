// I-288 batch 2 (1A): the one move from the system voice to
// her own instrument voice. Every character on the system voice and the global default move once; the whole voice before is kept in
// settings.json; 「换回系统语音」 puts back exactly what the move left untouched since; a broken file never fails the start; an older
// version reads the moved profile as the system voice. Real SettingsStore in a fresh temporary folder; fake cards; made-up names only.
import test, { type TestContext } from 'node:test';
import { setUiLanguage } from '../shared/foundation/ui-language';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import type { AppSettings } from '../shared/foundation/settings';
import { normalizeCharacterVoice, type CharacterVoice } from '../shared/foundation/character-voice';
import { cleanInstrumentMigration, type InstrumentVoiceMigration } from '../shared/foundation/instrument-migration';
import { cardsToMove, instrumentRevertPlan, planInstrumentMigration, revertIsEmpty } from '../shared/voice/instrument-migration';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { AssetRegistry } from '../electron/foundation/assets';
import { SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { validateSettingsSave } from '../electron/settings/save-form';
import { migrateToInstrumentVoice, type InstrumentMigrationPorts } from '../electron/voice/instrument-migration-step';
import { InstrumentMigrationRow } from '../src/voice/instrument/migration-row';
import { GeneInstallationStore, PREINSTALLED_PRESETS } from '../electron/cards/gene-preinstalled-card';
import { presetInstruments } from '../electron/cards/preset-instruments';
import { until } from './helpers/until';

const PREFIX = 'soft-hearts-i288-migration-';
async function folder(t: TestContext): Promise<string> {
  const root = await realpath(os.tmpdir());
  const directory = await mkdtemp(path.join(root, PREFIX));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(root));
    assert.ok(path.basename(directory).startsWith(PREFIX));
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}
const secrets: SecretStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`encrypted:${value}`), decryptString: bytes => bytes.toString().slice('encrypted:'.length) };
const KEY = 'placeholder-bailian-key-not-real';
const GENE_ID = '11111111-1111-4111-8111-111111111111';

/** A profile as an older version left it: the system voice everywhere, a Bailian key saved (encrypted), one preinstalled Drama 3 card. */
async function oldProfile(t: TestContext, tts: Partial<AppSettings['tts']> | null = { provider: 'system' }) {
  const directory = await folder(t);
  const settings = { ...structuredClone(DEFAULT_SETTINGS), ...(tts ? { tts: { ...structuredClone(DEFAULT_TTS_CONFIG), ...tts, apiKey: undefined } } : {}),
    ...(tts ? { ttsApiKeyEncrypted: Buffer.from(`encrypted:${KEY}`).toString('base64') } : {}) };
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify(settings, null, 2));
  const store = new SettingsStore(directory, secrets, new AssetRegistry());
  await store.load();
  const cards = new Map<string, unknown>([
    ['mira', { provider: 'system', voiceId: 'her-uri', rate: 1.2, pitch: 0.9, description: '少女音，清亮', reading: [{ from: 'Mira', to: '米拉' }] }],
    ['nox', { provider: 'system', voiceId: '' }],
    [GENE_ID, { provider: 'fish', voiceId: '395e6370541e49948220a7af1a60bfae' }],
    ['ivy', { provider: 'bailian', voiceId: 'longanhuan_v3.1', rate: 0.9 }],
    ['broken', { provider: 'robot', voiceId: 42 }],
  ]);
  const writes: Map<string, CharacterVoice>[] = [];
  let failCards = false;
  const ports: InstrumentMigrationPorts = {
    settings: () => store.current, savedSettings: true, unreadable: store.unreadable?.kind ?? null,
    update: change => store.update(change), hold: change => store.hold(change),
    cards: () => [...cards].map(([id, voice]) => ({ id, voice })),
    presetInstruments: async () => new Map([[GENE_ID, 'square' as const]]),
    setVoices: async voices => { if (failCards) throw new Error('synthetic card write failure'); writes.push(new Map(voices)); for (const [id, voice] of voices) cards.set(id, voice); },
    now: () => new Date('2026-12-11T12:00:00Z'), log: () => {},
  };
  return { directory, store, cards, writes, ports, failCards: (value: boolean) => { failCards = value; } };
}
const fileOf = async (directory: string) => JSON.parse(await readFile(path.join(directory, 'settings.json'), 'utf8'));

test('the move: every system-voice character and the global default, once; the whole voice before is kept; nothing else moves', async t => {
  const profile = await oldProfile(t);
  const outcome = await migrateToInstrumentVoice(profile.ports);
  assert.deepEqual([outcome.kind, outcome.cards, outcome.global, outcome.written], ['moved', 2, true, 3]);
  assert.deepEqual(profile.cards.get('mira'), { provider: 'instrument', voiceId: '', description: '少女音，清亮', reading: [{ from: 'Mira', to: '米拉' }], kept: { system: { voiceId: 'her-uri', rate: 1.2, pitch: 0.9 } } },
    'her description and reading stay; the system voice\'s name, pace and pitch stay findable on the card and in the record');
  assert.deepEqual(profile.cards.get('nox'), { provider: 'instrument', voiceId: '' });
  assert.deepEqual(profile.cards.get(GENE_ID), { provider: 'fish', voiceId: '395e6370541e49948220a7af1a60bfae', instrument: 'square' }, 'the preinstalled card keeps Drama 3, gets its instrument');
  assert.deepEqual(profile.cards.get('ivy'), { provider: 'bailian', voiceId: 'longanhuan_v3.1', rate: 0.9 }, 'a paid voice the user chose is not touched');
  assert.deepEqual(profile.cards.get('broken'), { provider: 'robot', voiceId: 42 }, 'a card voice that cannot be read stays exactly as it is');
  const stored = await fileOf(profile.directory);
  assert.equal(stored.tts.provider, 'instrument');
  const record = stored.instrumentVoiceMigration as InstrumentVoiceMigration;
  assert.deepEqual([record.version, record.at, record.global, record.cardsDone, record.filled], [1, '2026-12-11T12:00:00.000Z', true, true, 1]);
  assert.deepEqual(record.cards.find(card => card.id === 'mira')?.before, normalizeCharacterVoice({ provider: 'system', voiceId: 'her-uri', rate: 1.2, pitch: 0.9, description: '少女音，清亮', reading: [{ from: 'Mira', to: '米拉' }] }));
  // The key stays where it was (encrypted) and never lands in the record or in plain text.
  const text = JSON.stringify(stored);
  assert.ok(!text.includes(KEY), 'no plain key anywhere in settings.json');
  assert.ok(!JSON.stringify(record).includes('apiKey') && !JSON.stringify(record).includes('Encrypted'), 'the record holds voices only');
  assert.equal(profile.store.current.tts?.apiKey, KEY, 'the key still works');
  // Once: a second start moves nobody and writes nothing.
  const again = await migrateToInstrumentVoice(profile.ports);
  assert.deepEqual([again.kind, again.written, profile.writes.length], ['done', 0, 1]);
  // Even a character the user moved back to the system voice by hand afterwards stays there.
  profile.cards.set('nox', { provider: 'system', voiceId: '' });
  await migrateToInstrumentVoice(profile.ports);
  assert.deepEqual(profile.cards.get('nox'), { provider: 'system', voiceId: '' });
});

test('an interrupted start (the card write failed) finishes at the next one, writing each card once', async t => {
  const profile = await oldProfile(t);
  profile.failCards(true);
  const first = await migrateToInstrumentVoice(profile.ports);
  assert.equal(first.written, 0);
  assert.equal((await fileOf(profile.directory)).instrumentVoiceMigration.cardsDone, false, 'the record is there, the cards are still to be written');
  assert.equal(profile.cards.get('mira') && (profile.cards.get('mira') as CharacterVoice).provider, 'system');
  profile.failCards(false);
  // One card was written meanwhile (as if half the write had landed): it is not written twice.
  const record = profile.store.current.instrumentVoiceMigration!;
  profile.cards.set('nox', record.cards.find(card => card.id === 'nox')!.after);
  const second = await migrateToInstrumentVoice(profile.ports);
  assert.deepEqual([second.kind, second.written, [...profile.writes[0].keys()].sort()], ['finished', 2, [GENE_ID, 'mira'].sort()]);
  assert.equal((await fileOf(profile.directory)).instrumentVoiceMigration.cardsDone, true);
  assert.deepEqual(cardsToMove(profile.store.current.instrumentVoiceMigration!, profile.ports.cards(), new Map([[GENE_ID, 'square']])).size, 0, 'nothing left to write');
});

test('换回系统语音: exactly the voices from before, field by field; a character changed since is left alone; the default only while it is still the instrument', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const record = profile.store.current.instrumentVoiceMigration!;
  // After the move the user gave Nox Drama 3 on the character page.
  profile.cards.set('nox', { provider: 'fish', voiceId: 'abc' });
  const plan = instrumentRevertPlan(record, profile.ports.cards(), profile.store.current.tts!.provider);
  assert.deepEqual(plan.cards.map(card => card.id), ['mira']);
  assert.deepEqual(plan.cards[0].voice, { provider: 'system', voiceId: 'her-uri', rate: 1.2, pitch: 0.9, description: '少女音，清亮', reading: [{ from: 'Mira', to: '米拉' }] });
  assert.equal(plan.global, true);
  // The global default chosen again by the user (Drama 3) is not touched; once reverted, the row has nothing left.
  assert.equal(instrumentRevertPlan(record, profile.ports.cards(), 'fish').global, false);
  for (const card of plan.cards) profile.cards.set(card.id, card.voice);
  assert.ok(revertIsEmpty(instrumentRevertPlan(record, profile.ports.cards(), 'system')));
  // Not done yet (cards still to write): nothing is offered.
  assert.ok(revertIsEmpty(instrumentRevertPlan({ ...record, cardsDone: false }, profile.ports.cards(), 'instrument')));
});

test('the record is the host\'s: a window\'s save can neither plant, change nor drop it', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const stored = profile.store.current.instrumentVoiceMigration!;
  const forged = { ...structuredClone(profile.store.current), instrumentVoiceMigration: { ...stored, cards: [], global: false } };
  assert.deepEqual(validateSettingsSave(forged, profile.store.current).instrumentVoiceMigration, stored, 'a forged record is ignored');
  const { instrumentVoiceMigration: _dropped, ...without } = structuredClone(profile.store.current);
  assert.deepEqual(validateSettingsSave(without, profile.store.current).instrumentVoiceMigration, stored, 'a form without it keeps it');
  await profile.store.save(without);
  assert.deepEqual((await fileOf(profile.directory)).instrumentVoiceMigration, stored);
  // A fresh store (no record yet) never takes one from a window.
  const fresh = structuredClone(DEFAULT_SETTINGS) as AppSettings;
  assert.equal(validateSettingsSave({ ...fresh, instrumentVoiceMigration: stored }, fresh).instrumentVoiceMigration, undefined);
});

test('broken things never fail the start: an unreadable record counts as done, an unreadable settings.json is left alone, a fresh profile gets a marker in memory', async t => {
  assert.deepEqual(cleanInstrumentMigration('garbage'), { version: 1, at: '', global: false, cards: [], cardsDone: true, filled: 0 }, 'present but unreadable: ran, nothing to put back');
  assert.equal(cleanInstrumentMigration(undefined), undefined);
  const partly = cleanInstrumentMigration({ version: 1, at: 7, global: 'yes', cards: [{ id: 'mira', before: { provider: 'system', voiceId: '' }, after: { provider: 'instrument', voiceId: '' } }, { id: '../x', before: {}, after: {} }, null], cardsDone: false, filled: -1 });
  assert.deepEqual(partly, { version: 1, at: '', global: false, cards: [{ id: 'mira', before: { provider: 'system', voiceId: '' }, after: { provider: 'instrument', voiceId: '' } }], cardsDone: false, filled: 0 });
  // A hand-edited record in the file: the store loads, the move does not run again.
  const directory = await folder(t);
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify({ ...structuredClone(DEFAULT_SETTINGS), tts: { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }, instrumentVoiceMigration: [1, 2, 3] }));
  const store = new SettingsStore(directory, secrets, new AssetRegistry());
  await store.load();
  assert.equal(store.current.tts?.provider, 'system');
  let wrote = 0;
  const base: InstrumentMigrationPorts = { settings: () => store.current, savedSettings: true, unreadable: null, update: async change => { wrote++; return store.update(change); },
    hold: change => store.hold(change), cards: () => [{ id: 'mira', voice: { provider: 'system', voiceId: '' } }], presetInstruments: async () => new Map(),
    setVoices: async () => { wrote++; }, now: () => new Date(0), log: () => {} };
  assert.equal((await migrateToInstrumentVoice(base)).kind, 'done');
  assert.equal(wrote, 0);
  // settings.json there but unreadable this run: nothing is written, the next start tries again.
  const kept = await migrateToInstrumentVoice({ ...base, settings: () => structuredClone(DEFAULT_SETTINGS) as AppSettings, unreadable: 'kept-in-place' });
  assert.deepEqual([kept.kind, wrote], ['skipped', 0]);
  // A fresh profile: a marker in memory only (its first save writes it); nothing on disk.
  let remembered: AppSettings | null = null;
  const fresh = await migrateToInstrumentVoice({ ...base, settings: () => structuredClone(DEFAULT_SETTINGS) as AppSettings, savedSettings: false,
    cards: () => [{ id: 'gene', voice: { provider: 'fish', voiceId: 'x', instrument: 'square' } }], hold: async change => { remembered = change(structuredClone(DEFAULT_SETTINGS)); } });
  assert.deepEqual([fresh.kind, wrote], ['fresh', 0]);
  assert.equal(remembered!.instrumentVoiceMigration?.cardsDone, true);
  // A file without TTS settings: the default moves (it was the system voice), nothing is written to tts, 换回 writes the system voice.
  const plan = planInstrumentMigration({ savedSettings: true, ttsProvider: undefined, cards: [], presetInstruments: new Map(), at: 'now' });
  assert.deepEqual([plan.record.global, plan.writeGlobal], [true, false]);
  // A user who chose Drama 3 globally: the default stays Drama 3.
  assert.equal(planInstrumentMigration({ savedSettings: true, ttsProvider: 'fish', cards: [], presetInstruments: new Map(), at: 'now' }).record.global, false);
});

// ---- An older version reading a moved profile (frozen copies of its rules: electron/voice/tts.ts and shared/foundation/character-voice.ts
// before I-288 batch 2). It does not know 'instrument': it reads the provider as the system voice and the card voice as none, which its
// I-162 start step then fills with the system voice. Nothing fails; the user hears the system voice, as before the update.
const OLD_PROVIDERS = ['system', 'bailian', 'fish'];
const oldGlobalProvider = (provider: unknown) => provider === 'bailian' || provider === 'fish' ? provider : 'system';
const oldCardVoice = (voice: unknown) => {
  const raw = voice as { provider?: unknown } | null;
  return raw && typeof raw === 'object' && OLD_PROVIDERS.includes(raw.provider as string) ? raw : undefined;
};

test('an older version reads the moved profile as the system voice (and keeps the record it does not know)', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const stored = await fileOf(profile.directory);
  assert.equal(oldGlobalProvider(stored.tts.provider), 'system');
  assert.equal(oldCardVoice(profile.cards.get('mira')), undefined, 'her card voice reads as none there');
  // Its I-162 step gives such a card the voice she speaks with: the global one, the system voice.
  assert.deepEqual({ provider: oldGlobalProvider(stored.tts.provider), voiceId: '' }, { provider: 'system', voiceId: '' });
  // The preinstalled card keeps Drama 3 there (its instrument is a field the older version drops when it next writes the card).
  assert.deepEqual(oldCardVoice(profile.cards.get(GENE_ID)), { provider: 'fish', voiceId: '395e6370541e49948220a7af1a60bfae', instrument: 'square' });
  // The record is an unknown top-level field to it: kept aside and written back (docs/claude/2026-11-04-keep-unknown-fields.md), so coming
  // back to this version finds the move done and does not move anyone again.
  assert.ok(stored.instrumentVoiceMigration);
});

test('after the move she speaks with her instrument voice; a character the user puts back on the system voice speaks with it', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const card = (id: string) => ({ id, name: 'Mira', description: '', personality: '', voice: profile.cards.get(id) as CharacterVoice });
  const moved = characterTtsConfig(profile.store.current, card('mira'));
  assert.deepEqual([moved.provider, moved.voicePlan?.instrument], ['instrument', 'square']);
  const plan = instrumentRevertPlan(profile.store.current.instrumentVoiceMigration, profile.ports.cards(), 'instrument');
  profile.cards.set('mira', plan.cards.find(item => item.id === 'mira')!.voice);
  const back = characterTtsConfig({ ...profile.store.current, tts: { ...profile.store.current.tts!, provider: 'system' } }, card('mira'));
  assert.deepEqual([back.provider, back.voicePlan?.systemVoiceURI], ['system', 'her-uri']);
});

// ---- The line under 「声音」 (src/voice/instrument/migration-row.ts), on a minimal fake element (no DOM library in this repo).
function fakeRoot() {
  const make = (tag: string): Record<string, unknown> => ({ tag, textContent: '', hidden: false, disabled: false, onclick: null, type: '', className: '' });
  const children: Record<string, unknown>[] = [];
  const root = { hidden: false, classList: { add: () => {} }, ownerDocument: { createElement: make, createTextNode: (text: string) => ({ text }) },
    replaceChildren: (...items: Record<string, unknown>[]) => { children.splice(0, children.length, ...items); } };
  return { root: root as unknown as HTMLElement, line: () => children[0], button: () => children[2] as { onclick: () => void; disabled: boolean; textContent: string } };
}

test('the line shows how many moved and 换回 puts back only what the move left, through the ordinary saves; then it hides', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const { root, line, button } = fakeRoot();
  const saved: string[] = [], notices: string[] = [];
  let settings = profile.store.current;
  const row = new InstrumentMigrationRow(root, { settings: () => settings, cards: () => profile.ports.cards(),
    saveCardVoice: async (id, voice) => { saved.push(id); profile.cards.set(id, voice); },
    saveGlobalSystem: async () => { settings = { ...settings, tts: { ...settings.tts!, provider: 'system' } }; saved.push('global'); return true; },
    notify: message => notices.push(message) });
  assert.equal(root.hidden, false);
  assert.equal(line().textContent, '已把 2 个角色从系统语音换成她自己的乐器声。');
  assert.equal(button().textContent, '换回系统语音');
  profile.cards.set('nox', { provider: 'instrument', voiceId: '', instrument: 'hum' }); // changed after the move: not put back
  button().onclick();
  await until(() => notices.length >= 1);
  assert.deepEqual(saved, ['mira', 'global']);
  assert.deepEqual(profile.cards.get('nox'), { provider: 'instrument', voiceId: '', instrument: 'hum' });
  assert.match(notices[0], /已换回系统语音（1 个角色）/u);
  assert.equal(root.hidden, true, 'nothing left to put back');
  // A profile that never moved has no line.
  const empty = fakeRoot();
  new InstrumentMigrationRow(empty.root, { settings: () => structuredClone(DEFAULT_SETTINGS) as AppSettings, cards: () => [], saveCardVoice: async () => {}, saveGlobalSystem: async () => true, notify: () => {} });
  assert.equal(empty.root.hidden, true);
});

test('the line counts what 换回 can put back now, not how many moved: changed ones drop out, only the default left has its own sentence, nothing left hides it', async t => {
  const profile = await oldProfile(t);
  await migrateToInstrumentVoice(profile.ports);
  const { root, line } = fakeRoot();
  const row = new InstrumentMigrationRow(root, { settings: () => profile.store.current, cards: () => profile.ports.cards(), saveCardVoice: async () => {}, saveGlobalSystem: async () => true, notify: () => {} });
  assert.equal(line().textContent, '已把 2 个角色从系统语音换成她自己的乐器声。');
  profile.cards.set('nox', { provider: 'instrument', voiceId: '', instrument: 'hum' });
  row.refresh();
  assert.equal(line().textContent, '已把 1 个角色从系统语音换成她自己的乐器声。', 'one was changed since: one is counted');
  setUiLanguage('en');
  try { row.refresh(); assert.equal(line().textContent, 'Moved 1 character from the system voice to their own instrument voice.'); } finally { setUiLanguage('zh-CN'); }
  profile.cards.set('mira', { provider: 'instrument', voiceId: '', instrument: 'ocarina' });
  row.refresh();
  assert.equal(root.hidden, false);
  assert.equal(line().textContent, '默认声音已从系统语音换成她自己的乐器声。', 'only the default can be put back');
});

test('the preinstalled cards are known by their installation records, never by name: Gene square, One cello, Mumi hum', async t => {
  const directory = await folder(t);
  const installed = new Map<string, string>();
  for (const preset of PREINSTALLED_PRESETS) {
    const store = new GeneInstallationStore(directory, undefined, preset);
    const record = await store.reserve(new Set(), false, null);
    if (preset.key.endsWith('-en')) continue; // an English twin whose install never finished: not a preset card yet
    await store.complete(record);
    installed.set(record.cardId, preset.key);
  }
  const found = await presetInstruments(directory);
  assert.deepEqual([...found.values()].sort(), ['cello', 'hum', 'square']);
  for (const [id, instrument] of found) assert.equal(instrument, { 'soft-hearts:gene-balanced': 'square', 'soft-hearts:one': 'cello', 'soft-hearts:mumi': 'hum' }[installed.get(id)!]);
  assert.equal((await presetInstruments(await folder(t))).size, 0, 'a profile without records has none');
});
