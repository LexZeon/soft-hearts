/**
 * What the page does with each piece of a reply the host sends (moved out of main.ts 2026-11-24 so the page file shrinks; no behaviour change).
 * U2: a live cue for the director (she speaks); a reply starting mid-peek backs her off. E3: the cue comes first (it may start the opening
 * beat), then the gate, which passes the bubble straight on unless that beat is holding it for its turn.
 */
import type { UnboundBubble } from '../../shared/unbound/scene';
import type { Director } from './director/director';
import type { HerOut } from './her';
import type { SpeechBubbleGate } from './director/speech-beat';
import type { TurnHands } from './window-mode/window-turn-hands';

export interface BubbleLinkParts {
  director: Director;
  gate: SpeechBubbleGate;
  /**
   * `turnHands`: her replies in the host's order (window-turn-order.ts). Any piece of a reply (its first is often the empty placeholder) is
   * seen here, before the opening beat may hold it back, so an older reply's action still on its way is withdrawn at once (Codex T-1848,
   * T-1860, T-1863). Optional only for stand-ins without her hands.
   */
  her: Pick<HerOut, 'replyMoved' | 'play'> & { readonly turnHands?: Pick<TurnHands, 'turn'>; replyAwaited?(): void };
  /** 边说边演: the beats' own pieces (not text: the bubble never sees them). */
  beats: { receive(value: UnboundBubble): void };
}

/** 'waiting' (three dots, no words of hers yet) goes to the gate and on to her bubble: no cue, no turn, her thinking look goes on; only a song in her gives you her face back (music-body). */
export function bubbleLink(parts: BubbleLinkParts): (value: UnboundBubble) => void {
  const { director, gate, her, beats } = parts;
  /** The reply her speaking and her thinking look are about now: the last one that was awaited or sent words. */
  let latest: string | null = null;
  return value => {
    if ((value?.type === 'delta' || value?.type === 'beats') && typeof value.id === 'string' && value.id) her.turnHands?.turn(value.id);
    if (value?.type === 'beats') { gate.settleBefore(value.id); beats.receive(value); return; } // c600: an earlier reply's held events come out before this reply's first beat
    if (value?.type === 'waiting') her.replyAwaited?.();
    if (value?.type === 'waiting' || value?.type === 'delta') latest = value.id;
    const ended = value?.type === 'done' || value?.type === 'error';
    if (value?.type === 'delta') director.setCue({ ...director.currentCue, speaking: true, replyId: value.id });
    else if (ended && (!director.currentCue?.replyId || director.currentCue.replyId === value.id)) director.setCue({ ...director.currentCue, speaking: false }); // not for an older reply's late end
    if (value?.type === 'delta' || (ended && (latest === null || latest === value.id))) { her.replyMoved(); } // her thinking look ends with the first words
    gate.receive(value);
  };
}
