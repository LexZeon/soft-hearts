/**
 * 2026-12-20 (Codex T-1679, docs/claude/2026-12-20-audition-reply-and-thumb-tracks.md): the voice panel's audition saves first. Her reply
 * can begin while that save runs (the press already stopped what played at press time); when the save returned, the audition cancelled the
 * queue as "superseded" and so cut a reply the user never asked to stop (never heard, or cut off after its first words).
 * The press owns what played before it, not what came after it: a reply that started during the save is read out first, then the audition
 * sounds. Stop and a later audition press still end the wait (they change the ticket or the generation the caller checks).
 */
export interface ReplyBusyPort {
  /** A reply is being read right now. */
  busy(): boolean;
  /** Resolves the next time no reply is being read (at once when none is). */
  settled(): Promise<void>;
}
/** True when the audition may start now: no reply is reading, and `wanted()` still held after every wait. */
export async function waitOutReply(port: ReplyBusyPort | undefined, wanted: () => boolean): Promise<boolean> {
  while (wanted() && port?.busy()) await port.settled();
  return wanted();
}
