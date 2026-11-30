// I-246 shared pieces (item 7, after deep's DeepSeekKeyPanel): 「<agent> API Key」 on the settings page, for an edition whose chat agent
// signs in with an API key (edition file `signIn: "api-key"`). The user types the key; the host encrypts it with the system's secure
// storage and keeps it in the profile (electron/brain/agent-key/). This page only ever learns whether a key is stored: the saved key is
// never sent back, shown or filled in, and the field is cleared once it is saved. The Claude edition never mounts it.
import { currentUiLanguage, uiText } from '../foundation/ui-language';

export interface AgentKeyPorts {
  /** `note`: the edition's one plain line for this section (where the key comes from, what the provider does with the chats). */
  get(): Promise<{ stored: boolean; wanted: boolean; note?: { zh: string; en: string } }>;
  set(key: string): Promise<{ stored: boolean; wanted: boolean }>;
  clear(): Promise<{ stored: boolean; wanted: boolean }>;
  error(message: string): void;
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text) value.textContent = text;
  return value;
};

/** Whether this edition shows the panel at all: only when its chat agent signs in with an API key. */
export function agentKeyWanted(agent: { readonly signIn: string }): boolean { return agent.signIn === 'api-key'; }

export class AgentKeyPanel {
  private readonly status = element('output', 'hint');
  private readonly input = element('input');
  private readonly save = element('button', 'primary', uiText('保存'));
  private readonly clear = element('button', 'subtle', uiText('清除'));
  private readonly hint = element('p', 'hint');
  /** The edition's own line next to the field (the host's status says it; hidden when it says none). */
  private readonly note = element('p', 'hint');
  private stored = false;
  private busy = false;
  private said = '';

  /** `agent`: the chat slot's agent's shown name (DeepSeek). */
  constructor(root: HTMLElement, private readonly agent: string, private readonly ports: AgentKeyPorts) {
    root.replaceChildren();
    root.append(element('h3', '', uiText('{0} API Key', agent)));
    root.append(element('p', 'hint', uiText('她通过 {0} 的接口和你聊天，要用你自己的 API Key。Key 由这台电脑的系统加密保存，只在后台用来发请求；这里只显示已填或未填，不会再显示 Key 本身，她和内部通道都拿不到它。', agent)));
    this.status.dataset.agentKey = 'status';
    this.status.setAttribute('role', 'status');
    root.append(this.status);
    const field = element('label', 'field');
    field.append(element('span', '', uiText('API Key')), this.input);
    this.input.type = 'password';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.dataset.agentKey = 'input';
    this.input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void this.commit(); } });
    root.append(field);
    this.note.dataset.agentKey = 'note';
    this.note.hidden = true;
    root.append(this.note);
    const actions = element('div', 'action-line');
    this.save.type = 'button';
    this.save.dataset.agentKey = 'save';
    this.save.onclick = () => void this.commit();
    this.clear.type = 'button';
    this.clear.dataset.agentKey = 'clear';
    this.clear.onclick = () => void this.remove();
    actions.append(this.save, this.clear);
    root.append(actions, this.hint);
    this.render();
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const status = await this.ports.get();
      this.stored = status.stored === true;
      // The edition's words as they came (both languages are the edition's own): shown as text, never markup.
      const note = status.note && typeof status.note.zh === 'string' && typeof status.note.en === 'string' ? (currentUiLanguage() === 'en' ? status.note.en : status.note.zh) : '';
      this.note.textContent = note;
      this.note.hidden = !note;
    }
    catch (error) { this.ports.error(String(error)); }
    this.render();
  }

  private async commit(): Promise<void> {
    if (this.busy) return;
    const key = this.input.value.trim();
    if (!key) { this.said = uiText('请先填写 API Key。'); this.render(); return; }
    this.busy = true;
    this.render();
    try {
      this.stored = (await this.ports.set(key)).stored === true;
      this.said = uiText('已加密保存。要换就填一个新的再保存；要删掉，点清除。');
    } catch (error) { this.ports.error(String(error)); }
    finally {
      // The typed key never stays on the page, saved or not.
      this.input.value = '';
      this.busy = false;
      this.render();
    }
  }

  private async remove(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try { this.stored = (await this.ports.clear()).stored === true; this.said = uiText('已清除。'); }
    catch (error) { this.ports.error(String(error)); }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    this.status.textContent = this.stored ? uiText('已填') : uiText('未填');
    this.status.dataset.stored = this.stored ? 'yes' : 'no';
    this.input.disabled = this.busy;
    this.save.disabled = this.busy;
    this.clear.disabled = this.busy || !this.stored;
    this.input.placeholder = this.stored ? uiText('已加密保存；要换就填一个新的') : uiText('填写 {0} 的 API Key', this.agent);
    this.hint.textContent = this.busy ? uiText('正在保存…') : this.said || uiText('打包后的程序只认这里保存的 Key；环境变量只在开发运行时有用。');
  }
}
