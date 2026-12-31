/**
 * The window a voice utterance starts from and the task its legs send to her Claude process (moved out of voice-chat-host.ts on 2026-12-22,
 * its 40 KB limit; the parts are the ones it had). I-257: `sendEarly` sends the same task for a call's words at the user's first pause.
 * It has to end up byte for byte what the real leg writes, or the session drops it (electron/brain/claude-session-early.ts), so both use these.
 */
import { turnTone, userToneLine } from '../../shared/senses/user-tone';
import type { UserTone } from '../../shared/senses';
import type { LanguageProfile } from '../../shared/cards';
import type { ChatMessage } from '../../shared/foundation/chat';
import { callUnsaidNote } from '../../shared/voice/call-unsaid-note';
import { buildCodexChatPrompt, type RelaxedChat } from '../brain';
import { memoryProviderScope } from '../foundation/memory-provider-scope';
import { validateChatRequest } from '../settings';
import type { CallOfferTurn } from './call-offers';
import { CallBeats } from './voice-call/beats';
import type { VoiceAppCapture, VoiceChatHostPorts } from './voice-chat-host-ports';
import type { PreparedVoiceLeg } from './voice-leg-prepare';

type CompanionClaudeTask = Parameters<VoiceChatHostPorts['claude']['stream']>[0];

export type ChatWindow = { scope: string; providerScope: string; messages: ChatMessage[] };

/** 2026-12-01: what her window writes in front of `text` as this utterance's user message (VoiceChatHostPorts.longChatCurrent); '' when nothing or unknown. */
export function windowLead(ports: Pick<VoiceChatHostPorts, 'longChatCurrent'>, groupId: string, text: string, speaker?: 'visitor'): string {
  let written: string | null | undefined = null;
  try { written = ports.longChatCurrent?.(groupId, text, speaker); } catch { written = null; }
  return typeof written === 'string' && text && written.endsWith(text) ? written.slice(0, -text.length) : '';
}

/** The chat window an utterance starts from: her archive's (`long`), else the last completed one of this very chat. */
export function startWindow(ports: Pick<VoiceChatHostPorts, 'longChatHistory'>, groupId: string, history: ChatWindow | null, capture: VoiceAppCapture): { messages: ChatMessage[]; long?: true } {
  let long: ChatMessage[] | null = null;
  try { long = ports.longChatHistory?.(groupId) ?? null; } catch { long = null; }
  return long ? { messages: structuredClone(long), long: true } : { messages: history?.scope === capture.scope && history.providerScope === memoryProviderScope(capture.settings.provider)
    ? structuredClone(history.messages) : [] };
}

/** What is sent: the window and this leg's words. I-134: a window from her archive is already bounded by its own knobs; only the leg itself goes through the request's checks. */
export function legMessages(replyId: string, window: { messages: ChatMessage[]; long?: boolean }, content: string): ChatMessage[] {
  const said: ChatMessage = { role: 'user', content };
  const checked = validateChatRequest({ id: replyId, messages: window.long ? [said] : [...window.messages, said], attachments: [] }).messages;
  return window.long ? [...window.messages, checked.at(-1)!] : checked;
}

