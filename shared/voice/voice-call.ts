/**
 * I-091 像打语音电话一样和她聊天 (steps 1 and 2).
 *
 * A call is a mode on top of voice input: while it is on, the owner window's microphone listens without the T key, she can be
 * interrupted while she reads aloud, the end of what the user said is decided after a shorter silence, and she fills the gap
 * before her reply with a very short sound in her own voice. Starting a call opens the microphone (privacy); ending it is
 * always direct. Nothing here is audio: only states, closed reasons, fixed filler texts and numbers.
 */
import type { TtsConfig } from '../foundation/tts-config';
import type { VoiceRefusal } from '../foundation/runtime-state';

export type VoiceCallOwner = 'pet' | 'controls';
/** How a call was started: the window's own button, her chat card, the user's own Claude (always with the dialog). */
export type VoiceCallVia = 'button' | 'chat' | 'channel' | 'name';
/**
 * Why a call ended. All but 'user' and 'quit' ended by itself and say so on screen (12-21,
 * docs/claude/2026-12-21-call-end-reason.md): the host names the true cause (electron/voice/voice-call/controller.ts `because`).
 */
export const VOICE_CALL_END_REASONS = ['user', 'silence', 'voice-off', 'asleep', 'hidden', 'quit', 'controls-hidden', 'mic', 'capture', 'recognition',
  'recognizer-removed', 'reply', 'character', 'conversation', 'message', 'stopped', 'settings', 'reset', 'suspend', 'page-gone',
  'mic-missing', 'mic-denied', 'mic-busy', 'mic-silent', 'mic-failed', 'mic-changed', 'speaker-asleep'] as const;
export type VoiceCallEndReason = typeof VOICE_CALL_END_REASONS[number];

/**
 * The call's end for a lost microphone (electron/senses/audio-capture-host.ts). true: one that was open went away. The rest never opened, and
 * each says what happened instead of "disconnected". undefined: not the device (a window leaving).
 */
export function micEndReason(how: boolean | 'timeout' | 'speaker-asleep' | 'unopened' | 'missing' | 'denied' | 'busy' | 'changed' | undefined): VoiceCallEndReason | undefined {
  if (!how) return undefined;
  return how === true ? 'mic' : how === 'timeout' ? 'mic-silent' : how === 'unopened' ? 'mic-failed' : how === 'speaker-asleep' ? how : `mic-${how}`;
}

/**
 * The short sounds she may make while her reply is coming (≤ 8 per voice; fixed host texts, never model-written).
 * Only sounds, no words: 'here' (嗯，我在听) was removed;
 * tests/i091-voice-call.test.ts keeps every text to interjection sounds and punctuation.
 */
export const CALL_FILLER_IDS = ['mm', 'mmmm', 'eh', 'en', 'oh', 'wu', 'ahmm'] as const;
export type CallFillerId = typeof CALL_FILLER_IDS[number];
export const CALL_FILLER_TEXT: Readonly<Record<CallFillerId, string>> = Object.freeze({
  mm: '嗯……', mmmm: '嗯嗯', eh: '诶？', en: '嗯？', oh: '哦——', wu: '唔……', ahmm: '啊，嗯',
});
/** The tone a model that takes an instruction (Bailian) is given for every filler. */
export const CALL_FILLER_TONE = '轻声、自然，像打电话时听对方说完、自己正要开口前的一声应答，很短，不要拖长。';
export function isCallFillerId(value: unknown): value is CallFillerId {
  return typeof value === 'string' && (CALL_FILLER_IDS as readonly string[]).includes(value);
}

export type CallVoiceProvider = TtsConfig['provider'];
/** The filler clips for the current voice: system voice needs none (free, local); a paid voice needs them generated once. */
export interface CallFillerStatus {
  provider: CallVoiceProvider;
  paid: boolean;
  /** Every clip of the current voice is cached locally (always true for the system voice). */
  ready: boolean;
  /** How many clips are missing (each one is one paid synthesis call). */
  missing: number;
  /** Identifies the current voice; the window hands it back when it asks for generation after showing the notice. */
  voiceKey: string;
  /** A paid voice: whose clips these are (her folder name, no name in it), so another character's missing ones are asked for too. */
  of?: string;
  /** A paid voice with no clips yet, and as many sets of earlier voices kept as there is room for: none is made until the user clears them. */
  full?: true;
}

