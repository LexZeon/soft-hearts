// Renderer wiring, 她的动法 (I-302 round 1, shared/behaviors/motion-style/; docs/claude/2026-12-15-i302-motion-style.md): the companion
// window hands her stage her six dispositions as the host keeps them (the owner's sliders on 角色页; the I-037 reads
// getReactionDispositions and desk:reactions, both already open to this window), and her beats' spacing its how-often. Read only: nothing
// here writes a disposition or her mood. Nothing runs on import; the first mood view starts it (mood-wiring.ts onView).
import { BeatsOften } from '../../shared/stage';
import type { MoodView, ReactionDispositionsView } from '../../shared/mood';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag
import { stage } from './stage-wiring';
import { speechBeats } from './speech-beats-wiring';

let started = false, character: string | null = null, asked = 0;
let often: BeatsOften | null = null;
const beats = (): BeatsOften => (often ??= new BeatsOften()); // made by the first mood view, as everything here

function hand(view: ReactionDispositionsView | null): void {
  stage?.setMotionStyle?.(view);
  // The beats' spacing: her own how-often (1 while the switch is off), from her dispositions and her card (BeatsOften).
  speechBeats().setDensity(beats().dispositions(view));
}

function ask(): void {
  const mine = ++asked;
  void window.desktop.getReactionDispositions().then(view => { if (mine === asked) hand(view); }).catch(() => { /* her card alone until the next view */ });
}

/** Every mood view (mood-wiring.ts): the first one subscribes; another character asks again (the host sends no update for a switch). */
export function motionStyleView(view: MoodView | null): void {
  if (!isPet || !view?.characterId) return; // no-pet-ok: the companion window flag
  speechBeats().setDensity(beats().seen(view)); // her card's numbers, as they are now
  if (!started) {
    started = true;
    window.desktop.onReactions(update => { asked++; hand(update.dispositions); });
  }
  if (view.characterId !== character) { character = view.characterId; ask(); }
}
