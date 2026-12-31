// Where her pace is kept, who writes it and what she is then read at: every cell of the table in docs/claude/2026-12-29-card-that-works.md (I-316). The
// rows are the voices that can be reading her, the columns the ways a pace is changed or carried. A cell says what is on her card, what is kept with
// her model, and the pace she is read at after it: `card/model/read`, in percent; `-` is none, `x` is refused and nothing written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { portableCharacterVoice, type CharacterVoice } from '../shared/foundation/character-voice';
import type { AppSettings } from '../shared/foundation/settings';
import { characterTtsConfig, inheritedPace, newCharacterVoice } from '../shared/voice';
import { planCharacterCardUpdate } from '../shared/cards/character-card-update';
import { defaultCharacterMoodTemplate } from '../shared/cards/character-cards';
import { applyVoiceDraft, saveVoicePanel } from '../src/voice/audition-voice';
import { fixture, flush, withDom } from './helpers/character-voice-page';
import { bailian, FISH, fish, HER, MODEL, OTHER, SLOWER, system, world } from './helpers/own-voice-pace-world';

const SECOND = 'C:/m/two.pmx', THEIRS = 'C:/m/theirs.pmx', instrument: CharacterVoice = { provider: 'instrument', voiceId: '' };
const kept = (characterId: string, modelPath: string, rate: number) => ({ characterId, modelPath, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', fishVoiceId: FISH, rate });
/** 1.00 with her model, 1.20 with another one of hers, 1.10 for everyone. */
const BOUND = [kept(HER, MODEL, 1), kept(HER, SECOND, 1.2), kept(OTHER, THEIRS, 1)];
type Row = { voice?: CharacterVoice; tts?: object };
const ROWS: Record<string, Row> = {
  'Drama 3 of her own, no number': { voice: fish },
  'Drama 3 of her own, 90': { voice: { ...fish, rate: 0.9 } },
  'Bailian of her own, 90': { voice: { ...bailian, rate: 0.9 } },
  'system voice of her own, 90': { voice: { ...system, rate: 0.9 } },
  'instrument of her own': { voice: instrument },
  'follows the default: Bailian': { tts: { provider: 'bailian' } },
  'follows the default: Bailian, nothing kept': { tts: { provider: 'bailian', styleBindings: [] } },
  'follows the default: system': { tts: { provider: 'system' } },
  'follows the default: instrument': {},
  'Drama 3 at 90 without its key, Bailian stands in': { voice: { ...fish, rate: 0.9 }, tts: { provider: 'bailian', fishApiKey: '' } },
  'Drama 3 at 90 without its key, the system voice stands in': { voice: { ...fish, rate: 0.9 }, tts: { provider: 'system', fishApiKey: '' } },
};
type W = ReturnType<typeof world>;
const make = ({ voice, tts }: Row, other = false): W => world({ ...(other ? { other: voice, stage: [HER, OTHER] } : { voice }), tts: { rate: 1.1, styleBindings: structuredClone(BOUND), ...tts } });
const percent = (rate: number | undefined): string => rate === undefined ? '-' : String(Math.round(rate * 100));
/** What she is read at, as the voice pipeline has it. */
const readAt = (settings: AppSettings, voice: CharacterVoice | undefined, id = HER, model = settings.model?.path ?? ''): string => {
  const config = characterTtsConfig(settings, { id, voice } as never, model), used = config.voicePlan!.used;
  return used === 'instrument' ? '-' : percent(used === 'system' ? config.voicePlan!.rate ?? 1 : config.rate);
};
const cell = (w: W, id = HER): string => {
  const model = id === HER ? w.settings().model!.path : '', place = id === HER ? model : THEIRS;
  return [percent(w.voice(id)?.rate), percent(w.settings().tts!.styleBindings!.find(item => item.characterId === id && item.modelPath === place)?.rate), readAt(w.settings(), w.voice(id), id, model)].join('/');
};
const wrote = (w: W, id = HER): string => w.written.length ? cell(w, id) : 'x';
/** 「她的声音」 opened for her, changed by hand and saved. */
const page = async (w: W, change: (f: ReturnType<typeof fixture>) => void): Promise<void> => withDom(async () => {
  const settings = w.settings(), f = fixture({ ready: true, newDefault: newCharacterVoice(settings), inheritedPace: () => inheritedPace(settings, HER, settings.model!.path) });
  f.controls.select({ id: HER, name: '小测', ...(w.voice() ? { voice: w.voice()! } : {}) }, false);
  change(f);
  f.by('character-voice-save').onclick?.();
  await flush();
  if (f.calls.length) await w.bridge.saveCharacterVoice(HER, f.calls[0]![1] as CharacterVoice, () => {});
});
const slide = (id: string, value: string) => (f: ReturnType<typeof fixture>) => { const node = f.by(id); node.value = value; node.oninput?.(); };
const COLUMNS: Record<string, (row: Row) => Promise<string>> = {
  now: async row => cell(make(row)),
  'the card in the chat': async row => { const w = make(row); if (!(await w.say('说慢一点', SLOWER)).card) return 'x'; await w.tap(); return wrote(w); },
  'the same, to someone beside her': async row => { const w = make(row, true); if (!(await w.say('说慢一点', SLOWER, OTHER)).card) return 'x'; await w.tap(); return wrote(w, OTHER); },
  'set_setting': async row => { const w = make(row); await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 }); return wrote(w); },
  'and taken back': async row => { const w = make(row), before = [w.voice(), w.settings().tts]; if (!(await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 })).ok) return 'x'; await w.undo.at(-1)!.run(() => {}); assert.deepEqual([w.voice(), w.settings().tts], before, 'all of it as it was'); return cell(w); },
  'and with her other model on': async row => { const w = make(row); await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 }); w.settings().model!.path = SECOND; return cell(w); },
  'the slider of her page': async row => { const w = make(row); await page(w, slide('character-voice-rate', '0.85')); return wrote(w); },
  'her page, only the description': async row => { const w = make(row); await page(w, slide('character-voice-description', '轻一点')); return wrote(w); },
  'her page, away and back': async row => {
    const w = make(row), own = w.voice(); if (!own) return cell(w);
    for (const provider of [own.provider === 'instrument' ? 'system' : 'instrument', own.provider]) await page(w, f => f.choose('character-voice-provider', provider));
    return wrote(w);
  },
  'set_voice_style': async row => { const w = make(row); await w.agent.call('set_voice_style', { rate: 0.85 }); return wrote(w); },
  'the voice panel': async row => {
    const w = make(row), settings = w.settings(), context = { characterId: HER, modelPath: MODEL }, config = characterTtsConfig(settings, { id: HER, voice: w.voice() } as never);
    const shown = { ...config, provider: settings.tts!.provider };
    await saveVoicePanel({ ...shown, rate: 0.85 }, { tts: settings.tts, shown, context, save: async draft => { await w.bridge.saveSettings({ ...settings, tts: applyVoiceDraft(settings.tts, draft, context) }, () => {}); },
      readCards: async () => {}, refuse: () => {}, card: () => ({ id: HER, voice: w.voice() }) as never, write: async (id, voice) => { await w.bridge.saveCharacterVoice(id, voice, () => {}); } });
    return wrote(w);
  },
  'exported and imported': async row => { const w = make(row); w.settings().tts!.styleBindings = []; w.wear(portableCharacterVoice(w.voice())); return cell(w); },
  'updated from a file that says 100': async row => {
    const w = make(row); if (!w.voice()) return cell(w);
    const text = { name: '小测', description: '她', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '', mood: defaultCharacterMoodTemplate() }, rules = { rules: [] } as never;
    const { draft } = planCharacterCardUpdate({ ...text, voice: w.voice() } as never, rules, { format: 'soft-hearts-v3', draft: { ...text, voice: { ...w.voice()!, rate: 1 } } } as never, { useFileVoice: true });
    w.wear(draft.voice); return cell(w);
  },
};

