// One chat line that the app handles itself (a small control: stay on top, show or hide, follow the mouse, the reading volume…): whether
// your accepted line is one, and the sentence that answers it in the same turn. No model is asked. Moved out of the chat turn
// (electron/wiring/brain-chat-wiring.ts) as it was (docs/claude/2026-12-23-command-receipt-voice.md); its wiring is
// electron/wiring/brain-command-turn-wiring.ts. Pure: everything it asks is handed in.
import type { CompanionCommandIntentInput } from '../../shared/settings';
import { createCommandDialogueTurn } from './companion-command-dialogue';
import { classifyCompanionCommand, formatCompanionCommandReceipt } from './companion-command-intent';
import type { CompanionCommandHost, CompanionCommandTicket } from './companion-command-host';

/** What one accepted line of yours is for the local controls. `failed`: it could not be judged, and she says so instead of guessing. */
export type CommandTurn = { failed: true } | { failed: false; intent: CompanionCommandIntentInput; ticket: CompanionCommandTicket };

export const COMMAND_UNCONFIRMED_LINE = '这条桌宠操作未能确认，请重新描述。'; // no-pet-ok: the line as it has been since before the rename

export interface CommandAdmissionPorts {
  context(sender: number): string;
  settings(): { pet: { alwaysOnTop: boolean; visible: boolean; followMouse: boolean; breath: number }; voice: { volume: number } }; // no-pet-ok: the settings' own field name
  admit: CompanionCommandHost['admit'];
}

/** Only for the accepted ordinary human-chat route: provider completions, shared frames and history never mint a command ticket. */
export function admitCommandTurn(ports: CommandAdmissionPorts, line: { requestId: string; sender: number; window: 'controls' | 'pet'; text: string }): CommandTurn | null { // no-pet-ok: the window kind's own value
  try {
    const { requestId, sender, window, text } = line, contextId = ports.context(sender), { pet, voice } = ports.settings(); // no-pet-ok: the settings' own field name
    const state = { currentVisible: pet.visible, currentFollowMouse: pet.followMouse, currentBreath: pet.breath, currentReadoutVolume: voice.volume }; // no-pet-ok: the settings' own field name
    const intent = { requestId, contextId, text, currentValue: pet.alwaysOnTop, ...state }; // no-pet-ok: the settings' own field name
    const ticket = ports.admit({ requestId, owner: sender, window, text, source: 'current-human', ...state });
    return ticket ? { failed: false, intent, ticket } : null;
  } catch { return { failed: true }; }
}

export interface CommandAnswerPorts {
  turn: { push(type: 'delta', text: string): void; finish(status: 'complete' | 'stopped'): Promise<void> };
  signal: AbortSignal;
  /** The request, its task and the conversation it was said in are still the ones it was admitted under. */
  isCurrent(contextId: string): boolean;
  run: CompanionCommandHost['run'];
}

/** Says the answer as her reply in this turn. A turn that went stale before the answer is ended 'stopped'. */
export async function answerCommandTurn(command: CommandTurn, ports: CommandAnswerPorts): Promise<void> {
  const { turn, signal } = ports;
  if (command.failed) {
    turn.push('delta', COMMAND_UNCONFIRMED_LINE);
    await turn.finish('complete'); return;
  }
  signal.throwIfAborted();
  const { intent, ticket } = command;
  let finished = false;
  const dialogue = createCommandDialogueTurn({ classify: classifyCompanionCommand,
    formatReceipt: formatCompanionCommandReceipt, signal,
    turn: { push: (type, text) => turn.push(type, text), finish: async status => {
      finished = true; await turn.finish(status);
    } },
    isCurrent: () => ports.isCurrent(intent.contextId),
    host: async candidate => {
      // The adapter's proposal cannot select or execute an action; only this private ticket can.
      const view = await ports.run(ticket);
      if (!view) throw new Error('这条操作已过期，没有重新执行。');
      if (candidate.kind === 'explicit') {
        if (!view.receipt) throw new Error('尚未取得保存结果。');
        return view.receipt;
      }
      return view.receipt ? { ...view, prompt: view.receipt.message } : view;
    } });
  const outcome = await dialogue.handle(intent);
  if (outcome === 'stale' && !finished) await turn.finish('stopped');
}
