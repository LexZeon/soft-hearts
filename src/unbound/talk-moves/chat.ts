/**
 * The one chat gesture on her at a time: a talk move (./player.ts) or, with the switch off, a captured clip as before (ChatGesturePlayer). One
 * surface for both, so every gate, hand-back and readout of the clip layer (../window-mode/window-clips.ts) holds for either.
 */
import type { SkinnedMesh } from 'three';
import { ChatGesturePlayer, type ChatGestureState } from '../../stage';
import { TalkMovePlayer, type TalkPlay } from './player';
import type { FrontSource } from './front';

export class HerChatGesture {
  readonly moves: TalkMovePlayer;
  private readonly clip: ChatGesturePlayer;
  constructor(mesh: SkinnedMesh, front: () => FrontSource | null = () => null) { this.clip = new ChatGesturePlayer(mesh); this.moves = new TalkMovePlayer(mesh, front); }

  play(input: Parameters<ChatGesturePlayer['play']>[0]): boolean { const taken = this.clip.play(input); if (taken) this.moves.cancel(); return taken; }
  talk(input: TalkPlay): boolean { const taken = this.moves.play(input); if (taken) this.clip.cancel(); return taken; }
  restore(): void { this.moves.restore(); this.clip.restore(); }
  frame(delta: number, gate: { blocked: boolean }): ChatGestureState { this.clip.frame(delta, gate); this.moves.frame(delta, gate); return this.getState(); }
  cancel(options?: { immediate?: boolean }): void { this.moves.cancel(); this.clip.cancel(options); }
  getState(): ChatGestureState & { move?: string | null } { const move = this.moves.getState(); return move.active ? move : this.clip.getState(); }
  dispose(): void { this.moves.dispose(); this.clip.dispose(); }
}