export interface VoiceCallView {
  on: boolean;
  owner: VoiceCallOwner | null;
  /** Unix ms when it started (null when off). */
  since: number | null;
  /** The last end's reason, for the window's status line (null before any call or while on). */
  ended: VoiceCallEndReason | null;
  fillers: CallFillerStatus | null;
  /**
   * The ended call's own window is off screen, so it keeps the reason until a view without this (its page cannot be trusted to
   * know: a hidden Electron window's document may still say it is visible). Only on an ended view. With 'page-gone' it was not there
   * at all: its next page finds this in its first view and says it (callEndedBefore).
   */
  away?: VoiceCallOwner;
  /**
   * A call is being connected for this window and is not on yet (its microphone is on its way). The call button already reads
   * 「挂断」 in every window (docs/claude/2026-12-24-hang-up-while-connecting.md). Only on a view that is not on.
   */
  connecting?: VoiceCallOwner;
  /**
   * Unbound v1 step 3: the call goes on while she is out in Unbound (her companion window hidden only because she is out). Her bubble
   * there is what shows her reply; the call's own window keeps its microphone and reads her reply from there (only on while on).
   */
  out?: true;
  /**
   * Unbound v1 step 3: no call, but she is out listening for her name in this window (the user's microphone, the voiceprint in use,
   * local recognition). The window listens as in a call; only words with her name start one (electron/senses/voiceprint/gate.ts).
   */
  wake?: VoiceCallOwner;
  /** I-257: 「停顿时先想」 is on and speech is recognized on this computer: the call's window sends the sentence so far at a short pause. */
  early?: true;
  /**
   * The call is on and its microphone is not heard yet, or not at the moment (being opened, changed for another, asked for again): every window
   * says 「在接通」, not 「在听」. From the call's own window (its `hearing` signal); its own line is the microphone's, a moment earlier.
   */
  micWaiting?: true;
  /** With micWaiting: it waits for the computer's speaker, which is not awake yet (about 20 s on; src/senses/speaker-wait.ts). Every window says so. */
  speakerAsleep?: true;
  /** A reply of hers is being read in the call, as the call's window says (`hearing` signal); the full screen shows 「她在说话」 from it. */
  herTurn?: true;
  /** The user locked the screen (electron/senses/locked-screen.ts): the microphone and the camera are closed until it is unlocked; the call goes on. */
  locked?: true;
  /** Her pace now (shared/behaviors/voice-call/pace.ts CallPace); absent: as in the knobs. */
  pace?: { readonly wait: number; readonly awake: number; readonly breathMs: number };
  /** I-250: 「打电话时更会听」 is on: she holds still when the user speaks over her; `beatMs`: how long she waits before going on after a "嗯" (her mood, shared/behaviors/call-listen/take-up.ts). */
  listen?: { readonly beatMs: number };
}
/** What of a running call can change under it (read at every check of the call; a change is published). */
export type VoiceCallLive = Pick<VoiceCallView, 'early' | 'pace' | 'listen' | 'micWaiting' | 'speakerAsleep' | 'locked' | 'herTurn'>;
export const VOICE_CALL_OFF: Readonly<VoiceCallView> = Object.freeze({ on: false, owner: null, since: null, ended: null, fillers: null });

/**
 * Unbound v1 step 3: may this window read the call's replies although its page is hidden? Only the call's own window, only while
 * the call says she is out (the host still reads a sentence only after her Unbound bubble proved it painted).
 */
export function callReadsOut(view: Pick<VoiceCallView, 'on' | 'owner' | 'out'> | null | undefined, windowKind: VoiceCallOwner): boolean {
  return !!view && view.on === true && view.owner === windowKind && view.out === true;
}