const TABLE: Record<string, Record<string, string>> = {
  'Drama 3 of her own, no number': {
    now: '-/100/100', 'the card in the chat': '85/100/85', 'the same, to someone beside her': '85/100/85', set_setting: '85/100/85',
    'and taken back': '-/100/100', 'and with her other model on': '85/120/85', 'the slider of her page': '85/100/85',
    'her page, only the description': '-/100/100', 'her page, away and back': '-/100/100', set_voice_style: '85/100/85', 'the voice panel': '85/85/85',
    'exported and imported': '-/-/110', 'updated from a file that says 100': '100/100/100',
  },
  'Drama 3 of her own, 90': {
    now: '90/100/90', 'the card in the chat': '75/100/75', 'the same, to someone beside her': '75/100/75', set_setting: '85/100/85',
    'and taken back': '90/100/90', 'and with her other model on': '85/120/85', 'the slider of her page': '85/100/85',
    'her page, only the description': '90/100/90', 'her page, away and back': '90/100/90', set_voice_style: '85/100/85', 'the voice panel': '85/85/85',
    'exported and imported': '90/-/90', 'updated from a file that says 100': '100/100/100',
  },
  'Bailian of her own, 90': {
    now: '90/100/90', 'the card in the chat': '75/100/75', 'the same, to someone beside her': '75/100/75', set_setting: '85/100/85',
    'and taken back': '90/100/90', 'and with her other model on': '85/120/85', 'the slider of her page': '85/100/85',
    'her page, only the description': '90/100/90', 'her page, away and back': '90/100/90', set_voice_style: '85/100/85', 'the voice panel': '85/85/85',
    'exported and imported': '90/-/90', 'updated from a file that says 100': '100/100/100',
  },
  'system voice of her own, 90': {
    now: '90/100/90', 'the card in the chat': 'x', 'the same, to someone beside her': '75/100/75', set_setting: '85/100/85', 'and taken back': '90/100/90',
    'and with her other model on': '85/120/85', 'the slider of her page': '85/100/85', 'her page, only the description': '90/100/90',
    'her page, away and back': '90/100/90', set_voice_style: '90/85/90', 'the voice panel': '90/85/90', 'exported and imported': '90/-/90',
    'updated from a file that says 100': '-/100/100',
  },
  'instrument of her own': {
    now: '-/100/-', 'the card in the chat': 'x', 'the same, to someone beside her': 'x', set_setting: 'x', 'and taken back': 'x',
    'and with her other model on': '-/120/-', 'the slider of her page': '-/100/-', 'her page, only the description': '-/100/-',
    'her page, away and back': '-/100/-', set_voice_style: '-/85/-', 'the voice panel': '-/85/-', 'exported and imported': '-/-/-',
    'updated from a file that says 100': '-/100/-',
  },
  'follows the default: Bailian': {
    now: '-/100/100', 'the card in the chat': '-/85/85', 'the same, to someone beside her': 'x', set_setting: '-/85/85', 'and taken back': '-/100/100',
    'and with her other model on': '-/120/120', 'the slider of her page': '85/100/85', 'her page, only the description': '-/100/100',
    'her page, away and back': '-/100/100', set_voice_style: '-/85/85', 'the voice panel': '-/85/85', 'exported and imported': '-/-/110',
    'updated from a file that says 100': '-/100/100',
  },
  'follows the default: Bailian, nothing kept': {
    now: '-/-/110', 'the card in the chat': '-/95/95', 'the same, to someone beside her': 'x', set_setting: '-/85/85', 'and taken back': '-/-/110',
    'and with her other model on': '-/-/85', 'the slider of her page': '85/-/85', 'her page, only the description': '-/-/110',
    'her page, away and back': '-/-/110', set_voice_style: '-/85/85', 'the voice panel': '-/85/85', 'exported and imported': '-/-/110',
    'updated from a file that says 100': '-/-/110',
  },
  'follows the default: system': {
    now: '-/100/100', 'the card in the chat': 'x', 'the same, to someone beside her': 'x', set_setting: 'x', 'and taken back': 'x',
    'and with her other model on': '-/120/100', 'the slider of her page': '85/100/85', 'her page, only the description': '-/100/100',
    'her page, away and back': '-/100/100', set_voice_style: '-/85/100', 'the voice panel': '-/85/100', 'exported and imported': '-/-/100',
    'updated from a file that says 100': '-/100/100',
  },
  'follows the default: instrument': {
    now: '-/100/-', 'the card in the chat': 'x', 'the same, to someone beside her': 'x', set_setting: 'x', 'and taken back': 'x',
    'and with her other model on': '-/120/-', 'the slider of her page': '-/100/-', 'her page, only the description': '-/100/-',
    'her page, away and back': '-/100/-', set_voice_style: '-/85/-', 'the voice panel': '-/85/-', 'exported and imported': '-/-/-',
    'updated from a file that says 100': '-/100/-',
  },
  'Drama 3 at 90 without its key, Bailian stands in': {
    now: '90/100/100', 'the card in the chat': '90/85/85', 'the same, to someone beside her': '90/85/85', set_setting: '90/85/85',
    'and taken back': '90/100/100', 'and with her other model on': '90/120/120', 'the slider of her page': '85/100/100',
    'her page, only the description': '90/100/100', 'her page, away and back': '90/100/100', set_voice_style: '90/85/85', 'the voice panel': '90/85/85',
    'exported and imported': '90/-/110', 'updated from a file that says 100': '100/100/100',
  },
  'Drama 3 at 90 without its key, the system voice stands in': {
    now: '90/100/100', 'the card in the chat': 'x', 'the same, to someone beside her': 'x', set_setting: 'x', 'and taken back': 'x',
    'and with her other model on': '90/120/100', 'the slider of her page': '85/100/100', 'her page, only the description': '90/100/100',
    'her page, away and back': '90/100/100', set_voice_style: '85/100/100', 'the voice panel': '85/85/100', 'exported and imported': '90/-/100',
    'updated from a file that says 100': '100/100/100',
  },
};

test('every way her pace is changed or carried, for every voice that can be reading her', async () => {
  const seen: typeof TABLE = {};
  for (const [name, row] of Object.entries(ROWS)) { seen[name] = {}; for (const [column, run] of Object.entries(COLUMNS)) seen[name]![column] = await run(row).catch(error => `!${String(error).slice(0, 60)}`); }
  assert.deepEqual(seen, TABLE);
});
