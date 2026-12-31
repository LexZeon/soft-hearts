// A card is there only where its tap changes something she shows or sounds like (electron/brain/she-hears/in-force.ts). 「说慢一点」 changed the system
// voice's pace while she spoke in her instrument voice: the setting moved, her voice did not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { ChatSettingCardView } from '../shared/brain/chat-settings';
import type { AppSettings } from '../shared/foundation/settings';
import { defaultDeformSettings, NO_SOFT_REPORT, type DeformSettings, type SoftReport } from '../shared/stage';
import { DEFAULT_MUSIC_SETTINGS } from '../shared/senses';
import { AGENT_SETTINGS } from '../shared/safety';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { offerSetting } from '../electron/brain/she-hears/offer';
import { CallOffers } from '../electron/voice/call-offers';

interface World { settings?: (settings: AppSettings) => void; soft?: (soft: DeformSettings) => void; stage?: { out: boolean; soft: SoftReport | null } | null; sound?: boolean; voice?: object; hears?: boolean; applier?: (id: string) => boolean; /** A tool that never asks again in its write. */ deaf?: boolean }
const looked = (reason: 'no-loose-hair' | null): SoftReport => ({ ...NO_SOFT_REPORT, model: true, looked: true, supported: true, status: [{ tool: 'sway', usable: !reason, reason, ms: 0 }] });

const SILENT_LINE = '【设置的事实】朗读现在关着，你说话没有声音，这个人只看得到字。';
function world(more: World = {}) {
  const settings = structuredClone(DEFAULT_SETTINGS), soft = defaultDeformSettings(), cards: ChatSettingCardView[] = [], applied: string[] = [];
  more.settings?.(settings); more.soft?.(soft);
  let answer: object = { id: null };
  const physics = { hair: { enabled: true }, chest: { enabled: false }, quality: 'full', deform: soft };
  const proposals = new ChatSettingProposals({ settings: () => settings, send: (_owner, card) => { cards.push(card); },
    cards: () => ({ activeId: 'her', cards: [{ id: 'her', name: '小测', ...(more.voice ? { voice: more.voice } : {}) }] }) as never,
    ...(more.stage === null ? {} : { stage: () => more.stage ?? { out: false, soft: null } }),
    hears: { on: () => more.hears !== false, ask: async () => JSON.stringify(answer) } });
  proposals.connect(async (id, value, _to, still) => {
    if (!more.deaf) still?.(); // as the host: asked once more in the write's own turn
    applied.push(`${id}=${value}`);
    if (more.applier?.(id) === false) return { ok: false, error: { code: 'failed', message: '操作失败。' } };
    if (id === 'read_aloud') settings.voice.enabled = value as boolean;
    if (id === 'soft_layer') soft.enabled = value as boolean;
    if (id === 'soft_sway') soft.tools.sway.enabled = value as boolean;
    return { ok: true, result: { previous: null, value } } as never;
  }, { extras: () => ({ host: { uiLanguage: 'system', music: DEFAULT_MUSIC_SETTINGS, physics } }) as never,
    senses: { read: () => ({ perception: { camera: false, cameraImages: false, cameraPose: false, screen: false, faceCheck: false, systemAudio: { music: !!more.sound, movie: false } }, facePhase: 'ready' }) as never, apply: async () => ({ ok: true, result: {} }) as never } });
  const begin = (text: string) => proposals.beginTurn(text);
  /** The user says it, she leaves her mark and the small call answers `said`; the card, or null. */
  const say = async (text: string, picked: object, block?: object) => {
    answer = { said: text, ...picked };
    const { ticket, fact } = begin(text);
    const shown = await new Promise<boolean>(done => offerSetting(proposals, { ticket, owner: 1, replyId: 'r1', raw: block ? JSON.stringify(block) : null, wanted: true }, done));
    return { card: shown ? cards.at(-1)! : null, fact };
  };
  return { say, begin, applied, settings, soft, proposals, tap: () => proposals.choose(1, { proposalId: cards.at(-1)!.proposalId, choiceId: cards.at(-1)!.choices[0]!.choiceId }) };
}

test('the pace of a voice she is not using is not offered; she has the fact before she answers', async () => {
  const w = world();
  const { card, fact } = await w.say('说慢一点行不行', { id: 'voice_rate', move: 'down' });
  assert.equal(card, null);
  assert.match(fact!, /^【设置的事实】「系统声音语速」只管系统声音，你现在用的是自己的乐器声，改了听不出变化。$/u);
  assert.equal(w.begin('今天好累').fact, undefined, 'she was told in time: it is not brought up again');
});

