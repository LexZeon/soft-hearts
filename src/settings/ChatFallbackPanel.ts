// I-246 (found by deep, shared in the fifth batch): 「聊天连接」 for an edition whose chat agent signs in with the user's own program and
// keeps a direct agent with an API key as the fallback (the edition file's key agent, shared/foundation/edition.mjs keyAgent; deep:
// DeepSeek Harness by default, the DeepSeek API with the user's own key as the fallback). The default comes first and needs nothing;
// 「改用 API 密钥直连」 opens the key section (AgentKeyPanel, unchanged). Which one her chat uses is the edition block's (deep: whether a
// key is stored, chat-slot/deepseek-harness/connection.ts). The page only ever learns stored / not stored, never the key. The Claude
// edition never shows it (its key agent is its chat agent, which wants no key).
import { uiText } from '../foundation/ui-language';
import { KEY_AGENT, SLOT_AGENTS } from '../../shared/foundation/edition.mjs';
import { AgentKeyPanel, type AgentKeyPorts } from './AgentKeyPanel';

export interface ChatFallbackNames {
  /** The default program's shown name (DeepSeek Harness). */
  readonly program: string;
  /** The fallback agent's shown name, for the key section (DeepSeek). */
  readonly keyAgent: string;
}

/** The two names for this edition: the chat agent's program (the default) and the key agent (the fallback). */
export function chatFallbackNames(key: { readonly name: string } = KEY_AGENT, chat: { readonly program: string } = SLOT_AGENTS.chat): ChatFallbackNames {
  return { program: chat.program, keyAgent: key.name };
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text) value.textContent = text;
  return value;
};

export class ChatFallbackPanel {
  private readonly now = element('p', 'hint');
  private readonly toggle = element('button', 'subtle');
  private readonly keyRoot = element('div');
  private stored = false;
  private open = false;

  constructor(root: HTMLElement, private readonly names: ChatFallbackNames, ports: AgentKeyPorts) {
    root.replaceChildren();
    root.append(element('h3', '', uiText('聊天方式')));
    root.append(element('p', '', uiText('{0}（推荐，不用填密钥）', names.program)));
    root.append(element('p', 'hint', uiText('她借你电脑上已经登录好的 {0} 聊天，用的是你自己的 {1} 账号；工具全部关掉，只聊天。', names.program, names.keyAgent)));
    this.now.dataset.chatFallback = 'now';
    this.now.setAttribute('role', 'status');
    root.append(this.now);
    this.toggle.type = 'button';
    this.toggle.dataset.chatFallback = 'toggle';
    this.toggle.onclick = () => { if (!this.stored) { this.open = !this.open; this.render(); } };
    root.append(this.toggle);
    this.keyRoot.dataset.chatFallback = 'key';
    root.append(this.keyRoot);
    // The key section is the shared one; its answers also tell this panel which way her chat goes now.
    const seen = async (answer: Promise<{ stored: boolean; wanted: boolean }>) => { const value = await answer; this.stored = value.stored === true; if (this.stored) this.open = true; this.render(); return value; };
    new AgentKeyPanel(this.keyRoot, names.keyAgent, { get: () => seen(ports.get()), set: key => seen(ports.set(key)), clear: () => seen(ports.clear()), error: ports.error });
    this.render();
  }

  private render(): void {
    this.now.textContent = this.stored
      ? uiText('现在用：{0} API 密钥直连。要换回 {1}，在下面点「清除」把 Key 删掉。', this.names.keyAgent, this.names.program)
      : uiText('现在用：{0}。', this.names.program);
    this.now.dataset.using = this.stored ? 'api-key' : 'program';
    this.toggle.textContent = this.open ? uiText('收起 API 密钥直连') : uiText('改用 API 密钥直连');
    this.toggle.hidden = this.stored;
    this.keyRoot.hidden = !this.open;
  }
}
