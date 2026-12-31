// The words of the channel's confirmation dialog, in the interface language (Electron-free; electron-wiring.ts shows it). The request's own title,
// detail and buttons come already in that language from the tool that asks (./tools); here is the frame around them. The first button refuses.
import { uiCopy, uiCopyIn } from '../../../shared/foundation/ui-language';
import { SLOT_AGENTS } from '../../../shared/foundation/edition.mjs';
import type { AgentConfirmRequest } from './registry';

export function confirmDialogWords(request: AgentConfirmRequest): { title: string; message: string; detail: string; buttons: [string, string] } {
  const agent = SLOT_AGENTS.channel.name;
  return { title: uiCopy('soft hearts · {0} 的请求', agent), message: request.title,
    detail: `${request.detail}\n\n${uiCopy('来自 {0}（内部通道：{1}）。{2} 秒内不回应视为拒绝。', agent, uiCopy(request.toolTitle), Math.round(request.timeoutMs / 1000))}`,
    buttons: request.buttons ? [request.buttons[0], request.buttons[1]] : [uiCopyIn('按钮', '拒绝'), uiCopyIn('按钮', '允许')] };
}
