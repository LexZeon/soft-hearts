/**
 * The one chat slot as voice input takes it (the ports of ./voice-chat-host.ts). One reply is written at a time. 2026-12-26: with someone
 * else on stage, a sentence said to her goes to the chat like a typed line (./spoken-to-stage.ts), so the first one's next spoken turn
 * can find HER reply still being written. That is a thing to wait for, not a failure (./voice-leg-run.ts waits; before, voice input was
 * switched off with "上一轮回复尚未结束"). 2026-12-27: nor does it begin while she still says that reply aloud (`reading`, ./stage-reading.ts).
 * Tests: tests/voice-waits-for-reply.test.ts, tests/call-on-stage-whose.test.ts.
 */
import type { VoiceChatHostPorts } from './voice-chat-host-ports';

interface Task { controller: AbortController; owner: number; kind: 'chat' | 'agent'; source?: string; voice?: true }

export function voiceChatSlot(pending: () => Map<string, Task>, lineOnTheWay: () => boolean, reading?: { waits(writing: boolean): boolean }): Required<Pick<VoiceChatHostPorts, 'reserveChat' | 'releaseChat' | 'replyElsewhere'>> {
  const chats = () => [...pending().values()].filter(task => task.kind === 'chat');
  const saying = (writing: boolean) => reading?.waits(writing) === true; // asked first every time: it counts from when she had written it
  return {
    // Not the research's lease (`source`) and not a spoken leg's own (`voice`): a reply someone is writing to a line of the chat box's path.
    replyElsewhere: () => { const writing = lineOnTheWay() || chats().some(task => !task.voice && !task.source); return saying(writing) || writing; },
    reserveChat: (replyId, controller, owner) => {
      const writing = lineOnTheWay() || chats().length > 0;
      if (saying(writing) || writing) return false;
      pending().set(replyId, { controller, owner, kind: 'chat', voice: true }); return true;
    },
    releaseChat: replyId => { pending().delete(replyId); },
  };
}
