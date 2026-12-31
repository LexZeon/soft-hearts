// Her card's own greeting in her voice (docs/claude/2026-12-23-greeting-cloud-voice.md). The window shows the line under an id it made
// (src/brain/greeting-presenter.ts), so the host has to be told: which of her cards said it, and when. Then it starts like any line she
// says on her own (beginInitiativeSpeech: completeReading, her mood now, her card's voice, the conversation it was said in). Without this a
// cloud voice refused the unknown id (a reading nobody started is never read: that stays) and the system voice had no tone for it.
// Money: 百炼 and Drama 3 bill by the character. The greeting goes only to the ones that were agreed to (GREETING_VOICE_KNOBS.paidVoices),
// while this month's Drama 3 limit lasts, at a volume that can be heard, and once in a conversation (docs/claude/2026-12-23-greeting-in-drama-3.md).
// Otherwise the line is left unread, in no other voice, with nothing said about it. The host judges this, here.
// Pure: electron/wiring/greeting-voice-wiring.ts hands in what it asks, and registers it as voiceGreeting.
import { isCloudTtsProvider, type TtsConfig } from '../../shared/voice';
import { spendsNothingUnasked } from './billed-voice';

export interface GreetingVoicePorts {
  /** The companion window's webContents id (null: gone). Only it shows her bubble and reads it. */
  companionWindow(): number | null;
  /** The active card. */
  card(): { id: string; greeting?: string };
  voiceOn(): boolean;
  /** Who would read her card now (characterTtsConfig's provider). */
  provider(): TtsConfig['provider'];
  /** Her greeting may go to this voice, which bills by the character (GREETING_VOICE_KNOBS.paidVoices). */
  paidVoice(voice: TtsConfig['provider']): boolean;
  /** This month's Drama 3 limit is not used up (FishBudget.admit). */
  withinLimit(): boolean;
  /** The reading volume is at zero: nothing is paid for that nobody hears. */
  muted(): boolean;
  /** The conversation she is in now (a new one with every 「新对话」); asked only once `settled` passes. */
  conversation(): string;
  /** A chat reply of hers is being planned or read: its frozen voice is not to be replaced. */
  replying(): boolean;
  /** Throws while a character switch or a new conversation is still settling. */
  settled(): void;
  /** Her voice for a line she says on her own, under this id for this window, beside whatever else was begun; `live` is asked at every sentence. */
  begin(sender: number, replyId: string, live: () => boolean): void;
  sleep?(ms: number): Promise<void>;
}

/** The ids this door takes: the window's greeting ids only, never a reply's or another line's. */
const GREETING_ID = /^greeting-[A-Za-z0-9-]{1,91}$/;
/** 「新对话」 asks while the old conversation is still being sealed: how long the host waits for it, a fallback only. */
export const GREETING_SETTLE = { stepMs: 50, limitMs: 5_000,
  /** A voice that bills: 「新对话」 pressed twice in a row is one greeting. What was sent is paid for even when the next press ends it, so it is sent only once you stayed this long. */
  paidRestMs: 300 } as const;

/** True: her greeting may be read under `replyId` now. False: it stays unread (the window then says nothing). */
export function greetingVoiceHost(ports: GreetingVoicePorts) {
  const sleep = ports.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  /** The conversation each card's greeting was last given a voice in: a window that opened again is not paid for twice, whoever was here in between. */
  const given = new Map<string, string>();
  /** The newest greeting asked for: an older one that still waits gives way to it. */
  let newest = 0;
  const bills = (): boolean => isCloudTtsProvider(ports.provider());
  return async (sender: number, replyId: unknown, cardId: unknown): Promise<boolean> => {
    if (typeof replyId !== 'string' || !GREETING_ID.test(replyId)) return false;
    const free = (): boolean => { const voice = ports.provider(); return spendsNothingUnasked(ports.paidVoice(voice), voice) && !(bills() && ports.muted()); };
    const wanted = (): boolean => {
      if (sender !== ports.companionWindow() || !ports.voiceOn() || ports.replying()) return false;
      if (!free()) return false;
      if (ports.provider() === 'fish' && !ports.withinLimit()) return false; // later sentences of it: the synthesizer's own limit
      const card = ports.card();
      return card.id === cardId && !!card.greeting?.trim();
    };
    if (!wanted()) return false;
    const mine = ++newest;
    for (let waited = 0, rested = false; ;) {
      let settled = true;
      try { ports.settled(); } catch { settled = false; }
      if (settled && (rested || !bills())) break;
      if (!settled && waited >= GREETING_SETTLE.limitMs) return false;
      if (settled) rested = true; else waited += GREETING_SETTLE.stepMs;
      await sleep(settled ? GREETING_SETTLE.paidRestMs : GREETING_SETTLE.stepMs);
      if (mine !== newest || !wanted()) return false; // asked again after each wait: she may have changed, or you may have typed
    }
    const card = ports.card().id, talk = ports.conversation(), again = given.get(card) === talk;
    const owed = (): boolean => !(again && bills()); // asked at every sentence too: a free voice that began it may have changed to one that bills
    if (!owed()) return false;
    ports.begin(sender, replyId, () => ports.voiceOn() && free() && owed());
    given.set(card, talk);
    return true;
  };
}
