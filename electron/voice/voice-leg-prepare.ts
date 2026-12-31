/**
 * What one voice leg gives her before a character is written: this turn's reply protocol (its markers are random per leg) and the persona
 * that carries it, with her mood, memories and private lines (moved out of voice-companion.ts beginLeg, 2026-12-22). It writes nothing by
 * itself. I-257: a call's words are prepared at the user's first pause, before the line is archived, through sources that leave no trace
 * (CompanionService.previewVoiceLeg); the leg that takes them over must use this very protocol and persona, so it is handed the object.
 */
import type { CardLanguage } from '../../shared/foundation/character-card';
import { RHYTHM_LINE, i139Text } from '../../shared/brain';
import type { MemoryRecall, MemoryScope } from '../../shared/memory';
import { asksForEnglish, buildCompanionPersona, chatLooksChinese, speakersFromPersona, talkInEnglish, type EmojiSender, type OpeningMode } from '../brain';
import { recallLateCheck } from '../memory';
import type { MoodHost, SettingProposalOption, WorryTurn } from '../mood';
import { MoodReplyProtocol } from '../mood/mood-chat';
import type { UserStateStore } from '../senses';

export interface VoiceLegSources {
  scope: MemoryScope;
  persona: string;
  mood: Pick<MoodHost, 'chatContext'>;
  userState?: Pick<UserStateStore, 'chatContext'>;
  recall(text: string): MemoryRecall[];
  recallRevision?(): string;
  opening?: boolean | OpeningMode;
  language?(): CardLanguage;
  /** Her last reply that was really said (brain/talk-language.ts herLastSaid). */
  herLast?(): string | null;
  relaxed?: boolean;
  emoji?: Pick<EmojiSender, 'emojiOffered' | 'emojiManner'>;
  /** I-313: what her tail may say of a worry of hers. */
  worry?: Pick<WorryTurn, 'asks'>;
  /** `at`: the moment the user's line counts from (its gap to the one before is told in seconds). */
  recentLength?(at: number): string;
}

export interface PreparedVoiceLeg {
  readonly text: string;
  /** The same confirmed address used to build the persona and to key the warm call. */
  readonly address?: string;
  readonly persona: string;
  /** When it was prepared. */
  readonly at: number;
  /**
   * Everything this leg tells her, but for its markers' random codes, with the user's line counted from `at`. Two legs of the same words that
   * tell the same would write her the same message: the one question of I-257 (`sameLeg`), asked of the text and never of the numbers behind it.
   */
  told(at: number): string;
  /** Nothing in her memories was changed, deleted or turned off since they were read for this leg. */
  current(): boolean;
  readonly protocol: MoodReplyProtocol;
  /** Like CompanionTurn.withCurrentRecall (the late window, Codex T-222 E04): `persona` as it may go out now. */
  withCurrentRecall(persona: string): string;
  /** Where the shown words go: set once, by the leg that says them. Before that a word has nowhere to go. */
  bind(say: (text: string) => void): void;
}

export function prepareVoiceLeg(sources: VoiceLegSources, text: string, settingProposal?: SettingProposalOption, safety = '', milestone = '', address = ''): PreparedVoiceLeg {
  let say: ((text: string) => void) | null = null;
  const emoji = sources.emoji?.emojiOffered() ?? [], emojiManner = sources.emoji?.emojiManner(sources.scope.characterId);
  const protocol = new MoodReplyProtocol(value => { say?.(value); }, { speakers: speakersFromPersona(sources.persona), chineseChat: chatLooksChinese(text, sources.persona, sources.language?.()),
    englishAsked: asksForEnglish(text, sources.language?.()), englishTalk: talkInEnglish(sources.herLast?.()), ...(settingProposal ? { settingProposal } : {}), ...(emoji.length ? { emoji, emojiManner } : {}), worry: sources.worry?.asks() ?? null,
    ...(sources.opening ? { opening: sources.opening, userText: text } : {}) });
  const revision = sources.recallRevision?.(), memories = sources.recall(text);
  const relaxed = sources.relaxed === true ? { language: sources.language?.() ?? null } : null;
  const stateContext = [moodContext(sources), milestone].filter(Boolean).join('\n\n'), userState = sources.userState?.chatContext(sources.scope.characterId), at = Date.now();
  const lengths = (from: number) => { try { return sources.recentLength?.(from) ?? ''; } catch { return ''; } }, recentLength = lengths(at);
  const write = (from: number, protocolInstruction: string) => buildCompanionPersona({ persona: sources.persona, relationship: address, stateContext, userState, ...(safety ? { safety } : {}),
    memories, recentLength: from === at ? recentLength : lengths(from), protocolInstruction, ...(relaxed ? { replyInstruction: i139Text(RHYTHM_LINE, relaxed.language) } : {}) });
  return { text, address, persona: write(at, protocol.instruction()), at, told: from => write(from, protocol.asks()), protocol, current: () => { try { return sources.recallRevision?.() === revision; } catch { return false; } }, bind: value => { say = value; },
    withCurrentRecall: revision === undefined ? value => value
      : recallLateCheck({ recalled: memories, revision, currentRevision: () => sources.recallRevision?.() ?? '', recallNow: () => sources.recall(text) }) };
}

/**
 * I-257: `leg`, prepared as any leg is now that the line is accepted, tells her what `held` told her at the user's pause: her mood, how the
 * user is, her memories, the lengths, what is asked of her. Only then may her answer to `held` be this leg's answer. A memory changed or
 * deleted since counts even when these words are the same (`current`).
 */
export function sameLeg(held: PreparedVoiceLeg, leg: PreparedVoiceLeg): boolean {
  return held.current() && held.told(held.at) === leg.told(held.at);
}

/** Her mood as this turn's private lines say it. */
function moodContext(sources: Pick<VoiceLegSources, 'mood' | 'relaxed' | 'language'>): string {
  return sources.relaxed === true ? sources.mood.chatContext({ relaxed: true, language: sources.language?.() ?? null }) : sources.mood.chatContext();
}
