// Stop: the 'cancel' of a window (split out of electron/wiring/brain-chat-wiring.ts for its size, I-316, 2026-12-28; what it does is as it was).

/** One running task, as far as a stop reads it (electron/wiring/brain-wiring.ts `pending`). */
interface StoppedTask { readonly kind: string; readonly owner: number; readonly voice?: boolean; readonly controller: AbortController }

export interface ChatCancelPorts {
  readonly pending: ReadonlyMap<string, StoppedTask>;
  /** A line still waiting at the door for the one before it does not go in any more (reply-ending.ts). */
  leaveDoor(id: string): void;
  voicedLineOnTheWay(): boolean;
  readonly companionCommands?: { invalidate(id: string): void } | null;
  readonly voiceHost: { readonly capture: unknown; typed(why: 'stopped'): void };
  revokeVoice(reason: 'stop-generation', notify: false, ended: 'stopped'): void;
  cancelReplyStyle(id: string, why: 'stop'): boolean;
  readonly speechRuntime: { stop(): void };
  readonly mood: { cancelChatGesture(id: string): void };
}

/** The user pressed stop in the window `sender`. A window stops any chat, and of the other tasks only its own. */
export function cancelTask(ports: ChatCancelPorts, sender: number, id: unknown): void {
  const { voiceHost } = ports;
  if (typeof id !== 'string') throw new Error('请求编号不正确。');
  ports.leaveDoor(id);
  const task = ports.pending.get(id);
  ports.companionCommands?.invalidate(id);
  if (task && task.kind !== 'chat' && task.owner !== sender) throw new Error('此任务属于另一个窗口。');
  const running = !!task && !task.controller.signal.aborted; // I-298: not one a switch already stopped
  task?.controller.abort();
  if (running && task.kind === 'chat' && voiceHost.capture && !ports.voicedLineOnTheWay()) { if (task.voice) ports.revokeVoice('stop-generation', false, 'stopped'); else voiceHost.typed('stopped'); }
  if (ports.cancelReplyStyle(id, 'stop')) ports.speechRuntime.stop();
  ports.mood.cancelChatGesture(id);
}
