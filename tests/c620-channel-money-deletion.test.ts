// Review c620 findings 6, 7, 13, 14 and the neighbouring channel paths (docs/claude/2026-12-22-review-agent-channel.md): through the
// internal channel, nothing deletes or spends without the user's words and the dialog, and the card's own written voice text stays in.
// Synthetic data through the real AgentToolRegistry and the fake soft hearts of tests/helpers/app-tools-world.ts; a voice saved through
// the channel moves her card as the real save does (followedVoice), and who speaks is read by the real resolver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followedVoice } from '../shared/voice/character-voice-settle';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { validateTtsConfig } from '../electron/voice/tts';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import * as appTools from '../electron/safety/agent-channel/app-tools';
import { voiceStyleArgs } from '../electron/safety/agent-channel/tools/voice';
import { previewVoice } from '../electron/safety/agent-channel/tools/voice-spend';
import { A, B, WORDS, makeWorld, type Tweak } from './helpers/app-tools-world';

type World = ReturnType<typeof makeWorld>;
type Card = { id: string; voice?: CharacterVoice };
const cardOf = (world: World, id: string) => world.state.cards.cards.find(card => card.id === id) as unknown as Card;

function registryFor(world: World, answer = true) {
  const asked: { title: string; detail: string }[] = [];
  let undo: { label: string; run(guard: () => void): unknown } | undefined;
  const save = world.bridge.saveSettings.bind(world.bridge);
  world.bridge.saveSettings = async (next, guard, seen, cardStays) => { // as the app's save step: a voice chosen for her moves her card along
    const previous = structuredClone(world.state.settings);
    const result = await save(next, guard, seen);
    const card = cardOf(world, world.state.cards.activeId), moved = cardStays ? null : followedVoice(previous, next, card);
    if (moved) card.voice = moved;
    return result;
  };
  const registry = new AgentToolRegistry(appTools.createAppTools(world.bridge, world.options), {
    enabled: () => true, interconnect: () => true,
    confirm: async request => { asked.push({ title: request.title, detail: request.detail }); return answer; },
    called: (_summary, offer) => { undo = offer; }, notice: () => {}, now: () => 0, confirmTimeoutMs: 1000, runTimeoutMs: 1000,
  });
  return { registry, asked, undo: () => undo };
}
/** The fake world's plan names this as the file's voice. */
function planNames(world: World, fileVoice: CharacterVoice | undefined) {
  const plan = world.bridge.planCharacterCardUpdate!.bind(world.bridge);
  world.bridge.planCharacterCardUpdate = async (id, content) => {
    const view = await plan(id, content);
    return { ...view, summary: { ...view.summary, fileVoice } };
  };
}
const speaks = (world: World) => previewVoice(world.state.settings, world.state.cards);
const binding = (world: World, provider: 'system' | 'fish') => {
  world.state.settings.tts!.styleBindings = [{ characterId: A, modelPath: world.state.settings.model!.path, voice: 'x', instruction: '', emotion: 'calm', rate: 1, provider }];
};
const paidDefault = (world: World) => { world.state.settings.tts!.fishVoiceId = 'global_voice'; };
const opNames = (world: World) => world.ops.map(op => (op as { op: string }).op);

// ---- 7: a shorter stay in the recycle bin deletes for good

test('recycle_bin_days: shorter needs the user\'s words and the dialog; without them nothing is set or purged', async () => {
  const world = makeWorld(), run = registryFor(world);
  const bare = await run.registry.call('set_setting', { id: 'recycle_bin_days', value: 1 });
  assert.equal(bare.ok, false, JSON.stringify(bare));
  assert.equal(run.asked.length, 0);
  assert.ok(!opNames(world).includes('memories.setDays'));

  const declined = registryFor(world, false);
  assert.equal((await declined.registry.call('set_setting', { id: 'recycle_bin_days', value: 1, userWords: WORDS })).ok, false);
  assert.equal(declined.asked.length, 1);
  assert.equal(world.state.recycleDays, 7);
});

test('recycle_bin_days: the dialog says how much goes at once; longer is direct; 撤回 never shortens again', async () => {
  const world = makeWorld(), run = registryFor(world);
  world.state.recycle[0]!.deletedAt -= 3 * 86_400_000; // four days in the bin
  assert.ok((await run.registry.call('set_setting', { id: 'recycle_bin_days', value: 3, userWords: WORDS })).ok);
  assert.equal(run.asked.length, 1);
  assert.match(run.asked[0]!.detail, /一项也不会马上删[\s\S]*其中 1 项已经超过 3 天/u, 'what stays, and what the user may delete in the bin');
  assert.equal(world.state.recycleDays, 3);
  assert.ok(run.undo(), 'back to the longer stay deletes nothing');

  const longer = makeWorld(), again = registryFor(longer);
  assert.ok((await again.registry.call('set_setting', { id: 'recycle_bin_days', value: 30 })).ok);
  assert.equal(again.asked.length, 0);
  assert.equal(again.undo(), undefined, 'undoing would shorten the stay without the words');
  assert.ok((await again.registry.call('set_setting', { id: 'recycle_bin_days', value: 14, userWords: WORDS })).ok);
  assert.equal(again.asked.length, 1, '30 -> 14 is shorter');
});

// ---- 14: the card's written voice text

const PRIVATE = { description: '我私下写的描述', reading: [{ from: '阿明', to: '明明' }] };

