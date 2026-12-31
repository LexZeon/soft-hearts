// 大脑's chat turn, once her reply is complete: the hidden marks she wrote in it go to whoever keeps each kind (moved out of
// brain-chat-wiring.ts on 2026-12-25, which was at its size limit). Her own alarm is not here: its grey line belongs to the reply's window.
// The caller asks first that the reply was not stopped and that its scope is still hers. No module-level side effects.
import { milestoneReplyDone, type MilestoneCard, type MilestoneRelationship } from './card-milestone-wiring';
import { objectReplyDone, type ObjectCard, type ObjectRelationship } from './card-objects-wiring';
import { halfGesture } from './half-gesture-handle-wiring';
import { hands } from './initiative-wiring';
import { unboundPlaceMarks } from './unbound-wiring';

export interface ReplyMarks { readonly markers: readonly string[]; readonly card: MilestoneCard & ObjectCard; readonly relationship: MilestoneRelationship & ObjectRelationship; readonly owner: string | undefined }

export function handReplyMarks({ markers, card, relationship, owner }: ReplyMarks): void {
  void milestoneReplyDone(card, relationship, markers); // I-207: her milestone, recorded once
  void objectReplyDone(card, relationship, markers); // I-208: her notes, kept with the date
  unboundPlaceMarks(markers, owner); // I-212: ⟪keep-place⟫ / ⟪clear-place⟫ in her reply to your message (full screen only)
  halfGesture.replyDone(markers, owner ?? null); // 半个暗号: the hand she wrote to hold out (default off)
  if (typeof hands !== 'undefined') hands.host.replyDone(markers, owner ?? null); // I-087, I-309: the high five she wrote
}
