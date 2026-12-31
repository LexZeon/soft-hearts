// A call with the real voice host, call host and companion, and a character switch run the way electron/wiring/cards-sync-wiring.ts runs it
// (tests/call-character-switch.test.ts). Recognition and Claude are fakes the test drives; nothing is launched.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../../electron/brain/companion';
import { VoiceChatHost } from '../../electron/voice/voice-chat-host';
import { VoiceCallHost } from '../../electron/voice/voice-call/host';
import { encodeWav } from '../../src/senses/voice-pcm';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import type { VoiceConversationEvent } from '../../shared/voice/voice-conversation';

export const HERS = 'pet' as const; // no-pet-ok: the call host's name for her companion window (VoiceCallOwner)
export const until = async (check: () => boolean, label = 'condition', ms = 60_000) => {
  for (const end = Date.now() + ms; !check(); await new Promise(resolve => setTimeout(resolve, 3))) if (Date.now() > end) assert.fail('timed out: ' + label); // an assertion: what did not happen is a failed claim (mutate.mjs counts it)
};
export interface Asked { scope: string; persona: string; text: string; prompt: string }

export async function callWorld(run: (w: Awaited<ReturnType<typeof make>>) => Promise<void>, options: { voiceBefore?: boolean; hangUpMs?: number | null } = {}): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-call-switch-'));
  const world = await make(directory, options);
  try { await run(world); }
  finally { world.release(); world.host.dispose(); await world.host.drain(); await world.service.flush(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

async function make(directory: string, options: { voiceBefore?: boolean; hangUpMs?: number | null }) {
  const service = new CompanionService(directory, () => {});
  await service.load();
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; settings.provider.model = 'haiku'; settings.voice.enabled = true; settings.persona = 'persona of a';
  await service.context('a', settings.provider, settings.persona);
  const w = { now: 0, her: { voice: false, text: '' }, off: 0, stops: 0, overHer: 0, otherChat: false, mic: options.voiceBefore === true, windowOn: true };
  const media = { get voiceInput() { return w.mic; }, voiceOwner: HERS };
  const events: VoiceConversationEvent[] = [], asked: Asked[] = [], heard: string[] = [], ended: (string | null)[] = [], aborted: string[] = [];
  /** Clips wait here until the test gives their words. */
  const clips: { settle(text: string | Error): void; signal: AbortSignal }[] = [];
  const replies: { finish(): void; emit(text: string): void }[] = [];
  let hold = false;
  const pending = new Map<string, AbortController>();
  const call: VoiceCallHost = new VoiceCallHost({ now: () => w.now, timers: { set: () => 0, clear() {} }, media: () => media, turnOnVoice: () => { w.mic = true; return true; },
    turnOffVoice: () => { w.mic = false; w.off++; host.revoke('voice-off'); }, windowShown: () => w.windowOn, asleep: () => false, ttsConfig: () => null, characterId: () => service.currentScope().characterId,
    mood: () => ({}), keepWarm() {}, broadcast: view => { ended.push(view.ended); }, journal() {}, directory: () => null, synthesize: (async () => {}) as never,
    writtenText: () => 'old words she had written' });
  call.hangUpAfter(() => options.hangUpMs ?? null);
  const host: VoiceChatHost = new VoiceChatHost({
    broadcast: event => { events.push(event); }, memoryChanged() {}, windowVisible: sender => sender === 7 && w.windowOn, media: () => media,
    turnOffVoiceInput: (_owner, ends) => call.because(ends, () => { w.mic = false; w.off++; call.check(); }),
    speechScope: () => service.currentSpeechScope(), settings: () => settings,
    companion: () => service, ambient: () => null,
    reserveChat: (id, controller) => { if (pending.size || w.otherChat) return false; pending.set(id, controller); return true; }, releaseChat: id => { pending.delete(id); },
    userTurn: () => call.turn(), activityChanged() {}, cancelProactive() {}, languageProfile: () => null, chatDirectory: () => directory, tempDirectory: () => directory,
    claude: { stream: async (task: any, signal: AbortSignal, emit: (type: 'delta', text: string) => void) => {
      asked.push({ scope: service.currentScope().characterId, persona: task.session.basePersona, text: task.session.messages.at(-1).content, prompt: task.prompt });
      if (!hold) { emit('delta', '好的。'); return { output: '好的。', superseded: false }; }
      await new Promise<void>((resolve, reject) => { const stop = () => { aborted.push(task.replyId); reject(Error('aborted')); }; signal.addEventListener('abort', stop, { once: true }); replies.push({ finish: resolve, emit: text => emit('delta', text) }); });
      return { output: 'x', superseded: false };
    } } as never,
    transcribe: (_owner, _wav, signal, current) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Error('aborted')), { once: true });
      clips.push({ signal, settle: text => { if (text instanceof Error) reject(text); else if (!current()) reject(Error('not current')); else { heard.push(text); resolve(text); } } });
    }),
    gate: { herVoice: () => w.her.voice, herText: () => w.her.text, continuous: () => true, held() {}, interrupted: (owner, by, overHer, line) => { w.overHer++; call.heardOverHer(owner, by, overHer, line); } },
    stopReading: () => { w.stops++; w.her = { voice: false, text: '' }; }, prepareSpeech() {}, turnNote: () => call.turnNote(null),
    call: { on: owner => call.on && call.controller.owner === owner, moved: () => call.moved() },
  });
  let session = '', seq = 0;
  const bind = () => { const moved = events.filter(event => event.type === 'revoked').at(-1); if (moved?.type === 'revoked' && moved.next) { session = moved.next.captureSessionId; seq = 0; } return session; };
  const wav = () => encodeWav(new Float32Array(16000).fill(0.2));
  const world = {
    ...{ service, host, call, events, asked, clips, heard, ended, replies, settings, pending, aborted }, w,
    holdReplies(on: boolean) { hold = on; }, release() { hold = false; for (const reply of replies) reply.finish(); },
    wav,
    session: () => session,
    async start() { await call.set(HERS, true); session = host.open(7, HERS).captureSessionId; seq = 0; },
    /** One sentence for the capture the window has now: handed in and sealed; its words are given by `clips`. */
    say() { host.pipeline.submit(7, { captureSessionId: session, captureSeq: ++seq, wav: wav() }); host.pipeline.endpoint(7, session); },
    /** The rest of a sentence that began before a switch: the window still hands it to the capture it began in. */
    late: (id: string) => host.handover.submit(7, { captureSessionId: id, captureSeq: 9, wav: wav() }),
    async told(text: string) { const n = clips.length; world.say(); await until(() => clips.length > n, 'recognition'); clips[n].settle(text); },
    /** The switch as cards-sync-wiring runs it; the returned call finishes it (her model loaded) or fails it. */
    switchTo(id: string): (ok?: boolean) => Promise<void> {
      const arrived = host.changing();
      bind();
      return async (ok = true) => {
        if (ok) { settings.persona = 'persona of ' + id; await service.context(id, settings.provider, settings.persona); }
        arrived(ok); bind();
      };
    },
    drafts: () => events.flatMap(event => event.type === 'draft' ? [event.text] : []),
    rows: () => events.flatMap(event => event.type === 'row' ? [event.text] : []),
  };
  return world;
}