test('set_character_voice: neither the previous nor the new voice in the answer carries the 声音描述 or the 读法', async () => {
  const world = makeWorld(), run = registryFor(world);
  cardOf(world, B).voice = { provider: 'system', voiceId: '', ...PRIVATE };
  const result = await run.registry.call('set_character_voice', { id: B, provider: 'instrument' });
  assert.ok(result.ok, JSON.stringify(result));
  assert.doesNotMatch(JSON.stringify(result), /我私下写的描述|阿明|明明/u);
  assert.equal(cardOf(world, B).voice!.description, PRIVATE.description, 'the card keeps it');
});

test('set_character_voice default: erasing her written voice text needs the words and the dialog', async () => {
  const world = makeWorld(), run = registryFor(world);
  cardOf(world, B).voice = { provider: 'system', voiceId: '', ...PRIVATE };
  assert.equal((await run.registry.call('set_character_voice', { id: B, provider: 'default' })).ok, false);
  assert.ok(cardOf(world, B).voice, 'still there');
  const result = await run.registry.call('set_character_voice', { id: B, provider: 'default', userWords: WORDS });
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(run.asked.length, 1);
  assert.match(run.asked[0]!.detail, /声音描述和读法一起删掉/u);
  assert.doesNotMatch(JSON.stringify(result), /我私下写的描述|阿明/u);

  const plain = makeWorld(), direct = registryFor(plain);
  cardOf(plain, B).voice = { provider: 'system', voiceId: '' };
  assert.ok((await direct.registry.call('set_character_voice', { id: B, provider: 'default' })).ok, 'nothing written: as before');
  assert.equal(direct.asked.length, 0);
});

// ---- 6: paid voices through set_voice_style

test('set_voice_style follow never changes who speaks (her card does), and says so when the card keeps its own voice', async () => {
  const own: (CharacterVoice | undefined)[] = [undefined, { provider: 'system', voiceId: '' }, { provider: 'instrument', voiceId: '' }, { provider: 'fish', voiceId: 'mine' }];
  for (const voice of own) for (const bound of ['system', 'fish'] as const) for (const tweak of ['paid-fish', undefined] as (Tweak | undefined)[]) {
    const world = makeWorld(tweak), run = registryFor(world);
    paidDefault(world);
    binding(world, bound);
    if (voice) cardOf(world, A).voice = structuredClone(voice); else delete cardOf(world, A).voice;
    const before = speaks(world);
    const result = await run.registry.call('set_voice_style', { provider: 'follow' });
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(speaks(world), before, `${JSON.stringify(voice)} bound ${bound} ${tweak}`);
    assert.equal((result as { result: { stillSpeaksWith?: string } }).result.stillSpeaksWith, voice?.provider);
  }
});

test('set_voice_style: 撤回 never puts her back on a paid voice', async () => {
  const world = makeWorld('paid-fish'), run = registryFor(world);
  binding(world, 'fish');
  cardOf(world, A).voice = { provider: 'fish', voiceId: 'mine' };
  assert.equal(speaks(world), 'fish');
  assert.ok((await run.registry.call('set_voice_style', { provider: 'system' })).ok);
  assert.equal(speaks(world), 'system');
  assert.equal(run.undo(), undefined);

  const free = makeWorld(), again = registryFor(free);
  binding(free, 'system');
  assert.ok((await again.registry.call('set_voice_style', { provider: 'instrument' })).ok);
  assert.ok(again.undo(), 'back to a free voice stays undoable');
});

// ---- 13

test('set_voice_style refuses the model and voice ids the settings refuse, before anything is saved', () => {
  for (const bad of [{ model: '-bad' }, { voice: '_x' }, { voice: '.hidden' }]) {
    assert.throws(() => validateTtsConfig({ ...DEFAULT_TTS_CONFIG, ...bad }), JSON.stringify(bad));
    assert.throws(() => voiceStyleArgs(bad), /只接受/u, JSON.stringify(bad));
  }
  assert.equal(voiceStyleArgs({ voice: 'longxiaochun_v2' }).voice, 'longxiaochun_v2');
});

// ---- the card file tools: a voice in a file can cost money

test('the import dialog, and the update dialog that takes a paid file voice, say what it costs', async () => {
  const imported = registryFor(makeWorld(), false);
  await imported.registry.call('import_character_card', { path: 'C:\\cards\\new.json', userWords: WORDS });
  assert.match(imported.asked[0]!.detail, /百炼或 Drama 3[\s\S]*计费/u);

  for (const provider of ['fish', 'system'] as const) {
    const world = makeWorld();
    const content = JSON.stringify({ name: '阿棠', persona: 'new', voice: true, card: { voice: { provider, voiceId: 'v1' } } });
    world.options.fileBytes = { readBytes: async () => Buffer.from(content, 'utf8') };
    planNames(world, { provider, voiceId: 'v1' }); // the dialog prices the voice the plan names, as the card reader read it
    const run = registryFor(world);
    const result = await run.registry.call('update_character_card', { id: A, path: 'C:\\cards\\voice.json', useFileVoice: true, userWords: WORDS });
    assert.ok(result.ok, JSON.stringify(result));
    const shown = run.asked.map(item => item.detail).join('\n');
    if (provider === 'fish') assert.match(shown, /Drama 3 按字节付费/u);
    else assert.doesNotMatch(shown, /付费/u);
  }
});

test('a plan that takes a file voice without saying which one says the price cannot be told', async () => {
  const world = makeWorld();
  world.options.fileBytes = { readBytes: async () => Buffer.from(JSON.stringify({ name: '阿棠', voice: true }), 'utf8') };
  planNames(world, undefined);
  const run = registryFor(world);
  await run.registry.call('update_character_card', { id: A, path: 'C:\\cards\\voice.json', useFileVoice: true, userWords: WORDS });
  assert.match(run.asked.map(item => item.detail).join('\n'), /说不准[\s\S]*计费/u);
});
