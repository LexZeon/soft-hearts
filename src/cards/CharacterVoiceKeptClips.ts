// 「她的声音」, the short sounds kept from her earlier voices (关掉不等于删掉; electron/voice/voice-call/fillers.ts keeps them): one line saying
// they are there and the one button that removes them, after asking. Shown only when there are some, for the character on stage.
import { uiText } from '../foundation/ui-language';

export interface KeptClips { voices: number; bytes: number }
export interface KeptClipsPorts {
  /** `clear`: remove them. Answers what is kept afterwards. */
  keptClips?(id: string, clear: boolean): Promise<KeptClips>;
  isActive(id: string): boolean;
}

export class CharacterVoiceKeptClips {
  readonly root = document.createElement('div');
  private readonly line = document.createElement('p');
  private readonly button = document.createElement('button');
  private id: string | null = null;
  private shown: KeptClips | null = null;
  private request = 0;

  constructor(private readonly ports: KeptClipsPorts, private readonly onError: (message: string) => void,
    private readonly ask: (question: string) => boolean = question => window.confirm(question)) {
    this.root.className = 'character-voice-kept'; this.line.className = 'hint';
    this.button.type = 'button'; this.button.id = 'character-voice-clear-kept'; this.button.className = 'subtle';
    this.button.textContent = uiText('清掉这些旧短句');
    this.button.onclick = () => void this.clear();
    this.root.hidden = true;
    this.root.append(this.line, this.button);
  }

  /** The character the page shows now (null: none saved). Reads again every time: her voice may just have changed. */
  async show(id: string | null): Promise<void> {
    const request = ++this.request;
    this.id = id;
    if (!id || !this.ports.keptClips || !this.ports.isActive(id)) { this.paint(null); return; }
    try { const kept = await this.ports.keptClips(id, false); if (request === this.request) this.paint(kept); }
    catch { if (request === this.request) this.paint(null); }
  }

  private paint(kept: KeptClips | null): void {
    this.shown = kept && kept.voices > 0 ? kept : null;
    this.root.hidden = !this.shown;
    this.button.disabled = false;
    if (this.shown) this.line.textContent = uiText('通话里用过的声音做好的短句还留着：{0} 套，约 {1} MB。换回那个声音，做好的直接用，不用再做。', this.shown.voices, (Math.max(this.shown.bytes, 104858) / 1048576).toFixed(1));
  }

  private async clear(): Promise<void> {
    const id = this.id, kept = this.shown;
    if (!id || !kept || !this.ports.keptClips) return;
    if (!this.ask(uiText('清掉以前的声音留下的 {0} 套短句？现在用的声音不动。清掉找不回来；付费声音的以后换回去要重新做，会再花钱。', kept.voices))) return;
    const request = ++this.request;
    this.button.disabled = true;
    try { const left = await this.ports.keptClips(id, true); if (request === this.request) this.paint(left); }
    catch (error) { if (request === this.request) this.paint(kept); this.onError(error instanceof Error ? error.message : String(error)); }
  }
}
