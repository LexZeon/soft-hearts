// Her pace taken back, and a card whose tap got half way (I-316, 2026-12-29): what the user saved while a write waited for its turn stays, a number goes back to
// the one place it was written to whoever reads her by then, and a card that has already turned a switch on says so. Over the host's own stores and queue
// (tests/helpers/own-voice-pace-world.ts); no key, no request, no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setUiLanguage } from '../shared/foundation/ui-language';
import '../shared/foundation/ui-copy.en';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { expression } from './helpers/chat-world';
import { wiringHandler } from './helpers/wiring-source';
import { bailian, FISH, fish, HER, LOUDER, MODEL, mute, OTHER, quiet, SLOWER, system, world, type World } from './helpers/own-voice-pace-world';

const SECOND = 'C:/m/two.pmx', kept = (modelPath: string, rate: number, characterId = HER) => ({ characterId, modelPath, voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', rate, fishVoiceId: FISH });
const paces = (w: ReturnType<typeof world>) => w.settings().tts!.styleBindings!.map(item => item.rate);
/** The user's own click on 「撤回」: no guard of the channel's (electron/safety/agent-channel/host.ts undo). */
const back = (w: ReturnType<typeof world>) => w.undo.at(-1)!.run(() => {});

test('set_voice_style taken back in its turn: what the user saved ahead of it stays', async () => {
  for (const [voice, saved] of [[fish, { ...fish, rate: 0.7 }], [fish, system], [{ ...bailian, rate: 0.9 }, { ...bailian, rate: 0.7 }]] as const) {
    const w = world({ voice });
    assert.equal((await w.agent.call('set_voice_style', { rate: 0.85 })).ok, true);
    const { land } = w.ahead(() => w.wear(saved)), undone = assert.rejects(back(w), /之后又改过了，没有撤回/u);
    await land(); await undone;
    assert.deepEqual(w.voice(), saved);
  }
  // Kept with the model: the same, and what the user saved for someone else meanwhile is not lost with it.
  const w = world({ tts: { provider: 'bailian', styleBindings: [kept(MODEL, 1)] } });
  await w.agent.call('set_voice_style', { rate: 0.85 });
  const first = w.ahead(() => { w.settings().tts!.styleBindings![0]!.rate = 0.7; }), refused = assert.rejects(back(w), /之后又改过了，没有撤回/u);
  await first.land(); await refused;
  assert.deepEqual(paces(w), [0.7]);
  const v = world({ tts: { provider: 'bailian', styleBindings: [kept(MODEL, 1), kept(SECOND, 1, OTHER)] } });
  await v.agent.call('set_voice_style', { rate: 0.85 });
  const others = v.ahead(() => { v.settings().tts!.styleBindings!.find(item => item.characterId === OTHER)!.rate = 1.4; }), done = back(v);
  await others.land(); await done;
  assert.deepEqual(new Set(paces(v)), new Set([1, 1.4]));
});

test('set_voice_style taken back while a voice that would cost waits ahead: nothing starts to be paid', async () => {
  const w = world({ voice: fish, tts: { fishApiKey: '' } });
  assert.equal((await w.agent.call('set_voice_style', { voiceId: '' })).ok, true);
  const now = w.voice(), { land } = w.ahead(() => { w.settings().tts!.fishApiKey = 'k'; }), undone = assert.rejects(back(w), /朗读就会开始花钱，没有撤回/u);
  await land(); await undone;
  assert.deepEqual([w.voice(), now?.voiceId], [now, '']);
});

test('set_voice_style wrote to both places and her voice was changed between the two ways back: the one goes back, hers stays, and the user is told which', async () => {
  const w = world({ voice: fish, tts: { styleBindings: [kept(MODEL, 1)] } });
  assert.equal((await w.agent.call('set_voice_style', { rate: 0.85, emotion: 'gentle', actingStyle: '轻一点' })).ok, true);
  assert.equal(w.voice()?.rate, 0.85);
  const save = w.bridge.saveSettings; // the user's own save is asked for while the first of the two is on its way, so it goes before the second
  w.bridge.saveSettings = async (...args) => { const saved = save(...args); void w.bridge.saveCharacterVoice(HER, { ...fish, rate: 0.7 }, () => {}); return saved; };
  const told = await back(w) as unknown as { note?: string };
  assert.match(told?.note ?? '', /「她的声音」之后又改过了/u);
  assert.deepEqual([w.voice()?.rate, w.settings().tts!.styleBindings![0]!.fishActingStyle], [0.7, undefined]);
});

test('a pace written while another voice stood in goes back there: her own voice, back by then, keeps its number', async () => {
  const w = world({ voice: { ...fish, rate: 0.85 }, tts: { provider: 'bailian', fishApiKey: '', styleBindings: [kept(MODEL, 1)] } });
  assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 })).ok, true);
  assert.deepEqual([w.voice()?.rate, paces(w)], [0.85, [0.85]]);
  await w.save(settings => { settings.tts!.fishApiKey = 'k'; });
  assert.equal(w.reads(), 0.85, 'Drama 3 reads her again');
  await back(w);
  assert.deepEqual([w.voice(), paces(w), w.reads()], [{ ...fish, rate: 0.85 }, [1], 0.85]);
});