/** What the window needs to keep her voice: one clip per filler (base64 PCM16 mono 24 kHz), or none for the system voice. */
export interface CallFillerClips { voiceKey: string; provider: CallVoiceProvider; clips: Partial<Record<CallFillerId, string>> }
/** The host's pick for this pause: which sound and how long after the user's last voiced moment (null: no sound this time). */
export interface CallFillerPick { id: CallFillerId; delayMs: number; /** The voice it is for (the window's clips must match). */ voiceKey?: string }

/** The two words shown with the call button. */
/** Why the microphone did not open, as the caller reads it (the recogniser's own reason, never a guess). */
export const CALL_NOT_STARTED: Readonly<Record<VoiceRefusal, string>> = Object.freeze({
  'needs-component': '通话没有开始：要先下载本机语音识别，在控制窗口的「声音与感知」→「语音输入」点「下载」就好。',
  preparing: '通话没有开始：本机语音识别还在下载或安装，好了再打。',
  unavailable: '通话没有开始：这台电脑上用不了本机语音识别，可以在「声音与感知」→「语音输入」改用兼容接口地址。',
});
export const VOICE_CALL_TEXT = Object.freeze({
  start: '打电话', stop: '挂断', listening: '通话中 · 在听', connecting: '通话中 · 在接通…', speaker: '通话中 · 喇叭还没醒，再等一下…', locked: '锁屏了，先不听', herTurn: '通话中 · 她在说话', speaking: '通话中', title: '像打电话一样聊天：直接说话就行，不用按任何键。她说话时你开口，她会放轻声音听着，听出完整的一句话才停；一声「嗯」她会接着说。你自己锁屏时先不听，解锁再接着。',
  ended: Object.freeze<Record<VoiceCallEndReason, string>>({
    user: '已挂断。', silence: '很久没说话，已自动挂断。', 'voice-off': '语音输入关了，通话已挂断。', asleep: '她睡着了，通话已挂断。',
    hidden: '桌宠不在屏幕上，通话已挂断。', quit: '已挂断。',
    'controls-hidden': '控制窗口收起来了，通话已挂断。', mic: '麦克风断开了，通话已挂断。', capture: '收音出了问题，通话已挂断。',
    recognition: '语音识别出了问题，通话已挂断。', 'recognizer-removed': '本机语音识别移除了，通话已挂断。', reply: '她这一句回复出了问题，通话已挂断。',
    character: '换角色时没有接上，通话已挂断。',
    'mic-missing': '没有找到麦克风，通话已挂断。接上麦克风后再打一次。', 'mic-denied': '没有拿到麦克风权限，通话已挂断。允许之后再打一次。',
    'mic-busy': '麦克风打不开，可能正被别的程序占用，通话已挂断。', 'mic-silent': '麦克风一直没有回应，通话已挂断。', 'mic-failed': '麦克风没能打开，通话已挂断。', 'speaker-asleep': '电脑的喇叭一直没醒，麦克风也开不了，通话已挂断。过一会儿再打一次。', 'mic-changed': '系统默认的麦克风换了，通话已挂断。要用新的，再打一次。', conversation: '开了新对话，通话已挂断。', message: '你打字发了消息，通话已挂断。',
    stopped: '你点了停止，通话已挂断。', settings: '语音或连接设置改了，通话已挂断。', reset: '恢复了默认设置，通话已挂断。', suspend: '电脑睡眠过，通话已挂断。', 'page-gone': '窗口刚才出了问题，已经重新打开，通话已挂断。',
  }),
});

/**
 * The line to show when a view ends a call this viewer saw on (`wasOn`), or null: no end, the user's own hang-up, or quitting.
 * Source Chinese; the caller translates.
 */