test('what no word names is found by the small call: no card, and the fact comes with their next line, once', async () => {
  const w = world({ settings: settings => { settings.voice.enabled = false; } });
  const first = await w.say('你讲话像机关枪', { id: 'voice_rate', move: 'down' });
  assert.deepEqual([first.card, first.fact], [null, SILENT_LINE]);
  assert.match(w.begin('怎么没变呀').fact!, /^【设置的事实】这个人上一句想改的没有递卡，什么都没变：[^。]+。朗读现在关着，你说话没有声音，这个人只看得到字。$/u);
  assert.equal(w.begin('好吧').fact, SILENT_LINE, 'the miss is told once; that she has no voice holds');
});

test('the miss of one conversation is not told in another, and an empty line keeps it for the next', async () => {
  const w = world({ settings: settings => { settings.voice.enabled = false; } });
  await w.say('你讲话像机关枪', { id: 'voice_rate', move: 'down' });
  assert.equal(w.begin('').fact, undefined);
  assert.ok(w.begin('怎么没变呀').fact);
  await w.say('你讲话像机关枪', { id: 'voice_rate', move: 'down' });
  w.proposals.invalidate();
  assert.equal(w.begin('怎么没变呀').fact, SILENT_LINE);
});

test('the voice she uses has its card as before', async () => {
  const w = world({ voice: { provider: 'system', voiceId: '' } });
  const { card, fact } = await w.say('说慢一点行不行', { id: 'voice_rate', move: 'down' });
  assert.deepEqual([card?.settingId, fact, card?.detail], ['voice_rate', undefined, undefined]);
});

test('her own block is held to the same: the row is not in her list, and a card for it does not come', async () => {
  const w = world({ hears: false, voice: { provider: 'system', voiceId: '' } });
  const turn = w.begin('乐器声换成旋律');
  assert.doesNotMatch(turn.instruction?.('<a>', '</a>') ?? '', /voice_instrument_style=/u);
  assert.match(turn.fact!, /只管自己的乐器声，你现在用的是系统声音/u);
  assert.equal(w.proposals.offer(turn.ticket, 1, 'r1', JSON.stringify({ id: 'voice_instrument_style', value: 'melody' })), null);
});

test('hair that sways while the soft layer is off: one tap turns on both, the outer one first, and the card says so', async () => {
  const w = world();
  const { card } = await w.say('头发会晃就好了', { id: 'soft_sway', to: true });
  assert.equal(card?.settingId, 'soft_sway');
  assert.match(card!.detail!, /会一起打开「软软的（总开关）」/u);
  assert.equal((await w.tap())?.state, 'applied');
  assert.deepEqual(w.applied, ['soft_layer=true', 'soft_sway=true']);
});

test('how much it sways, both switches off: all three; less of what does not show: no card, a fact', async () => {
  const w = world();
  const more = await w.say('晃大一点', { id: 'soft_sway_amount', move: 'up' });
  assert.match(more.card!.detail!, /会一起打开「软软的（总开关）」和「软软的：头发晃一晃」/u);
  assert.equal((await w.tap())?.state, 'applied');
  assert.deepEqual(w.applied.slice(0, 2), ['soft_layer=true', 'soft_sway=true']);
  assert.match(w.applied[2]!, /^soft_sway_amount=/u);
  const quiet = world(), less = await quiet.say('晃小一点', { id: 'soft_sway_amount', move: 'down' });
  assert.equal(less.card, null);
  assert.match(quiet.begin('嗯').fact!, /管它的开关关着/u);
});

test('a switch is off again before the write has its turn: the card said that it would go on, so it does; one it did not say stops the tap', async () => {
  const w = world({ soft: soft => { soft.enabled = true; } });
  await w.say('头发会晃就好了', { id: 'soft_sway', to: true });
  w.soft.enabled = false;
  assert.deepEqual([(await w.tap())?.state, w.applied], ['open', []]);
  assert.equal((await w.tap())?.state, 'applied');
  const deaf = world({ deaf: true, soft: soft => { soft.enabled = true; } }); await deaf.say('头发会晃就好了', { id: 'soft_sway', to: true });
  deaf.soft.enabled = false;
  assert.deepEqual([(await deaf.tap())?.state, deaf.applied], ['open', []], 'looked at before the first write too');
  const all = world(); await all.say('晃大一点', { id: 'soft_sway_amount', move: 'up' });
  all.soft.enabled = true; // one of the two is on by now: less than was agreed to
  assert.equal((await all.tap())?.state, 'applied');
  assert.equal(all.applied[0], 'soft_sway=true');
});

test('a switch that is on by itself and does not show: the one over it is offered', async () => {
  const w = world({ soft: soft => { soft.tools.sway.enabled = true; } });
  const { card } = await w.say('头发怎么不晃', { id: 'soft_sway', to: true });
  assert.deepEqual([card?.settingId, card?.proposed], ['soft_layer', '打开']);
});

