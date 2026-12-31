// The chat settings card in the English interface (docs/claude/2026-12-27-keys-english.md): every setting of the real catalog and every sense card is
// turned into a card, tapped every way, and nothing the app wrote may be Chinese or be cut short by the window's own limits. A setting added without
// English turns this red. What the model wrote (the reason) is not the app's copy and stays as it is.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { ChatSettingProposals, type ChatSettingApplier } from '../electron/brain/chat-settings';
import { SENSE_CARDS, type SenseFacts } from '../electron/senses/sense-cards';
import { readChatSettingCard } from '../src/brain/ChatSettingCard';
import { AGENT_SETTINGS, type AgentSettingSpec, type AgentSettingValue } from '../shared/safety';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { EARLY_FEATURES } from '../shared/foundation/early-features';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { CHAT_SETTING_CANCEL, type ChatSettingCardView } from '../shared/brain/chat-settings';

setUiLanguage('en');
after(() => setUiLanguage('zh-CN'));

const HAN = /[㐀-鿿　-〿＀-￯]/u;
const wrong: string[] = [];
after(() => { if (process.env.DUMP_HAN) console.log("DUMP" + JSON.stringify([...all])); });
const all = new Set<string>();
function inEnglish(where: string, card: ChatSettingCardView) {
  const words = [card.label, card.current, card.proposed, card.detail, card.message, ...card.choices.map(choice => choice.label)];
  for (const word of words) if (word !== undefined && HAN.test(word)) { wrong.push(`${where}: ${word}`); all.add(word); }
  assert.deepEqual(readChatSettingCard(JSON.parse(JSON.stringify(card))), card, `${where}: the window shows the card whole`);
}

/** What the host knows beyond the settings, in the states that change what a card says. */
const early = (on: boolean, restart: boolean) => ({ rows: EARLY_FEATURES.map(feature => ({ id: feature.id, on, restart })) });
const WORLDS = [
  { host: { early: early(false, false) } },
  { voiceEngine: 'compatible', host: { early: early(true, true), pose: { phase: 'downloading', downloadBytes: 120_000_000 } } },
  { localAsr: { phase: 'downloading', downloadBytes: 260_000_000 }, host: { early: early(true, false), pose: { phase: 'not-installed', downloadBytes: 0 } } },
  { localAsr: { phase: 'unsupported' } }, { localAsr: { phase: 'ready' } },
] as never[];

const valuesOf = (spec: AgentSettingSpec): AgentSettingValue[] => spec.kind === 'number'
  ? [...new Set([spec.min, spec.max, ...spec.presets.map(preset => preset.value)])] : spec.choices.map(choice => choice.value as AgentSettingValue);

const OUTCOMES: Record<string, Awaited<ReturnType<ChatSettingApplier>>> = {
  applied: { ok: true, result: { previous: 1, value: 2 } } as never, unchanged: { ok: true, result: { previous: 1, value: 1 } } as never,
  denied: { ok: false, error: { code: 'denied_by_user', message: '操作失败。' } } as never, failed: { ok: false, error: { code: 'failed', message: '操作失败。' } } as never,
};

test('every setting and value of the catalog makes an English card, with English receipts', async () => {
  let cards = 0;
  const specs = AGENT_SETTINGS.filter(spec => spec.tier !== ('never' as string) && spec.tier !== ('read' as string) && spec.chat !== false);
  assert.ok(specs.length > 30);
  for (const spec of specs) {
    const values = valuesOf(spec);
    for (const [index, value] of values.entries()) for (const [world, extras] of WORLDS.entries()) {
      let outcome = OUTCOMES.applied!;
      const host = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: () => {} });
      host.connect(async () => outcome, { extras: () => extras });
      const others = [1, 2, 3].map(step => values[(index + step) % values.length]!);
      const offer = () => host.offer(host.beginTurn('设置').ticket, 1, 'reply', JSON.stringify({ id: spec.id, value, choices: [value, ...others] }));
      const first = offer();
      if (!first) continue; // the proposal changes nothing
      cards++;
      const where = `${spec.id}=${String(value)} (world ${world})`;
      inEnglish(where, first);
      for (const [name, result] of Object.entries(OUTCOMES)) for (const choice of name === 'applied' ? first.choices : first.choices.slice(0, 1)) {
        outcome = result;
        const card = offer()!;
        inEnglish(`${where} ${name}`, (await host.choose(1, { proposalId: card.proposalId, choiceId: choice.choiceId }))!);
      }
      inEnglish(`${where} cancelled`, (await host.choose(1, { proposalId: offer()!.proposalId, choiceId: CHAT_SETTING_CANCEL }))!);
      const stale: ChatSettingCardView[] = [];
      const watched = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: (_owner, card) => stale.push(card) });
      watched.connect(async () => outcome, { extras: () => extras });
      watched.offer(watched.beginTurn('设置').ticket, 1, 'reply', JSON.stringify({ id: spec.id, value, choices: [value, ...others] }));
      watched.invalidate();
      inEnglish(`${where} expired`, stale.at(-1)!);
    }
  }
  assert.ok(cards > 300, String(cards));
  assert.deepEqual([...new Set(wrong)], []);
});

test('every sense card, in every state of the switches, is English', async () => {
  wrong.length = 0;
  const asks: Record<string, string[]> = {
    sense_camera: ['帮我开一下摄像头', '把摄像头关掉'], sense_screen: ['打开屏幕共享', '别看我的屏幕'],
    sense_system_audio: ['陪我听歌，打开电脑声音', '关掉电脑声音'], sense_face_check: ['打开认脸', '关掉认脸'],
  };
  const off = { camera: false, cameraImages: false, cameraPose: false, screen: false, systemAudio: { music: false, movie: false } };
  const states = [off, { ...off, camera: true, cameraImages: true }, { ...off, camera: true, cameraPose: true }, { ...off, camera: true, cameraImages: true, cameraPose: true },
    { ...off, camera: true, screen: true, systemAudio: { music: true, movie: true } }, { ...off, systemAudio: { music: true, movie: false } }, { ...off, systemAudio: { music: false, movie: true } }];
  let cards = 0;
  for (const spec of SENSE_CARDS) for (const ask of asks[spec.id]!) for (const perception of states) for (const extra of [{}, { systemAudioRhythmOnly: true }, { faceCheck: true }])
    for (const choice of spec.choices) for (const ends of [{ before: false, after: true }, { before: true, after: true }, { before: false, after: false }, null]) {
      const facts = { perception: { ...perception }, facePhase: 'ready', ...extra } as unknown as SenseFacts;
      const host = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: () => {} });
      host.connect(async () => OUTCOMES.failed!, { senses: { read: () => facts, apply: async () => (ends ? { ok: true, result: ends } : OUTCOMES.failed) as never } });
      const card = host.offer(host.beginTurn(ask).ticket, 1, 'reply', JSON.stringify({ id: spec.id, value: choice.value }));
      if (!card) continue;
      cards++;
      inEnglish(`${spec.id}=${choice.value}`, card);
      inEnglish(`${spec.id}=${choice.value} tapped`, (await host.choose(1, { proposalId: card.proposalId, choiceId: card.choices[0]!.choiceId }))!);
    }
  assert.ok(cards > 100, String(cards));
  assert.deepEqual([...new Set(wrong)], []);
});
