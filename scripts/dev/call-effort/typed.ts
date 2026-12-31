// One typed message the way electron/wiring/brain-chat-wiring.ts hands it to her warm process, for a plain line with every sense off and no
// picture: her companion turn, the per-turn lines that are not empty then (三方互通, the speech-beat line, the perception line), her archive's
// window, the same session fields. Left out (empty on a fresh profile with everything off): her own folder, faces, 一起听, rock-paper-scissors,
// plans, the information lines of turnFactLines, user profile, visual self, command receipts.
import path from 'node:path';
import type { ChatMessage } from '../../../shared/foundation/chat';
import type { AppSettings } from '../../../shared/foundation/settings';
import { perceptionTurnLine, perceptionTurnState } from '../../../shared/brain/perception-rule';
import type { CompanionService } from '../../../electron/brain/companion';
import type { PersistentClaudeChat } from '../../../electron/brain/claude-session';
import { buildCodexChatPrompt } from '../../../electron/brain/conversation-context';
import { interconnectTurnLine } from '../../../electron/brain/interconnect-line';
import { longChatMessages } from '../../../electron/brain/long-chat/host';
import { createTurnAwareness } from '../../../electron/brain/turn-awareness-host';
import { speechBeatsFor } from '../../../electron/brain/speech-beats/host';

export interface TypedWorld {
  companion: CompanionService;
  /** The hand-over to her Claude chat (the caller's clock starts in it). */
  stream: PersistentClaudeChat['stream'];
  settings: AppSettings;
  directory: string;
  knobs: Parameters<typeof longChatMessages>[0]['knobs'];
  labels: () => Parameters<typeof longChatMessages>[0]['labels'] | null;
  cardLanguage: () => Parameters<typeof longChatMessages>[0]['language'];
  settingProposal: (text: string) => unknown;
  media: { screenSharing: boolean; cameraSharing: boolean };
  /** Visible reply text, as the windows (and the reading) get it. */
  shown(text: string): void;
  /** Text from elsewhere that stands in this turn's private context ('' none). */
  extra?(text: string): string;
}

export function typedChat(world: TypedWorld) {
  const history: ChatMessage[] = [];
  const awareness = createTurnAwareness({ mood: () => world.companion.mood, characterId: () => world.companion.currentScope().characterId,
    reading: { take: () => null } as never });
  let seq = 0;
  return async (text: string): Promise<string> => {
    const { companion, settings, directory } = world;
    const id = `typed-${Date.now().toString(36)}-${++seq}`, signal = new AbortController().signal, basePersona = settings.persona;
    history.push({ role: 'user', content: text });
    const messages = history.slice(-24); // the window's own list, used only if her archive gives none
    const speechBeats = speechBeatsFor(directory), beatTurn = speechBeats.begin(true, () => {}, true);
    let visible = '';
    const setting = world.settingProposal(text) as { fact?: string } | undefined;
    const turn = await companion.begin(id, text, settings.persona, (type, piece) => {
      if (type !== 'delta') return;
      beatTurn.shown(piece); visible += piece; world.shown(piece);
    }, { settingProposal: setting as never, herFolder: null, herFolderHint: setting?.fact, characterId: companion.currentScope().characterId, signal });
    turn.persona += '\n\n' + interconnectTurnLine(() => true, null);
    if (beatTurn.on) turn.persona += '\n\n' + beatTurn.sentence();
    const sight = perceptionTurnState(world.media, [], text, {});
    turn.persona += '\n\n' + perceptionTurnLine(sight) + awareness.line({ text, listening: false, screenSharing: false, scope: 'measure' });
    const more = world.extra?.(text);
    if (more) turn.persona += '\n\n' + more;
    const persona = turn.persona;
    const chatMessages = longChatMessages({ knobs: world.knobs, archives: [speechBeats.longChatArchive(companion.memory, beatTurn.on)], scope: turn.scope, turnId: id,
      ...(world.labels() ? { labels: world.labels()! } : {}), language: world.cardLanguage(),
      current: { content: text, createdAt: () => companion.memory.turnStartedAt(turn.scope, id) } }) ?? messages;
    const outcome = await world.stream({ kind: 'chat', model: settings.provider.model, workingDirectory: path.join(directory, 'chat'), writable: false,
      get prompt() { return buildCodexChatPrompt(turn.withCurrentRecall(persona), chatMessages); }, imageDataUrls: [], replyId: id,
      session: { key: companion.currentSpeechScope(), owner: turn.scope.characterId, basePersona, get persona() { return turn.withCurrentRecall(persona); },
        openingContext: turn.relationshipOpening, openingKey: turn.relationshipTag, messages: chatMessages, data: () => null,
        shown: () => beatTurn.historyText(turn.shownReply?.() ?? null) },
    } as never, signal, beatTurn.input(turn.push, signal));
    await beatTurn.end(turn.push);
    await turn.finish('complete');
    beatTurn.complete(turn.shownReply?.() ?? visible);
    history.push({ role: 'assistant', content: beatTurn.historyText(visible) ?? visible });
    return outcome.output;
  };
}
