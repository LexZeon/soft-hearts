/**
 * A new line that comes while the reply it stopped is still ending (2026-12-23, docs/claude/2026-12-23-two-lines-one-lost.md).
 *
 * The window stops her reply and sends the next line at once. The stop is only asked for then: the stopped turn still closes its archive and
 * her chat process (some tens of ms), and until it leaves `pending` the host refused the new line ("上一项任务仍在进行"), so what the user
 * said came back or was lost. Now such a line waits at the door, before anything of its turn runs, and then goes in as before. A reply that
 * is really running (nobody stopped it) is refused as before, at once.
 */
import { STOPPED_REPLY_WAIT } from '../../shared/brain/send-drop/knobs';

type Tasks = ReadonlyMap<string, { readonly kind: string; readonly controller: AbortController }>;
export interface EndingClock { now(): number; later(run: () => void, ms: number): void }
const wallClock: EndingClock = { now: () => performance.now(), later: (run, ms) => { setTimeout(run, ms); } };

/** Chat replies are in flight and every one of them was stopped. */
const onlyStopped = (tasks: Tasks): boolean => {
  const chats = [...tasks.values()].filter(task => task.kind === 'chat');
  return chats.length > 0 && chats.every(task => task.controller.signal.aborted);
};

/**
 * Null: nothing to wait for (the caller goes on in the same moment, as before). Otherwise resolves once no stopped reply is ending any more.
 * It rejects after `maxMs` (refused as a second chat always was: the box gets the line back), and when `place()` changed meanwhile: the line
 * was for the character and conversation it was sent in (someone else on stage who has left, too), never for the next one;
 * while it answers undefined nothing can be told yet and the line waits on. `id`: its request; `leaveDoor(id)` (the user stopped it) ends
 * its wait, and it does not go in.
 */
export function stoppedReplyEnding(tasks: Tasks, place: () => string | null | undefined, id: unknown, clock: EndingClock = wallClock, knobs: { readonly maxMs: number; readonly lookMs: number } = STOPPED_REPLY_WAIT): Promise<void> | null {
  if (!onlyStopped(tasks)) return null;
  const since = clock.now(), line = { id, left: false };
  let from = place();
  atDoor.add(line);
  return new Promise<void>((resolve, reject) => {
    const look = () => {
      const now = place();
      if (from === undefined && now !== undefined) from = now ?? '';
      if (line.left) reject(new Error('已停止。'));
      else if (now !== undefined && now !== from) reject(new Error('这轮聊天所属的角色或对话已改变。'));
      else if (now !== undefined && !onlyStopped(tasks)) resolve();
      else if (clock.now() - since >= knobs.maxMs) reject(new Error('上一项任务仍在进行，请等待或停止。'));
      else clock.later(look, knobs.lookMs);
    };
    clock.later(look, knobs.lookMs);
  }).finally(() => { atDoor.delete(line); });
}

const atDoor = new Set<{ id: unknown; left: boolean }>();
/** The user stopped this request; still at the door, it never goes in. */
export function leaveDoor(id: string): void { for (const line of atDoor) if (line.id === id) line.left = true; }
