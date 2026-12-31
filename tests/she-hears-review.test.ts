// Review of I-316 (Codex, 2026-12-27, docs/claude/2026-12-27-she-hears-settings.md "独立审查"): ten faults of the first version, one test each. Written
// red against it. Fakes only: no model, no Electron, throw-away folders.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { EARLY_FEATURES, setEarlyOn } from '../shared/foundation/early-features';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { AGENT_SETTINGS, type AgentSettingSpec, type AgentSettingValue } from '../shared/safety';
import { ChatSettingProposals, type HearsPort } from '../electron/brain/chat-settings';
import { CompanionService } from '../electron/brain/companion';
import { settlePick } from '../electron/brain/she-hears/pick';
import { WANT_MARK } from '../electron/brain/she-hears/words';
import { settingViews } from '../electron/safety';
import { DEVELOPMENT_PROFILE_FOLDER } from '../electron/profile';
import { EarlyFeaturesLedger, earlyAccess } from '../electron/wiring/early-features-store-wiring';
import { EARLY_GROUPS, EarlyFeaturesPanel } from '../src/settings/early-features-panel';
import { chatWorld } from './helpers/chat-world';
import { steadyClock } from './helpers/steady-clock';
import { until } from './helpers/until';

steadyClock();
setUiLanguage('zh-CN');
afterEach(() => setEarlyOn([]));
const OWNER = 7;
const guess = (...items: Record<string, unknown>[]) => items.length === 1 ? JSON.stringify(items[0]) : JSON.stringify(items);

/** The real proposals over fake settings; `answer` may be held back until the test lets it go. */
function world(answer: string | (() => Promise<string>), over: Partial<HearsPort> = {}) {
  const asked: string[] = [], cards: string[] = [], outcomes: string[] = [];
  const settings = structuredClone(DEFAULT_SETTINGS);
  const people = { activeId: 'a', cards: [{ id: 'a', name: '甲', slowWarmUp: false }, { id: 'b', name: '乙' }] };
  const hears: HearsPort = { on: () => true, note: outcome => { outcomes.push(outcome); }, ask: async prompt => { asked.push(prompt); return typeof answer === 'string' ? answer : answer(); }, ...over };
  const proposals = new ChatSettingProposals({ hears, settings: () => settings, cards: () => people as never, send: (_owner, card) => { cards.push(`${card.settingId}:${card.state}:${card.proposed}`); } });
  proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => ({ voiceInput: false, voiceCall: false }) as never });
  return { proposals, asked, cards, outcomes, settings };
}
function later() { let release!: (text: string) => void; const wait = new Promise<string>(resolve => { release = resolve; }); return { wait: () => wait, release }; }
const listed = (AGENT_SETTINGS as readonly AgentSettingSpec[]).filter(item => (item.tier as string) !== 'read' && item.chat !== false);
const settle = (id: string, more: Record<string, unknown>, now: AgentSettingValue | null) => settlePick(guess({ said: '改一下', id, ...more }), { said: '改一下' }, listed, () => now, () => true);

test('1: open in the edition the user lives with (the user said yes on 2026-12-28), off once they switch it off; not in what is shipped', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hears-early-')), directory = path.join(root, DEVELOPMENT_PROFILE_FOLDER);
  await mkdir(directory);
  try {
    const ledger = new EarlyFeaturesLedger(directory, earlyAccess({ channel: 'development', profileDirectory: directory, edition: 'claude', publicSnapshot: false }));
    assert.equal(ledger.active('hears-settings'), true);
    await ledger.setOff('hears-settings', true);
    assert.equal(new EarlyFeaturesLedger(directory, 'open-edition').active('hears-settings'), false, 'off stays off');
    for (const shipped of [{ channel: 'stable', edition: 'claude' }, { channel: 'development', edition: 'open' }]) assert.equal(new EarlyFeaturesLedger(directory, earlyAccess({ ...shipped, profileDirectory: directory, publicSnapshot: false } as never)).active('hears-settings'), false, JSON.stringify(shipped));
  } finally { await rm(root, { recursive: true, force: true }); }
});

