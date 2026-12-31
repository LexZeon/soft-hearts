// Renderer wiring, 话到嘴边 (shared/behaviors/nearly-said/README.md; off as shipped): you wrote her something in the small window's box and emptied
// it without sending. Only how long the text is and when it changed is looked at, in this page and only while it happens; what it says is never
// read, kept or handed on. The stage hears two words ('emptied' / 'over'), the host one closed word, and only of what she was there to see.
// The box of the control window and her full-screen box are not watched. Nothing here runs on import.
import type { StageSurface } from '../stage';
import { NearlySaidLink, watchBox } from '../brain';
import { nearlySaidOn } from '../../shared/mood';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag

type NearlyStage = StageSurface & { nearlySaid?(cue: 'emptied' | 'over', shown: boolean): boolean };
/** Called once from stage-wiring.ts wireInputGates. `stage`: read at each cue (it can be remade). */
export function wireNearlySaid(stage: () => StageSurface | null | undefined): void {
  if (!isPet) return; // no-pet-ok: the existing companion window flag
  const box = () => document.getElementById('chat-input') as HTMLTextAreaElement | null;
  const link = new NearlySaidLink({
    now: () => performance.now() / 1000,
    later: (seconds, run) => { const timer = window.setTimeout(run, seconds * 1000); return () => window.clearTimeout(timer); },
    cue: cue => { try { return (stage() as NearlyStage | null | undefined)?.nearlySaid?.(cue, !document.hidden) ?? false; } catch { return false; } },
    tell: event => { void window.desktop.noteJournalFact('nearly-said', { event }).catch(() => {}); },
  });
  // Another character: what you put away was meant for the one before. Asked only once something is written while this is on.
  let asked = false;
  window.desktop.onCharacterCards(state => link.with(state.activeId));
  watchBox(link, document, () => {
    if (!nearlySaidOn()) return null;
    if (!asked) { asked = true; void window.desktop.getCharacterCards().then(state => link.with(state.activeId, true)).catch(() => {}); }
    return box();
  });
  window.desktop.onChatReset(() => link.reset());
}