test('a switch beside it that does not go on: nothing else is changed, and the card says that it failed', async () => {
  const w = world({ applier: id => id !== 'soft_layer' });
  await w.say('头发会晃就好了', { id: 'soft_sway', to: true });
  assert.equal((await w.tap())?.state, 'failed');
  assert.deepEqual(w.applied, ['soft_layer=true']);
});

test('louder while reading aloud is off turns the reading on with it; quieter has no card', async () => {
  const off = (settings: AppSettings) => { settings.voice.enabled = false; };
  const w = world({ settings: off }), { card } = await w.say('声音大一点', { id: 'readout_volume', move: 'up' });
  assert.match(card!.detail!, /会一起打开「朗读回复」/u);
  await w.tap();
  assert.equal(w.applied[0], 'read_aloud=true');
  assert.equal((await world({ settings: off }).say('声音小一点', { id: 'readout_volume', move: 'down' })).card, null);
});

test('this model, this place: what cannot show there has no card; what is not known has one', async () => {
  const on = (soft: DeformSettings) => { soft.enabled = true; };
  const hair = world({ soft: on, stage: { out: false, soft: looked('no-loose-hair') } });
  const stiff = await hair.say('头发会晃就好了', { id: 'soft_sway', to: true });
  assert.equal(stiff.card, null);
  assert.match(stiff.fact ?? hair.begin('嗯').fact!, /模型上用不了：这个模型的头发都由物理带着/u);
  for (const stage of [null, { out: false, soft: null }, { out: false, soft: { ...looked('no-loose-hair'), looked: false } }, { out: false, soft: looked(null) }])
    assert.ok((await world({ soft: on, stage }).say('头发会晃就好了', { id: 'soft_sway', to: true })).card, JSON.stringify(stage));
  const press = { id: 'soft_press', to: true };
  assert.equal((await world({ soft: on }).say('亲亲时贴近点', press)).card, null);
  assert.ok((await world({ soft: on, stage: { out: true, soft: null } }).say('亲亲时贴近点', press)).card);
  const stand = { id: 'easy_stand', to: false };
  assert.ok((await world().say('站直', stand)).card);
  assert.equal((await world({ stage: { out: true, soft: null } }).say('站直', stand)).card, null);
});

test('how much she moves with music has a card only while she hears the computer', async () => {
  assert.equal((await world().say('跟着音乐动大点', { id: 'music_strength', move: 'down' })).card, null);
  assert.ok((await world({ sound: true }).say('跟着音乐动大点', { id: 'music_strength', move: 'down' })).card);
});

test('she is hidden, or it changes at the next start: the card comes and says when', async () => {
  const w = world({ settings: settings => { settings.pet.visible = false; } }); // no-pet-ok: the settings' own name
  assert.match((await w.say('别老看我鼠标', { id: 'follow_mouse', to: false })).card!.detail!, /等她出来才看得到/u);
  assert.match((await world().say('界面换成英文', { id: 'ui_language', to: 'en' })).card!.detail!, /下次打开应用时才换/u);
});

test('in a call the fact stands in the note of the turn', () => {
  const w = world();
  const offers = new CallOffers({ takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null as never }, chatSettings: w.proposals });
  assert.match(offers.begin('说慢一点行不行').note, /【设置的事实】/u);
  assert.doesNotMatch(offers.begin('今天好累').note, /【设置的事实】/u);
});

test('the switches a card turns on beside its own never ask for the user\'s consent', () => {
  for (const id of ['read_aloud', ...AGENT_SETTINGS.filter(spec => /^soft_[a-z]+$/u.test(spec.id)).map(spec => spec.id)]) {
    const spec = AGENT_SETTINGS.find(item => item.id === id)!;
    assert.deepEqual([spec.tier, spec.consent], ['reversible', undefined], id);
  }
});

test('reading aloud is off: she knows she has no voice, on every line while it is so', async () => {
  const w = world({ settings: settings => { settings.voice.enabled = false; } });
  assert.equal(w.begin('你念给我听吧').fact, SILENT_LINE);
  assert.equal(w.begin('今天好累').fact, SILENT_LINE);
  assert.equal(w.begin('').fact, undefined);
  w.settings.voice.enabled = true;
  assert.equal(w.begin('你念给我听吧').fact, undefined, 'reading on: nothing new');
  assert.equal(world({ hears: false, settings: settings => { settings.voice.enabled = false; } }).begin('今天好累').fact, undefined);
  const named = world({ settings: settings => { settings.voice.enabled = false; } }).begin('朗读音量大一点').fact!;
  assert.equal(named.split('朗读现在关着').length, 2, 'said once, not twice');
});
