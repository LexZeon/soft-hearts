// Renderer wiring, 角色卡 greeting (2026-11-25, docs/claude/2026-11-25-greeting-on-switch.md): her card's own greeting, shown, read aloud and
// remembered. Moved out of chat-wiring.ts (its showCharacterGreeting keeps the history seed). The showing is src/brain/greeting-presenter.ts;
// whether it is shown at all on a switch or a start is src/brain/greeting-gate.ts (the host's word that she never opened with the user);
// the explicit "new conversation" shows it as the user asked.
import { spokenGreeting } from '../../shared/cards';
import { createGreetingHold, greetingArchiveMode, type GreetingArchiveMode, mayShowOpeningGreeting, presentGreetingLine } from '../brain';
import { isPet } from './shell-wiring'; // no-pet-ok: the companion window flag, exported under this name
import { settings, windowVisibility } from './settings-wiring';
import { fishFallback, readingTtsConfig, speech } from './voice-wiring';
import { addMessage, endReplySpeech } from './chat-view-wiring';
import { characterState } from './cards-wiring';
import { petUI } from './pet-window-wiring'; // no-pet-ok: the companion window's UI object, exported under this name
import { activeChat, chatRefillGeneration, hostVisible, shown } from './chat-wiring';

/** The characters this window greeted already this run (the guard when the host cannot say, the archive being off). */
const greetedThisRun = new Set<string>();

/** What she calls the user, for her card's {{user}}: read again when the card or her memory changes (the host owns it). */
let called: { id: string; name: string } | null = null;
export function readCalledUser(): void {
  const id = characterState?.activeId;
  if (!id) return;
  void window.desktop.getRelationshipNickname?.()?.then(name => { if (characterState?.activeId === id) called = name ? { id, name } : null; }, () => {});
}
const calledNow = (): string | null => called && called.id === characterState?.activeId ? called.name : null;
/** The active card's greeting as she says it, for the history a first message carries. */
export function activeGreeting(): string { return spokenGreeting(characterState?.cards.find(card => card.id === characterState!.activeId), calledNow()); }

/** On a switch or a start: the host's answer (getRecentChat) says her greeting is due: she never opened with the user, and nothing moved on meanwhile. */
export function openingGreetingFor(recent: Parameters<typeof mayShowOpeningGreeting>[0], requestedFor: string | null): boolean {
  return mayShowOpeningGreeting(recent, requestedFor, characterState?.activeId ?? null, greetedThisRun);
}

const archiveGreeting = (mode?: GreetingArchiveMode): void => { void window.desktop.rememberGreeting?.(mode).catch(() => {}); };
/** The first or switch greeting: both windows show it, only the companion window archives it (the chat page only when that window is gone). The held new-chat greeting archives from the window the user sends in. */
const archiveFirstGreeting = (): void => archiveGreeting(greetingArchiveMode(isPet)); // no-pet-ok: the companion window flag // I-134 new chat: only while new chat is on; once while it is her newest line
/** 2026-11-27 (I-252): the explicit 「新对话」 greeting waits here until the user sends something (src/brain/greeting-hold.ts); a click alone leaves no archive record. */
export const greetingHold = createGreetingHold(() => archiveGreeting(), () => chatRefillGeneration);

/** Her greeting in this window (see presentGreetingLine); the host archives the card's own text and writes one journal row (`deferArchive`: when the user first sends). */
export function presentGreeting(deferArchive = false): string | null {
  return presentGreetingLine({
    card: () => characterState?.cards.find(item => item.id === characterState!.activeId) ?? null,
    called: calledNow,
    companionBubble: isPet && petUI ? (text, id, expectsSpeech) => { petUI!.showAnswer(text, true, id); petUI!.finishAnswer(text, id, expectsSpeech, true); } : null, // no-pet-ok: the same two names
    row: text => { addMessage('assistant', text); },
    // Read aloud when she can be heard: the window is shown (or its visibility is not known yet and nothing hides it).
    mayVoice: () => settings.voice.enabled && (shown() || (!hostVisible && windowVisibility.petVisible === null && !document.hidden)), // no-pet-ok: the tracker field is named petVisible
    stopSpeech: () => speech.stop('new-reply'),
    // Drama 3's month ran out while the host answered: this window would read it in her instrument voice, and the greeting changes to no other voice.
    hostVoice: async (id, cardId) => await window.desktop.voiceGreeting(id, cardId) && !activeChat && !fishFallback.limitChose(readingTtsConfig()),
    speechTurn: () => speech.turn(),
    speak: (text, id) => speech.speak(text, settings.voice, { replyId: id }),
    ended: id => endReplySpeech(id),
    remember: deferArchive ? () => greetingHold.hold() : archiveFirstGreeting,
    newId: () => `greeting-${crypto.randomUUID()}`,
  }, greetedThisRun);
}
