// Renderer wiring, Control window only: 「她的一天」 in 聊天与记忆 (docs/claude/2026-12-11-i287-step1-her-day-page.md). The page is made in src/memory/HerDayPanel.ts; this file only
// hands it the ports: the page of the shown character (getHerDay), the user's own buttons (changeHerDay), what the host tells an open page (onHerDay) and that the shown
// character changed. The panel hides itself while the host says the page is not for this build. Nothing here runs on import.
import { HerDayPanel } from '../memory';
import '../memory/her-day.css'; // the page's own styles come with the file that mounts it (so the settings layout does not reach into the memory part)
import { flashTarget, takeMeThereLeaf } from '../initiative';
import { characterState } from './cards-wiring';
import { controlNavigation } from './settings-wiring';
import { $, notify } from './shell-wiring';

export function mountHerDay(): void {
  const desktop = window.desktop;
  let active = characterState?.activeId ?? ''; // the shown character, as the card broadcasts tell it (cards-wiring's own copy may not have caught up yet)
  new HerDayPanel($('her-day'), {
    get: characterId => desktop.getHerDay(characterId),
    change: change => desktop.changeHerDay(change),
    changed: callback => desktop.onHerDay(callback),
    characterChanged: callback => desktop.onCharacterCards(state => { if (state.activeId !== active) { active = state.activeId; callback(); } }),
    currentCharacterId: () => active || characterState?.activeId || '',
    // 「允许记录」 is in the profile drawer: the same place 带我去 opens (it only shows the page and flashes the drawer's button)
    goToRecording: () => { const leaf = takeMeThereLeaf('user-profile'); if (!leaf) return; controlNavigation?.navigate(leaf.page, leaf.target); flashTarget(document.getElementById(leaf.target)); },
    recycle: desktop,
    error: message => notify(message, true),
  });
}