test('a pace is taken back where it was written, also with a model on that is read at another one', async () => {
  const styleBindings = [kept(MODEL, 1), kept(SECOND, 1.2)];
  for (const more of [{ tts: { provider: 'bailian', styleBindings } }, { voice: fish, tts: { provider: 'bailian', fishApiKey: '', styleBindings } }] as World[]) {
    const w = world(more);
    assert.equal((await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 })).ok, true);
    w.settings().model!.path = SECOND;
    assert.equal(w.reads(), 1.2);
    await assert.doesNotReject(back(w));
    assert.deepEqual(paces(w), [1, 1.2]);
  }
  // Changed there since: refused, whatever she is read at on the model she wears.
  const w = world({ tts: { provider: 'bailian', styleBindings } });
  await w.agent.call('set_setting', { id: 'character_voice_rate', value: 85 });
  w.settings().tts!.styleBindings![0]!.rate = 0.7;
  await assert.rejects(back(w), /之后又改过了/u);
  assert.deepEqual(paces(w), [0.7, 1.2]);
});

test('the wiring: a save that leaves her card alone says so to the step her card follows with; any other save does not', async () => {
  const begun: unknown[] = [], controls = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id: 7, isDestroyed: () => false, send: () => {} } };
  const env = { mutate: (run: () => Promise<unknown>) => run(), validateSettingsSave: (value: unknown) => value, savePrepare: [], saveApplied: [], fitSettingsScale: (value: unknown) => value, noteClickThrough: () => {}, appJournal: null, journalCharacterId: () => '',
    store: { current: {}, update: async (change: (now: unknown) => unknown) => change({}) }, publicSettings: () => ({}), activateUserProfile: async () => {}, saveWrites: { begin: (cardStays: unknown) => { begun.push(cardStays); }, settle: async () => {} } };
  const save = expression<(...form: unknown[]) => Promise<unknown>>(wiringHandler('saveSettings'), env);
  const bridge = createHostBridge({ controls: () => controls, operations: new Map<string, IpcHandler>([['saveSettings', (_event, ...form) => save(...form)], ['getSettings', () => ({})]]), admit: (_guard: unknown, run: () => unknown) => run(), broadcast: () => {} } as never);
  await bridge.saveSettings({} as never, () => {}, {} as never, true);
  await bridge.saveSettings({} as never, () => {}, {} as never);
  assert.deepEqual(begun, [true, undefined]);
});

/** 「大声一点」 with reading aloud off and at volume 0: the first step turns reading on, then she has a paid voice before the second. */
const halfWay = async () => {
  const w = world({ voice: system, settings: settings => { quiet(settings); mute(settings); } }), save = w.bridge.saveSettings;
  w.bridge.saveSettings = async (...args) => { const saved = await save(...args); w.wear(fish); return saved; };
  await w.say('大声一点', LOUDER);
  const card = await w.tap();
  assert.deepEqual([card?.state, w.settings().voice.enabled, w.settings().voice.volume], ['open', true, 0]);
  return { w, card: card! };
};

test('the first step is done and the second held back: the card says what is on by now and what is not changed, also when it is cancelled or runs out', async () => {
  const { w, card } = await halfWay();
  assert.equal(card.message, '刚才有东西变了，上面写的已经更新，「朗读音量」还没有改。要改就再点一次。「朗读回复」刚才已经打开了，还开着。');
  const cancelled = await w.tap('cancel');
  assert.deepEqual([cancelled?.state, cancelled?.message, w.settings().voice.enabled], ['cancelled', '已取消，「朗读音量」没有改。「朗读回复」刚才已经打开了，还开着。', true]);
  const next = await halfWay();
  next.w.proposals.beginTurn('算了');
  assert.deepEqual([next.w.shown.at(-1)!.state, next.w.shown.at(-1)!.message], ['expired', '这张卡片已过期，「朗读音量」没有改。「朗读回复」刚才已经打开了，还开着。']);
  const none = await halfWay();
  none.w.settings().voice.volume = 0.9; none.w.wear(system); // they did it by hand meanwhile
  assert.doesNotMatch((await none.w.tap())?.message ?? '', /设置(?:还)?没有改/u);
  const off = await halfWay();
  off.w.settings().voice.enabled = false;
  assert.equal((await off.w.tap('cancel'))?.message, '已取消，设置没有改。', 'they switched it off again: nothing of the tap is left');
});

test('and when the second write fails', async () => {
  const w = world({ voice: system, settings: settings => { quiet(settings); mute(settings); } });
  w.bridge.commitReadoutVolume = async () => { throw new Error('disk'); };
  await w.say('大声一点', LOUDER);
  const card = await w.tap();
  assert.equal(card?.state, 'failed');
  assert.match(card!.message!, /^没有改成：.*「朗读回复」刚才已经打开了，还开着。$/u);
});

test('in English too', async () => {
  setUiLanguage('en');
  try {
    const { w, card } = await halfWay();
    assert.match(card.message!, /^Something changed meanwhile\..*“Read-aloud volume” was not changed yet\. Tap again.*“Read replies aloud” was turned on by your tap and is still on\.$/u);
    assert.match((await w.tap('cancel'))!.message!, /^Cancelled\. “Read-aloud volume” was not changed\. “Read replies aloud” was turned on by your tap and is still on\.$/u);
    assert.doesNotMatch(`${card.message}`, /[\u4e00-\u9fff]/u);
  } finally { setUiLanguage('zh-CN'); }
});

test('a card nothing was held back on says what it said', async () => {
  const w = world({ voice: fish }); await w.say('说慢一点', SLOWER);
  assert.equal((await w.tap('cancel'))?.message, '已取消，设置没有改。');
});