export interface VoiceLegTask {
  address?: string;
  capture: VoiceAppCapture; replyId: string; messages: ChatMessage[]; language: LanguageProfile | null | undefined;
  /** This leg's persona and private lines as they may go out now (read where the message is written). */
  persona(): string;
  frames(): string[];
  relaxed: RelaxedChat | null; once: CallOfferTurn['once'];
  more?: Partial<CompanionClaudeTask>;
  shown?(): string | null;
  cutTold: boolean;
  /** I-134 step 4 for a spoken leg too: refused or empty, what is out stays; nothing out, once more with a short window, while this leg stands. */
  refused?: Pick<NonNullable<CompanionClaudeTask['refusalFallback']>, 'visible' | 'current'>;
}
/** The short window of that one retry (the renderer's own length in typed chat). */
const REFUSED_WINDOW = 24;
export function voiceLegTask(ports: Pick<VoiceChatHostPorts, 'chatDirectory' | 'tempDirectory' | 'cardLanguage'>, leg: VoiceLegTask): CompanionClaudeTask {
  const { capture, messages, language, relaxed, once, shown } = leg;
  return {
    kind: 'chat', model: capture.settings.provider.model, workingDirectory: ports.chatDirectory(), writable: false,
    // Read where the message is written: a note deleted while it waited for the process is not in it (Codex T-222 E04).
    get prompt() { return buildCodexChatPrompt(leg.persona(), messages, undefined, language); }, get imageDataUrls() { return leg.frames(); },
    imageTemporaryRoot: ports.tempDirectory(), replyId: leg.replyId, ...leg.more,
    ...(leg.refused ? { refusalFallback: { ...leg.refused, prompt: () => buildCodexChatPrompt(leg.persona(), messages.slice(-REFUSED_WINDOW), undefined, language) } } : {}),
    // Same key and fixed persona as ordinary chat, so voice continues the warm conversation process. What this leg showed
    // (kept by the host once it has finished) is what the session records of its reply, so a cut draft does not reopen it.
    session: { key: capture.scope, basePersona: capture.settings.persona, get persona() { return leg.persona(); }, messages, language, cardLanguage: ports.cardLanguage?.(), ...(shown ? { shown } : {}),
      ...(leg.address ? { openingContext: leg.address, openingKey: leg.address } : {}),
      ...(leg.cutTold ? { cutTold: true } : {}), // 2026-12-01: this leg tells her where her last reply was cut, so a warm process may take her history's cut form
      ...(relaxed ? { relaxed, ...(once ? { onceLines: () => [once] } : {}) } : {}) },
  };
}

/** The turn id of words that are in no archive. */
const NO_TURN = 'early';

/**
 * I-257: gives `text` to her warm process as this capture's next utterance would be given, without beginning one: nothing is archived, no
 * event goes out, no older button goes away. Null: nothing was sent (she could not think it ahead, or the words ask for a page or a setting).
 */
export function sendEarly(ports: VoiceChatHostPorts, capture: VoiceAppCapture, history: ChatWindow | null, id: string, text: string, toneLine: string): PreparedVoiceLeg | null {
  const companion = ports.companion(), offers = ports.callOffers ? ports.callOffers.preview?.(text) : undefined;
  if (!ports.claude.thinkAhead || !companion.previewVoiceLeg || offers === null || (ports.callOffers && !offers)) return null;
  const window = startWindow(ports, NO_TURN, history, capture), lead = window.long ? windowLead(ports, NO_TURN, text) : '';
  const prepared = companion.previewVoiceLeg(text, capture.settings.persona);
  // As the real leg will ask (voice-chat-host.ts): not read aloud, it gets no beat lines, and a thought with them would be dropped unused.
  const read = ports.callSpeech?.reads?.(capture.owner) ?? !!ports.callSpeech;
  const beats = new CallBeats(ports.speechBeats, read, () => {});
  let line = '';
  try { line = beats.sentence(); } finally { beats.cancel(); }
  const persona = prepared.persona + (ports.callStyle?.() ?? '') + (ports.speechNote?.() ?? '') + line + (offers?.note ?? '') + toneLine;
  const task = voiceLegTask(ports, { capture, replyId: id, messages: legMessages(id, window, lead + text), language: ports.languageProfile(), persona: () => prepared.withCurrentRecall(persona),
    address: prepared.address, frames: () => [], relaxed: ports.relaxedChat?.() ?? null, once: offers?.once, more: { thought: id }, cutTold: false });
  return ports.claude.thinkAhead(task, callUnsaidNote(ports.cardLanguage?.() ?? null)) ? prepared : null;
}

/** I-100: how the user's voice sounded over these clips, as the line a turn (or an early thought) carries; '' for nothing to say. */
export const toneLineOf = (tones: readonly (UserTone | null)[]): string => userToneLine(turnTone(tones));
