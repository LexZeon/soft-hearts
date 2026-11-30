// I-246 shared pieces (item 3): the two hints above the channel's copyable entries (AgentChannelPanel 「怎么接上」), by the agent the
// edition file plugs into the channel slot. The Claude edition's agent registers the channel by itself and has a desktop app with its
// own config file: its two sentences stay exactly as written. Any other agent registered the channel when it installed the app (the
// 'install' shape, electron/safety/agent-channel/link-slot.ts): the hints say so, with its own program's name, and never promise that the
// app connects it by itself.
import { SLOT_AGENTS } from '../../shared/foundation/edition.mjs';
import { writtenAgent } from '../../shared/foundation/assistant-name';
import { uiText } from '../foundation/ui-language';

export interface ChannelSetupHints {
  /** Above the command line for the agent's own terminal. */
  readonly command: string;
  /** Above the JSON entry for clients configured by a file. */
  readonly config: string;
  /** The heading of the fold (怎么接上 …). */
  readonly summary: string;
}

export function channelSetupHints(agent: { readonly name: string; readonly program: string; readonly command: string } = SLOT_AGENTS.channel): ChannelSetupHints {
  if (writtenAgent(agent)) return {
    summary: uiText('怎么接上 Claude'),
    command: uiText('Claude Code：三方互通打开时会自动接上；没接上时在终端运行一次下面这行。'),
    config: uiText('Claude 桌面版：设置 → 开发者 → 编辑配置，把下面的 mcpServers 合并进 claude_desktop_config.json，保存后重启 Claude 桌面版。'),
  };
  return {
    summary: uiText('怎么接上 {0}', agent.name),
    command: uiText('{0}：第一次安装时由它接上，soft hearts 自己不改它的配置；要再接一次，在终端运行下面这行，或者让它照这行重新登记。', agent.program),
    config: uiText('用配置文件登记服务器的客户端：把下面的条目合并进它的配置文件，保存后重启它。'),
  };
}
