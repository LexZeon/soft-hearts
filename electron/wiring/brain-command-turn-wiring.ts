// 大脑's wiring: the chat turn's local small controls (stay on top, show or hide, the reading volume…), answered by the app itself.
// The rules are electron/settings/command-turn.ts; electron/wiring/brain-chat-wiring.ts calls these two. The answer is read aloud like any
// reply of hers (electron/voice/receipt-voice.ts). What they read of the rest of the app comes in through `needs` (read when called), the
// chat's own task table and, for her voice, what the turn knows of whose it is. No module-level side effects.
import { earlyOn } from '../../shared/foundation/early-features';
import { COMMAND_RECEIPT_VOICE_KNOBS, characterTtsConfig, scanStopReadoutRequest } from '../../shared/voice';
import type { CharacterCard } from '../../shared/foundation/character-card';
import type { CompanionService } from '../brain/companion';
import { carryCare, completeReading, freezeTurnSpeechStyle } from '../mood';
import { admitCommandTurn, answerCommandTurn, type CommandAnswerPorts, type CommandTurn } from '../settings';
import { characterSpeechPersona, giveTypedReplyToVoice, readingVoice, voicedReceiptTurn } from '../voice';
import type { BrainNeeds } from './brain-wiring';

type CommandNeeds = Pick<BrainNeeds, 'companionCommands' | 'companionCommandContext' | 'store'>;

export function admitChatCommand(needs: CommandNeeds, line: { requestId: string; sender: number; window: 'controls' | 'pet'; text: string }): CommandTurn | null { // no-pet-ok: the window kind's own value
  return admitCommandTurn({ context: sender => needs.companionCommandContext(sender), settings: () => needs.store.current,
    admit: input => needs.companionCommands!.admit(input) }, line);
}

export interface ChatCommandReply {
  command: CommandTurn; requestId: string; sender: number; signal: AbortSignal;
  turn: CommandAnswerPorts['turn'];
  /** The chat tasks (brain-wiring.ts): the command is current only while its own task is. */
  pending: ReadonlyMap<string, { controller: AbortController }>;
  /** Her voice for this turn; null: nothing is read (a local readout control: the window shows it apart and never reads it). */
  voice: ChatCommandVoice | null;
}

/** What the chat turn knows of whose reading this is, as its ordinary reply would be registered. */
export interface ChatCommandVoice {
  /** Somebody else on the full-screen stage (left out: the desktop companion). */
  owner?: string;
  card(): CharacterCard;
  scopeNow(): string;
  companion: { mood: CompanionService['mood'] };
  moodNow(): { context?: unknown; primary?: unknown };
  /** Her replies stream (Claude): the window may ask at the first words. */
  claude: boolean;
}

export type CommandVoiceNeeds = Pick<BrainNeeds, 'store' | 'characterCards' | 'completedReplySpeech' | 'replySpeechStyles' | 'completedFatigueFeeling'
  | 'journalExtras' | 'voiceCall' | 'suspendAmbientSpeech' | 'cancelReplyStyle'>;

/** The turn the receipt is said into, with her voice beside it. */
function voiced(needs: CommandVoiceNeeds, reply: ChatCommandReply, voice: ChatCommandVoice, knobs: typeof COMMAND_RECEIPT_VOICE_KNOBS): CommandAnswerPorts['turn'] {
  const { requestId: id, sender, signal } = reply, styles = () => needs.replySpeechStyles;
  const config = () => readingVoice(needs.store.current, needs.characterCards, voice.owner ?? null);
  return voicedReceiptTurn(reply.turn, {
    sender, replyId: id, plan: needs.completedReplySpeech,
    provider: () => config().provider,
    paidVoice: () => knobs.paidVoice || earlyOn('paid-short-lines'), // money: the user's own tap
    quiet: !reply.command.failed && scanStopReadoutRequest(reply.command.intent.text) !== 'none', // with a picture it is no readout control for the window
    streamed: voice.claude ? { mode: needs.store.current.voice.firstChunk === 'comma' ? 'comma' : 'sentence', voice: needs.store.current.tts?.provider } : null,
    begin: live => {
      const scope = voice.scopeNow(), card = voice.card();
      styles().begin(sender, id, scope, voice.owner, live);
      freezeTurnSpeechStyle(styles(), { owner: sender, replyId: id, scope, mood: carryCare(voice.companion.mood, card.id, voice.moodNow() as never),
        persona: characterSpeechPersona(card), fatigue: needs.completedFatigueFeeling(scope, card.id), config: characterTtsConfig(needs.store.current, card) });
      return scope;
    },
    give: (scope, text, fence) => {
      // Her voice and mood were frozen when it was begun; a receipt brings no new reading of her mood.
      if (giveTypedReplyToVoice({ plan: needs.completedReplySpeech, styles: styles(), ledger: needs.journalExtras?.readingLedger },
        { sender, id, scope, text, fence, voiceOn: needs.store.current.voice.enabled, performanceOnly: false, scopeSame: scope === voice.scopeNow(),
          mood: null, inCall: needs.voiceCall?.on === true,
          complete: mood => completeReading(styles(), voice.companion.mood, { owner: sender, replyId: id, scope, characterId: voice.card().id, mood,
            config: config(), persona: characterSpeechPersona(voice.card()), fatigue: needs.completedFatigueFeeling(scope, voice.card().id) }) })) needs.suspendAmbientSpeech();
    },
    drop: () => { needs.cancelReplyStyle(id, 'stop'); },
  }, signal);
}

export async function answerChatCommand(needs: CommandNeeds & CommandVoiceNeeds, reply: ChatCommandReply, knobs = COMMAND_RECEIPT_VOICE_KNOBS): Promise<void> {
  const { command, requestId, sender, signal, pending } = reply;
  const turn = reply.voice ? voiced(needs, reply, reply.voice, knobs) : reply.turn;
  await answerCommandTurn(command, { turn, signal,
    isCurrent: contextId => pending.get(requestId)?.controller.signal === signal && needs.companionCommandContext(sender) === contextId,
    run: ticket => needs.companionCommands!.run(ticket) });
}
