// What a window gives MediaInput and hears back (moved from src/senses/MediaInput.ts on 2026-12-21, its 40 KB limit; that file exports the event again).
import type { VoiceCallKnobs } from '../../shared/voice';
import type { CallTurnStream, CallVadStream, TalkYield, TurnEndBy } from '../voice';

export type Feature = "voiceInput" | "cameraSharing";
export interface MediaInputOptions {
  windowKind: "pet" | "controls"; // no-pet-ok: the existing window kind value
  onTranscript: (text: string) => void;
  /** `explained`: the windows already said why in her words (a recognition failure with a category); no extra error notice. */
  onError: (error: string, feature: Feature, explained?: boolean) => void;
  onStatus?: (text: string) => void;
  onVoiceStatus?: (text: string) => void;
  /** 2026-11-06: the microphone gave only silence, or speech came back as no words; voice input stays on (say it in her words). True: said, so the line below keeps quiet about it (twice the same: docs/claude/2026-12-27-voice-walk.md, 6). */
  onUnheard?: (failure: "no-sound" | "empty") => boolean | void;
  /**
   * Hold T to talk (src/voice/push-to-talk.ts): the microphone's sound counts only while holdToTalk() is in
   * effect; everything else is thrown away. Letting go sends what was said at once (no pause detection). Off: the older
   * continuous listening that sends after a pause.
   */
  pushToTalk?: boolean;
  /** She falls silent while T is held, and goes on when it was not for stopping her (src/voice/talk-yield.ts). */
  talkYield?: TalkYield;
  /** I-091 call mode (src/voice/voice-call/): what the microphone heard, for the short sound before her reply and the turn timing. */
  onCallEvent?: (event: CallInputEvent) => void;
  /** I-099: the call's neural voice activity detection (src/voice/voice-call/vad.ts); without it, or when it cannot answer, loudness decides. */
  callVad?: Pick<CallVadStream, 'ready' | 'start' | 'stop' | 'probe'>;
  /** I-099/I-100: in a call (with the VAD), the turn model that says whether a pause is the end of your turn (src/voice/voice-call/turn-end.ts). */
  callTurn?: Pick<CallTurnStream, 'ready' | 'start' | 'stop' | 'ask'>;
  /** I-189 #2: asked only when talking over her would fire: true (your face is turned from the screen, sure) → not talking over her. */
  overHerHeld?: () => boolean;
  /** I-250: she holds still for the user: her voice is still fading ('fading') or nothing of it is left in the room ('quiet': the ordinary gate hears them, not the raised one). */
  herHold?: () => 'fading' | 'quiet' | null;
  /** I-250: her next sentence beginning (within 0.4 s of the last) does not make the microphone forget the word being said over her. */
  listensOver?: () => boolean;
  /** I-250: how much quiet ends what the user says (`usual`, but a short sound while she holds still ends sooner). */
  holdEndMs?: (voicedMs: number, usual: number) => number;
}
/**
 * I-091: a call's microphone events. 'pause': the user stopped after saying enough (quietMs since the last voiced chunk).
 * 'voiced' (I-099): `at` is when that speech ended (the VAD's last speech window, or the chunk for loudness); `vad`: the VAD said so.
 */
export type CallInputEvent = { type: 'voiced'; at?: number; vad?: boolean } | { type: 'pause'; quietMs: number } | { type: 'endpoint'; by?: TurnEndBy; smartTurnOff?: 'guard' } | { type: 'handed-in' } | { type: 'barge-in' } | { type: 'over-her-end'; clip: boolean };
