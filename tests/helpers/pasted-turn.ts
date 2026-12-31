// One line through the real chat turn (the wiring's own lines) with the real proposals and the host's own check of the request, for what of a message
// is the user's own (I-316). Fakes for the model, the settings and the switches. Used by tests/pasted-words.test.ts and tests/pasted-boxes.test.ts.
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import { validateChatRequest } from '../../electron/settings/validation';
import { ChatSettingProposals, type ChatSettingTurn } from '../../electron/brain/chat-settings';
import { chatWorld, tick } from './chat-world';
import { until } from './until';

export type Marks = unknown;
const PERCEPTION = { visionSupported: true, screenShareAsk: false, camera: 'off', poseState: 'off', cameraDevice: 'none', faceCheck: 'off', microphone: false, microphoneAvailable: true,
  systemAudio: { enabled: false, state: 'off', transcribe: false, music: false, movie: false, entry: 'ready', asr: 'ready', tagger: 'ready' }, systemAudioRhythmOnly: false, faceVerdict: null, movieReady: true, visionCloud: false };

/** One line through the real chat turn. `hears`: the switch; `block`: what she writes in the format of this turn; `guess`: the small call's answer. */
export async function turn(text: string, pasted: Marks, given: { hears?: boolean; block?: Record<string, unknown>; guess?: Record<string, unknown>; before?: { text: string; marks: Marks } } = {}) {
  const settings = structuredClone(DEFAULT_SETTINGS), cards: string[] = [], asked: string[] = [], outcomes: string[] = [];
  const proposals = new ChatSettingProposals({ settings: () => settings, cards: () => ({ activeId: 'a', cards: [{ id: 'a', name: '甲' }] }) as never,
    send: (_owner, card) => { if (card.state === 'open') cards.push(`${card.settingId}:${card.proposed}`); },
    hears: { on: () => given.hears === true, ask: async prompt => { asked.push(prompt); return JSON.stringify(given.guess ?? { id: null }); }, note: outcome => { outcomes.push(outcome); } } });
  proposals.connect(async () => ({ ok: true, result: {} }) as never, { extras: () => ({ voiceInput: false, voiceCall: false }) as never,
    senses: { read: () => ({ perception: structuredClone(PERCEPTION), facePhase: 'ready' }) as never, apply: async () => ({ ok: true }) as never } });
  const chat = chatWorld({ env: { chatSettings: proposals, validateChatRequest } }), companion = chat.env.companion as Record<string, unknown>, begin = companion.begin as (...args: unknown[]) => Promise<object>;
  companion.begin = async (...args: unknown[]) => ({ ...await begin(...args), wantsSetting: () => given.hears === true, settingProposal: () => given.block ? JSON.stringify(given.block) : null });
  const send = async (id: string, words: string, marks: Marks) => {
    (chat.chat as (sender: number, value: unknown) => void)(1, { id, messages: [{ role: 'user', content: words }], attachments: [], sentAt: Date.now(), ...(marks === undefined ? {} : { pasted: marks }) });
    await until(() => chat.events.some(event => (event as { id?: string }).id === id && ['done', 'error'].includes(event.type as string)));
    for (let n = 0; n < 12; n++) await tick();
  };
  if (given.before) await send('t0', given.before.text, given.before.marks);
  asked.length = cards.length = 0;
  await send('t1', text, pasted);
  assert.ok(!chat.events.some(event => event.type === 'error'), JSON.stringify(chat.events.filter(event => event.type === 'error')));
  const options = chat.env.turnOptions as { settingProposal: ChatSettingTurn };
  return { cards, asked, outcomes, format: options.settingProposal.instruction?.('<a>', '</a>') ?? '', turn: options.settingProposal, chat };
}