export function callEndLine(wasOn: boolean, next: Pick<VoiceCallView, 'on' | 'ended'>): string | null {
  if (!wasOn || next.on || !next.ended || next.ended === 'user' || next.ended === 'quit') return null;
  return VOICE_CALL_TEXT.ended[next.ended] ?? null;
}

/** The line a page shows for a call that ended with the page before it (its own page died in the call), from its first view; null: nothing to say. */
export function callEndedBefore(first: Pick<VoiceCallView, 'on' | 'ended' | 'away'>, window: VoiceCallOwner): string | null {
  return first.ended === 'page-gone' && first.away === window ? callEndLine(true, first) : null;
}

/**
 * The notice shown before a paid voice generates the filler clips (no silent spending). `missing` clips are each one short synthesis call, made once
 * for this voice and kept on this computer. One fixed template, {0} the voice's name and {1} the number of short calls, so the window can translate it
 * (Codex T-693: the filled-in sentence had no English).
 */
export const CALL_FILLER_PAID_TEMPLATE = '通话里，她会在回答前先用自己的声音轻轻"嗯"一下。这几声要用{0}现在的声音生成一次：约 {1} 次很短的朗读调用（会产生少量费用），之后存在这台电脑上反复用，换声音时才重新生成。通话本身每句回复的朗读也照常计费。';
export const callFillerProviderName = (provider: CallVoiceProvider): string => (provider === 'fish' ? 'Drama 3（Fish Audio）' : '百炼');
export function callFillerPaidNotice(provider: CallVoiceProvider, missing: number): string {
  return CALL_FILLER_PAID_TEMPLATE.replace('{0}', callFillerProviderName(provider)).replace('{1}', String(missing));
}

/**
 * Step 4: the few private lines every call turn gets (never the stable prompt prefix: they ride with the turn's own context).
 * It says what the user is doing and hears — never "a phone call", which made Sonnet and Haiku claim they could not hear
 * (docs/claude/2026-11-12-i091-experiment-1.md).
 * I-300 (handbook/ideas.md): "first sentence very short" is only so her voice starts fast; how long the whole reply is is hers. She is
 * never fully silent in a call (the user cannot see her face): at least a short sound.
 */
export const VOICE_CALL_SPOKEN_STYLE = '\n（此刻用户正在用声音和你说话，你说的每一句用户都会直接听到；你说着的时候，用户也能插话。第一句特别短（几个字，比如先应一声再往下说），好让用户很快听到你开口。整条多长由你自己定。你不会完全不出声，最少也回一声“嗯”。不要列表，不要括号和动作描写，不要 markdown。）';

/** Where a call stands, in the five words both windows and the full screen say (the call button's line, the full screen's strip). */
export type CallSays = 'connecting' | 'speaker' | 'listening' | 'her' | 'locked';
export function callSays(state: { locked?: boolean; herTurn?: boolean; waiting?: boolean; speakerAsleep?: boolean }): CallSays {
  return state.locked ? 'locked' : state.herTurn ? 'her' : state.waiting ? (state.speakerAsleep ? 'speaker' : 'connecting') : 'listening';
}
export const CALL_SAYS_TEXT: Readonly<Record<CallSays, string>> = Object.freeze({ connecting: VOICE_CALL_TEXT.connecting, speaker: VOICE_CALL_TEXT.speaker, listening: VOICE_CALL_TEXT.listening, her: VOICE_CALL_TEXT.herTurn, locked: VOICE_CALL_TEXT.locked });
export const isCallSays = (value: unknown): value is CallSays => typeof value === 'string' && Object.hasOwn(CALL_SAYS_TEXT, value);
/** What the call's published view says now; null: no call is on or being connected. */
export function callSaysOf(view: Pick<VoiceCallView, 'on' | 'connecting' | 'micWaiting' | 'speakerAsleep' | 'locked' | 'herTurn'>): CallSays | null {
  if (view.on) return callSays({ locked: view.locked, herTurn: view.herTurn, waiting: view.micWaiting, speakerAsleep: view.speakerAsleep });
  return view.connecting ? 'connecting' : null;
}
