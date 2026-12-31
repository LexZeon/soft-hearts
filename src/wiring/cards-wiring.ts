// Renderer wiring, 角色卡: the active card, its greeting and hints, and the reading language it sets (both windows).
// Moved out of src/main.ts as it was (overhaul step 5: docs/claude/2026-11-16-src-main-split.md); src/main.ts calls the steps in order.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { previewFeedback } from '../stage/preview-feedback';
import { uiText, uiTemplate } from '../foundation/ui-language';
import { cardLanguageOf, compileCharacterPersona, type CharacterCardState } from '../../shared/cards';
import { setSpeechLanguageSource } from '../voice';
import { $, immersiveNotice, isPet, notify } from './shell-wiring';
import { stage } from './stage-wiring';
import { moodCompanion } from './mood-wiring';
import { readCalledUser } from './greeting-wiring';
import { feedCuePrefetch, noteVoicePlan } from './voice-wiring';
import { noteInstrumentIntro } from './instrument-intro-wiring';
import { activeChat, clearChat, history, refillChat } from './chat-wiring';
import { ambientTranscriptHistory, memoryPanel } from './memory-wiring';
import { petFramingController } from './pet-window-wiring';
import { characterControls, characterPage, emotionalVoiceControls, instrumentMigrationRow } from './control-window-wiring';
import { pageReadable, SetAsideNotices } from '../cards/card-voice-set-aside';
export let characterState: CharacterCardState | null = null;
/** Her reading language follows the active card (src/voice). */
export function wireSpeechLanguage(): void {
setSpeechLanguageSource(() => cardLanguageOf(characterState?.cards.find(card => card.id === characterState?.activeId))); // I-071 v2: the active card's language picks the system voice
}
export let characterName = uiText('桌面伙伴');
/** Codex T-1771: the control window tells the owner once, when it can be read, about a voice choice her card did not take up (src/cards/card-voice-set-aside.ts). */
let setAsideNotices: SetAsideNotices | null = null;
function tellSetAside(next: CharacterCardState): void {
  (setAsideNotices ??= new SetAsideNotices({ ...pageReadable(document), shown: async keys => applyCharacterCards(await window.desktop.cardVoiceNoticeShown(keys)),
    show: (summary, detail) => { if (!immersiveNotice) return false; immersiveNotice.publish(detail, true, summary); return true; } })).apply(next);
}
/** Character card changes from the host. */
export function wireCharacterCards(): void {
  window.desktop.onCharacterCards(applyCharacterCards);
}

/** Read the cards from the host now (not waiting for its desk:characters push, which can arrive after a save's reply); an older state is ignored as always. */
export async function refreshCharacterCards(): Promise<void> { applyCharacterCards(await window.desktop.getCharacterCards()); }

export function applyCharacterCards(next: CharacterCardState): void {
  if (characterState && (next.revision ?? 0) < (characterState.revision ?? 0)) return;
  const previousActiveId = characterState?.activeId ?? null;
  if (previousActiveId !== next.activeId) { previewFeedback.change(); petFramingController?.invalidate(); }
  const current = characterState?.cards.find(card => card.id === characterState!.activeId);
  const selected = next.cards.find(card => card.id === next.activeId);
  const signature = (card: typeof selected) => card ? [card.id, card.name, card.greeting, compileCharacterPersona(card)].join('\0') : '';
  const changed = !!characterState && signature(current) !== signature(selected);
  characterState = next.voiceOwed === undefined && characterState?.voiceOwed ? { ...next, voiceOwed: characterState.voiceOwed } : next; // c605: a push that does not mention the debts keeps the last ones the host stated
  characterName = selected?.name ?? uiText('桌面伙伴');
  stage?.setSleepHabit?.(selected?.sleepHabit); // I-078 第 3 步: her 睡相 (the card's setting) for the sleep body
  characterControls?.applyState(next);
  characterPage?.applyCardState(next);
  emotionalVoiceControls?.refresh();
  instrumentMigrationRow?.refresh(); // I-288 batch 2
  feedCuePrefetch.voiceContextChanged();
  noteVoicePlan(); // I-162: one line in the control window when she cannot speak with her own voice
  noteInstrumentIntro(); // I-288 batch 3: and once, what her own instrument voice is (shared/voice/instrument-intro.ts)
  $('pet-answer')?.setAttribute('aria-label', uiTemplate`${characterName}的回答`);
  readCalledUser(); // before any greeting of hers is drawn (src/wiring/greeting-wiring.ts)
  if (changed || previousActiveId !== next.activeId) moodCompanion?.reset('character');
  if (changed) {
    ambientTranscriptHistory?.reset(); void ambientTranscriptHistory?.refresh();
    memoryPanel?.reset();
    // C2/C3 (pretrial fixes 2026-11-03): updated in place or switched to her, the window shows her current conversation
    // (the host's chat memory); only a character who never opened with the user starts with her greeting (src/brain/greeting-gate.ts).
    clearChat(false);
    refillChat(true);
  } else if (!history.length && !activeChat && selected && !current) {
    refillChat(true); // 2026-11-25: the first card state of a run asks the host too; a character who ever talked with the user is not greeted again
  }
  if (!isPet) tellSetAside(next); // the companion window never takes it (T-1771) // no-pet-ok: isPet is the existing window flag of this file
  if (next.notice) notify(next.notice, true);
  else if (next.hint && !isPet) showCharacterHint(next.hint); // C1: which card the model went with
}
export let lastCharacterHint = { text: '', at: 0 };
/** C1: a short toast (ordinary notices are quiet, guidance is not), and the full line beside the model and on the character page. */
export function showCharacterHint(hint: string): void {
  const now = Date.now();
  if (hint === lastCharacterHint.text && now - lastCharacterHint.at < 3000) return; // The broadcast and the returned state carry the same line.
  lastCharacterHint = { text: hint, at: now };
  // The toast holds 160 characters: the whole line when it fits, else its first sentence (the full line stays inline).
  const first = hint.split(/(?<=[。！？.!?])\s*/u)[0] || hint, toast = hint.length <= 160 ? hint : first;
  immersiveNotice?.publishAction(toast.length <= 160 ? toast : `${toast.slice(0, 158)}…`);
  const line = $('model-character-hint');
  if (line) { line.textContent = hint; line.hidden = false; }
  characterPage?.showHint(hint);
}
/** Whose chat this window shows. The other window asks by this, never by `revision`: any write of a card moves that number, and not every write reaches both windows. */
export function chatWho(): string { return characterState?.activeId ?? ''; }
/** The cards as this window has them: an offer made here is off once one of them changed. */
export function chatContext(): string { return `${characterState?.revision ?? 0}:${characterState?.activeId ?? ''}`; }