/** The real chat turn (the wiring's own lines) with the real proposals; every reply of hers carries her mark. */
function turns(answer: () => Promise<string>, env: Record<string, unknown> = {}) {
  const w = world(answer), chat = chatWorld({ env: { chatSettings: w.proposals, ...env } });
  const companion = chat.env.companion as Record<string, unknown>, begin = companion.begin as (...args: unknown[]) => Promise<object>;
  companion.begin = async (...args: unknown[]) => ({ ...await begin(...args), wantsSetting: () => true });
  const stage = { has: true };
  companion.speechScopeOf = () => { if (!stage.has) throw new Error('not on stage'); return 'scope-b'; };
  const say = (id: string, text: string, to?: string) => { (chat.chat as (sender: number, value: unknown, held?: () => string | null) => void)(1, { id, messages: [{ role: 'user', content: text }], sentAt: 0 }, to ? () => to : undefined); };
  return { ...w, chat, stage, say };
}
const TWO = { characterCards: { getActive: () => ({ id: 'c1' }), getCard: (id: string) => ({ id, name: id, description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' }), publicState: () => ({ activeId: 'c1', cards: [] }) } };

test('2: said to someone else on stage, a setting that lives on a character card is not offered (it would change the desktop companion\'s)', async () => {
  const slow = async () => guess({ said: '慢慢熟悉', id: 'slow_warm_up', to: true });
  const other = turns(slow, TWO);
  other.say('t1', '我们俩慢慢熟悉就好', 'c2');
  await until(() => other.asked.length === 1 && other.outcomes.length === 1);
  assert.deepEqual(other.cards, []);
  assert.ok(!other.chat.events.some(event => event.type === 'error'));
  const own = turns(slow, TWO);
  own.say('t1', '我们俩慢慢熟悉就好');
  await until(() => own.cards.length === 1);
  assert.match(own.cards[0], /^slow_warm_up:open/u, 'said to the desktop companion herself: as before');
  // An app-wide setting stays hers to offer whoever is spoken to.
  const wide = turns(async () => guess({ said: '太大声', id: 'readout_volume', to: 20 }), TWO);
  wide.say('t1', '你念得太大声了', 'c2');
  await until(() => wide.cards.length === 1);
  // The format of old (the switch off, or a sense's turn) brings no such card either.
  const raw = world('');
  const turn = raw.proposals.beginTurn('我们俩慢慢熟悉就好', 'b');
  assert.equal(raw.proposals.offer(turn.ticket, OWNER, 'r1', guess({ id: 'slow_warm_up', value: true })), null);
});

test('2: what was said to one of them explains nothing said to the other', async () => {
  const w = world('{"id":null}');
  w.proposals.beginTurn('帧率低一点');
  await w.proposals.hear(w.proposals.beginTurn('再低一点', 'b').ticket, OWNER, 'r1');
  assert.ok(!w.asked[0].includes('帧率低一点'));
  await w.proposals.hear(w.proposals.beginTurn('还是太高', 'b').ticket, OWNER, 'r2');
  assert.ok(w.asked[1].includes('再低一点'), 'said to the same one: as before');
});

test('2: every setting read from the active card is on the list of card settings', async () => {
  const { CARD_SETTING_IDS } = await import('../shared/safety');
  const views = (on: boolean) => settingViews(DEFAULT_SETTINGS, { activeId: 'a', cards: [{ id: 'a', name: '甲', slowWarmUp: on, realerEmotions: on }] } as never, {} as never);
  const off = views(false), moved = views(true).filter((view, at) => view.value !== off[at].value).map(view => view.id);
  assert.deepEqual(moved.sort(), ['realer_emotions', 'slow_warm_up']);
  assert.deepEqual(moved.filter(id => !CARD_SETTING_IDS.has(id)), []);
  assert.ok(CARD_SETTING_IDS.has('her_day'), 'kept per character by the host');
});

test('3: the user\'s next message reaches the host: the card of the one before does not appear any more, though the new turn is still waiting', async () => {
  const first = later();
  let look!: () => void, looks = 0;
  const w = turns(first.wait, { faceTurnFor: async () => { if (++looks > 1) await new Promise<void>(resolve => { look = resolve; }); return { visitor: false, line: '', own: (read: () => unknown) => read() }; } });
  w.say('t1', '帧率低一点');
  await until(() => w.asked.length === 1 && w.chat.settled('t1'));
  w.say('t2', '算了，看看我的衣服');
  await until(() => !!look);
  first.release(guess({ said: '帧率低一点', id: 'fps', to: 30 }));
  await until(() => w.outcomes.length === 1);
  assert.deepEqual(w.cards, []);
  look();
  await until(() => w.chat.settled('t2'));
});

test('4: she left the stage while the user\'s words were being read: no card of hers appears', async () => {
  const held = later(), w = turns(held.wait, TWO);
  w.say('t1', '你念得太大声了', 'c2');
  await until(() => w.asked.length === 1);
  w.stage.has = false;
  held.release(guess({ said: '太大声', id: 'readout_volume', to: 20 }));
  await until(() => w.outcomes.length === 1);
  assert.deepEqual(w.cards, []);
  // What the wiring asks is the companion's own: someone who left has no speech scope any more.
  const directory = await mkdtemp(path.join(os.tmpdir(), 'hears-stage-')), service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', { kind: 'claude', baseUrl: 'https://owner.example/v1', model: 'a' } as ProviderConfig, 'Gene');
    service.stage(['one']); assert.ok(service.speechScopeOf('one'));
    service.stage([]); assert.throws(() => service.speechScopeOf('one'));
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('5: "shorter" and "longer" move only between values that lie on one line, over the whole catalog', async () => {
  assert.deepEqual([settle('voice_call_hang_up', { move: 'down' }, 2).outcome, settle('voice_call_hang_up', { move: 'up' }, 2).options, settle('voice_call_hang_up', { move: 'down' }, 0).outcome],
    ['unchanged', [5], 'unchanged'], '"sooner" never becomes "never"');
  // Everything a direction can reach, for every choice setting; anything added to the catalog shows up here and has to be thought about.
  const reach: Record<string, string> = {};
  for (const spec of AGENT_SETTINGS as readonly AgentSettingSpec[]) if (spec.kind === 'enum' && spec.id !== 'early_feature') {
    const steps = spec.choices.flatMap(choice => { const next = settlePick(guess({ said: '改一下', id: spec.id, move: 'up' }), { said: '改一下' }, [spec], () => choice.value, () => true).options?.[0]; return next === undefined ? [] : [`${choice.value}<${next}`]; });
    const back = spec.choices.flatMap(choice => { const next = settlePick(guess({ said: '改一下', id: spec.id, move: 'down' }), { said: '改一下' }, [spec], () => choice.value, () => true).options?.[0]; return next === undefined ? [] : [`${next}<${choice.value}`]; });
    assert.deepEqual(back.sort(), [...steps].sort(), `${spec.id}: down is up, backwards`);
    reach[spec.id] = steps.join(' ');
  }
  assert.deepEqual(reach, {
    fps: '24<30 30<60', voice_call_hang_up: '2<5 5<15 15<30', proactive_talk: 'less<normal normal<more', physics_quality: 'low<standard standard<high',
    head_rhythm: 'off<low low<mid mid<high', soft_feel: 'real<soft soft<toon', her_own_time_quota: 'off<small small<medium medium<large',
    voice_provider: '', local_asr: '', ui_language: '', voice_first_chunk: '', voice_instrument_style: '', chat_model: '', pose_sensing: '', crisis_region: '', appearance: '', unbound_default_place: '',
  });
});

test('5: the numbers whose 0 means "no limit" take no direction either', () => {
  for (const spec of AGENT_SETTINGS as readonly AgentSettingSpec[]) if (spec.kind === 'number' && /0 表示不设/u.test(spec.description))
    assert.deepEqual(settlePick(guess({ said: '改一下', id: spec.id, move: 'down' }), { said: '改一下' }, [spec], () => 100, () => true).options, undefined, spec.id);
});

test('6: changed by hand while the words were being read: the direction counts from the value there is now', async () => {
  const held = later(), w = world(held.wait);
  w.settings.pet.fps = 60; // no-pet-ok: the settings' own field name
  const pending = w.proposals.hear(w.proposals.beginTurn('帧率调低一点').ticket, OWNER, 'r1');
  w.settings.pet.fps = 24; // no-pet-ok: the settings' own field name
  held.release(guess({ said: '帧率调低一点', id: 'fps', move: 'down' }));
  assert.equal(await pending, null);
  assert.deepEqual([w.cards, w.outcomes], [[], ['unchanged']]);
});

test('7: two settings in one answer, in any shape: neither is offered', async () => {
  const a = { said: '帧率低点', id: 'fps', to: 30 }, b = { said: '语速也慢点', id: 'voice_rate', to: 70 };
  for (const raw of [guess(a, b), guess(b, a), `${guess(a)}\n${guess(b)}`, JSON.stringify({ items: [a, b] }), '{"said":"帧率低点","id":"fps","to":30,"id":"voice_rate"}', '{"said":"帧率低点","id":"voice_rate","to":70,"to":30}']) {
    const w = world(raw);
    assert.equal(await w.proposals.hear(w.proposals.beginTurn('帧率低点，语速也慢点').ticket, OWNER, 'r1'), null, raw);
    assert.deepEqual(w.cards, [], raw);
  }
  const one = world('```json\n' + guess(a) + '\n```');
  assert.equal((await one.proposals.hear(one.proposals.beginTurn('帧率低点').ticket, OWNER, 'r1'))?.settingId, 'fps', 'one item in a code fence is one item');
});

test('8: ordinary talk without her mark costs what it costs with the switch off, also when it has a setting\'s word in it', async () => {
  const count = async (on: boolean, text: string, mark = false) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hears-count-')), service = new CompanionService(directory, () => {});
    try {
      await service.load(); await service.context('gene', { kind: 'claude', baseUrl: 'https://owner.example/v1', model: 'a' } as ProviderConfig, 'Gene');
      let calls = 0;
      service.setSpeakOnly({ ask: async () => { calls++; return JSON.stringify({ context: 'support', delta: { O: 4 }, reason: '聊天', confidence: 0.9, gesture: 'none' }); } });
      const w = world('{"id":null}', { on: () => on }), setting = w.proposals.beginTurn(text);
      const turn = await service.begin('t1', text, 'Gene', () => {}, { settingProposal: setting });
      const open = turn.persona.match(/<sh-state-[a-f0-9]+>/u)?.[0];
      turn.push('delta', '是啊，好听。\n' + (mark ? WANT_MARK + '\n' : '') + (open ? `${open}{"context":"positive","delta":{"D":2},"reason":"聊天","confidence":0.9,"gesture":"none"}${open.replace('<', '</')}` : ''));
      await turn.finish('complete');
      await turn.speakOnlyJudged?.();
      if (turn.wantsSetting?.()) await w.proposals.hear(setting.ticket, OWNER, 't1');
      assert.ok(!turn.persona.includes('sh-setting-') || !on, 'no setting format while she hears by herself');
      return calls + w.asked.length;
    } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
  };
  for (const text of ['那天演出的声音真棒', '今天好累', '字幕组的翻译真快']) assert.equal(await count(true, text), await count(false, text), text);
  assert.equal(await count(true, '那天演出的声音真棒', true), await count(false, '那天演出的声音真棒') + 1, 'with her mark: the one small call');
});

test('9: one character may be the whole wish; nothing to read asks nothing; a day has its limit, and past it nothing is said', async () => {
  const one = world(guess({ said: '吵', id: 'readout_volume', move: 'down' }));
  assert.equal((await one.proposals.hear(one.proposals.beginTurn('吵！').ticket, OWNER, 'r1'))?.settingId, 'readout_volume');
  const part = world(guess({ said: '吵', id: 'readout_volume', move: 'down' }));
  assert.equal(await part.proposals.hear(part.proposals.beginTurn('楼下好吵啊').ticket, OWNER, 'r1'), null, 'one character out of a sentence says nothing');
  const quoted = world(guess({ said: '吵', id: 'readout_volume', move: 'down' }));
  assert.equal(await quoted.proposals.hear(quoted.proposals.beginTurn('「吵」').ticket, OWNER, 'r1'), null, 'only quoted');
  const blank = world(guess({ said: '……', id: 'readout_volume', move: 'down' }));
  assert.equal(await blank.proposals.hear(blank.proposals.beginTurn('……？！').ticket, OWNER, 'r1'), null);
  assert.equal(blank.asked.length, 0);

  const { SHE_HEARS_KNOBS } = await import('../shared/behaviors/she-hears/knobs');
  assert.equal(SHE_HEARS_KNOBS.callsPerDay, 60);
  let day = '2026-12-27';
  const busy = world('{"id":null}', { localDate: () => day } as Partial<HearsPort>);
  const hear = () => busy.proposals.hear(busy.proposals.beginTurn('你念得太大声了').ticket, OWNER, 'r1');
  for (let n = 0; n < 63; n++) await hear();
  assert.equal(busy.asked.length, 60);
  assert.deepEqual(busy.cards, [], 'nothing is shown about it');
  day = '2026-12-28';
  await hear();
  assert.equal(busy.asked.length, 61, 'a new day');
});

test('10: it stands with the features that use a little more of the user\'s usage, as every such row', () => {
  const [spending] = EARLY_GROUPS.filter(group => group.name === '会多用你一点额度的');
  assert.deepEqual([...spending.ids].sort(), EARLY_FEATURES.filter(item => item.spends).map(item => item.id).sort());
  assert.equal(typeof EarlyFeaturesPanel, 'function');
});
